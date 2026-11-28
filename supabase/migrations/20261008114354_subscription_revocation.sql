-- Platform admins can deactivate an organization's subscription from /admin.
-- Deactivation revokes every running, queued and read-only-grace
-- subscription at once: access drops to 'none' immediately (no read-only
-- days). Rows are kept for history; a later activation starts a new period.

alter table public.subscriptions
  add column revoked_at timestamptz,
  add column revoked_by uuid references auth.users (id) on delete set null,
  add column revoke_reason text,
  add constraint subscriptions_revoke_reason_check check (revoke_reason is null or char_length(revoke_reason) <= 300);

create index subscriptions_revoked_by_idx on public.subscriptions (revoked_by);

-- Revoked subscriptions no longer count anywhere.
create or replace function private.organization_access(target_organization_id uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when exists (
      select 1 from public.subscriptions
      where organization_id = target_organization_id
        and revoked_at is null
        and starts_at <= now()
        and expires_at > now()
    ) then 'full'
    when exists (
      select 1 from public.subscriptions
      where organization_id = target_organization_id
        and revoked_at is null
        and expires_at <= now()
        and expires_at > now() - interval '2 days'
    ) then 'read_only'
    else 'none'
  end;
$$;

create or replace function private.organization_limits(
  target_organization_id uuid,
  out team_limit integer,
  out staff_invite_limit integer
)
language sql
stable
security definer
set search_path = ''
as $$
  select max(subscription.team_limit), max(subscription.staff_invite_limit)
  from public.subscriptions as subscription
  where subscription.organization_id = target_organization_id
    and subscription.revoked_at is null
    and subscription.starts_at <= now()
    and subscription.expires_at > now();
$$;

create or replace function private.get_subscription_status(target_organization_id uuid)
returns table (
  access text,
  plan_code text,
  plan_name text,
  starts_at timestamptz,
  expires_at timestamptz,
  read_only_until timestamptz,
  team_limit integer,
  staff_invite_limit integer
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not (
    public.is_organization_member(target_organization_id)
    or exists (
      select 1 from public.invites
      where organization_id = target_organization_id and holder_user_id = (select auth.uid())
    )
  ) then
    raise exception using errcode = '42501', message = 'organization_member_required';
  end if;

  return query
  select private.organization_access(target_organization_id), subscription.plan_code, plan.name,
         subscription.starts_at, subscription.expires_at, subscription.expires_at + interval '2 days',
         subscription.team_limit, subscription.staff_invite_limit
  from public.subscriptions as subscription
  join public.pricing_plans as plan on plan.code = subscription.plan_code
  where subscription.organization_id = target_organization_id
    and subscription.revoked_at is null
  order by (subscription.starts_at <= now() and subscription.expires_at > now()) desc, subscription.expires_at desc
  limit 1;

  if not found then
    return query
    select private.organization_access(target_organization_id), null::text, null::text, null::timestamptz,
           null::timestamptz, null::timestamptz, null::integer, null::integer;
  end if;
end;
$$;

-- A renewal starts when the running (not revoked) subscription ends.
create or replace function private.activate_subscription(
  target_organization_id uuid,
  target_plan_code text,
  payment_provider text default 'manual',
  payment_ref text default null,
  paid_amount_uzs bigint default null,
  period_start timestamptz default null,
  period_end timestamptz default null
)
returns public.subscriptions
language plpgsql
security definer
set search_path = ''
as $$
declare
  plan public.pricing_plans%rowtype;
  start_at timestamptz;
  end_at timestamptz;
  created public.subscriptions%rowtype;
begin
  select * into plan from public.pricing_plans where code = target_plan_code;
  if not found then
    raise exception using errcode = 'P0002', message = 'pricing_plan_not_found';
  end if;

  perform 1 from public.organizations where id = target_organization_id for update;
  if not found then
    raise exception using errcode = 'P0002', message = 'organization_not_found';
  end if;

  start_at := coalesce(period_start, greatest(now(), (
    select max(expires_at) from public.subscriptions
    where organization_id = target_organization_id and revoked_at is null and expires_at > now()
  )));
  end_at := coalesce(period_end, start_at + make_interval(days => plan.duration_days));
  if end_at is null then
    raise exception using errcode = '22023', message = 'subscription_period_required';
  end if;

  insert into public.subscriptions (
    organization_id, plan_code, starts_at, expires_at, team_limit, staff_invite_limit,
    provider, payment_reference, amount_uzs
  )
  values (
    target_organization_id, plan.code, start_at, end_at, plan.team_limit, plan.staff_invite_limit,
    payment_provider, payment_ref, paid_amount_uzs
  )
  returning * into created;

  return created;
end;
$$;

create or replace function private.admin_activate_subscription(
  target_organization_id uuid,
  target_plan_code text,
  period_days integer
)
returns public.subscriptions
language plpgsql
security definer
set search_path = ''
as $$
declare
  start_at timestamptz;
begin
  perform private.require_platform_admin();
  if period_days is null then
    return private.activate_subscription(target_organization_id, target_plan_code);
  end if;
  if period_days not between 1 and 730 then
    raise exception using errcode = '22023', message = 'subscription_period_invalid';
  end if;

  perform 1 from public.organizations where id = target_organization_id for update;
  start_at := greatest(now(), (
    select max(expires_at) from public.subscriptions
    where organization_id = target_organization_id and revoked_at is null and expires_at > now()
  ));
  return private.activate_subscription(
    target_organization_id, target_plan_code, 'manual', null, null,
    start_at, start_at + make_interval(days => period_days)
  );
end;
$$;

create or replace function private.admin_list_organizations()
returns table (
  organization_id uuid,
  organization_name text,
  organizer_email text,
  created_at timestamptz,
  access text,
  plan_name text,
  expires_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_platform_admin();

  return query
  select organization.id, organization.name, organizer.email::text, organization.created_at,
         private.organization_access(organization.id), latest.plan_name, latest.expires_at
  from public.organizations as organization
  left join lateral (
    select account.email
    from public.organization_members as member
    join auth.users as account on account.id = member.user_id
    where member.organization_id = organization.id
      and member.role = 'admin'
      and member.status = 'active'
      and not account.is_anonymous
    order by member.created_at
    limit 1
  ) as organizer on true
  left join lateral (
    select plan.name as plan_name, subscription.expires_at
    from public.subscriptions as subscription
    join public.pricing_plans as plan on plan.code = subscription.plan_code
    where subscription.organization_id = organization.id
      and subscription.revoked_at is null
    order by subscription.expires_at desc
    limit 1
  ) as latest on true
  order by organization.created_at desc
  limit 500;
end;
$$;

-- Revokes every subscription that still gives access (running, queued or in
-- the read-only days) and returns how many were revoked.
create or replace function private.admin_deactivate_subscription(target_organization_id uuid, reason text)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  clean_reason text := nullif(btrim(coalesce(reason, '')), '');
  revoked_count integer;
begin
  perform private.require_platform_admin();
  if clean_reason is not null and char_length(clean_reason) > 300 then
    raise exception using errcode = '22023', message = 'review_note_too_long';
  end if;

  perform 1 from public.organizations where id = target_organization_id for update;
  if not found then
    raise exception using errcode = 'P0002', message = 'organization_not_found';
  end if;

  update public.subscriptions
     set revoked_at = now(), revoked_by = (select auth.uid()), revoke_reason = clean_reason
   where organization_id = target_organization_id
     and revoked_at is null
     and expires_at > now() - interval '2 days';
  get diagnostics revoked_count = row_count;

  if revoked_count = 0 then
    raise exception using errcode = '22023', message = 'no_active_subscription';
  end if;
  return revoked_count;
end;
$$;

revoke all on function private.admin_deactivate_subscription(uuid, text) from public, anon, authenticated;
grant execute on function private.admin_deactivate_subscription(uuid, text) to authenticated;

create or replace function public.admin_deactivate_subscription(target_organization_id uuid, reason text)
returns integer
language sql
security invoker
set search_path = ''
as $$ select private.admin_deactivate_subscription(target_organization_id, reason); $$;

revoke all on function public.admin_deactivate_subscription(uuid, text) from public, anon, authenticated;
grant execute on function public.admin_deactivate_subscription(uuid, text) to authenticated;
