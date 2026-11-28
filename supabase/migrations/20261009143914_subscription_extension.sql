-- One free 2-day extension for amateur plans, as /pricing promises: when a
-- tournament does not finish on time for unexpected reasons, the amateur plan
-- gives one extra 2-day extension. Until now only the 2-day read-only window
-- existed, so a late final could not be entered without paying again.
--
-- The organizer uses it once per subscription, from the plan's last day until
-- the read-only window ends, while the league has an active tournament and no
-- later subscription follows. Full access runs for 2 more days from the
-- plan's end, or from the moment of extending when the plan has already ended,
-- and the read-only window follows the new end.

alter table public.subscriptions add column extended_at timestamptz;

-- The subscription that can be extended right now, or null.
create or replace function private.extendable_subscription(target_organization_id uuid)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select subscription.id
  from public.subscriptions as subscription
  join public.pricing_plans as plan on plan.code = subscription.plan_code
  where subscription.organization_id = target_organization_id
    and subscription.revoked_at is null
    and subscription.extended_at is null
    and plan.category = 'amateur'
    and subscription.starts_at <= now()
    and now() >= subscription.expires_at - interval '1 day'
    and now() < subscription.expires_at + interval '2 days'
    -- The last period only: a following subscription keeps access anyway.
    and not exists (
      select 1
      from public.subscriptions as later
      where later.organization_id = subscription.organization_id
        and later.revoked_at is null
        and later.expires_at > subscription.expires_at
    )
    and exists (
      select 1
      from public.tournaments as tournament
      where tournament.organization_id = subscription.organization_id
        and tournament.status = 'active'::public.tournament_status
    )
  order by subscription.expires_at desc
  limit 1;
$$;

revoke all on function private.extendable_subscription(uuid) from public, anon, authenticated;

create or replace function private.extend_subscription(target_organization_id uuid)
returns public.subscriptions
language plpgsql
security definer
set search_path = ''
as $$
declare
  target_id uuid;
  extended public.subscriptions%rowtype;
begin
  -- The Google organizer, as for payments: not a code session or a staff seat.
  if (select auth.uid()) is null
    or private.is_anonymous_user()
    or not public.has_organization_role(target_organization_id, array['admin']::public.app_role[])
    or exists (
      select 1 from public.invites
      where organization_id = target_organization_id
        and holder_user_id = (select auth.uid())
    ) then
    raise exception using errcode = '42501', message = 'extension_requires_organizer';
  end if;

  perform 1 from public.organizations where id = target_organization_id for update;
  target_id := private.extendable_subscription(target_organization_id);
  if target_id is null then
    raise exception using errcode = '22023', message = 'subscription_extension_not_available';
  end if;

  update public.subscriptions
     set expires_at = greatest(expires_at, now()) + interval '2 days',
         extended_at = now()
   where id = target_id
  returning * into extended;

  return extended;
end;
$$;

revoke all on function private.extend_subscription(uuid) from public, anon, authenticated;
grant execute on function private.extend_subscription(uuid) to authenticated;

-- Public wrapper (SECURITY INVOKER) so only `private` holds privileged logic.
create or replace function public.extend_subscription(target_organization_id uuid)
returns public.subscriptions
language sql
security invoker
set search_path = ''
as $$ select * from private.extend_subscription(target_organization_id); $$;

revoke all on function public.extend_subscription(uuid) from public, anon, authenticated;
grant execute on function public.extend_subscription(uuid) to authenticated;

-- Subscription status tells the UI when to offer the extension.
drop function public.get_subscription_status(uuid);
drop function private.get_subscription_status(uuid);

create function private.get_subscription_status(target_organization_id uuid)
returns table (
  access text,
  plan_code text,
  plan_name text,
  starts_at timestamptz,
  expires_at timestamptz,
  read_only_until timestamptz,
  team_limit integer,
  staff_invite_limit integer,
  tournament_limit integer,
  tournaments_used integer,
  extension_available boolean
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
         subscription.team_limit, subscription.staff_invite_limit, subscription.tournament_limit,
         (
           select count(*)::integer
           from private.tournament_charges as charge
           where charge.subscription_id = subscription.id
         ),
         subscription.id is not distinct from private.extendable_subscription(target_organization_id)
  from public.subscriptions as subscription
  join public.pricing_plans as plan on plan.code = subscription.plan_code
  where subscription.organization_id = target_organization_id
    and subscription.revoked_at is null
  order by (subscription.starts_at <= now() and subscription.expires_at > now()) desc, subscription.expires_at desc
  limit 1;

  if not found then
    return query
    select private.organization_access(target_organization_id), null::text, null::text, null::timestamptz,
           null::timestamptz, null::timestamptz, null::integer, null::integer, null::integer, null::integer, false;
  end if;
end;
$$;

revoke all on function private.get_subscription_status(uuid) from public, anon, authenticated;
grant execute on function private.get_subscription_status(uuid) to authenticated;

create function public.get_subscription_status(target_organization_id uuid)
returns table (
  access text,
  plan_code text,
  plan_name text,
  starts_at timestamptz,
  expires_at timestamptz,
  read_only_until timestamptz,
  team_limit integer,
  staff_invite_limit integer,
  tournament_limit integer,
  tournaments_used integer,
  extension_available boolean
)
language sql
stable
set search_path = ''
as $$ select * from private.get_subscription_status(target_organization_id); $$;

revoke all on function public.get_subscription_status(uuid) from public, anon, authenticated;
grant execute on function public.get_subscription_status(uuid) to authenticated;
