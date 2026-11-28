-- A paid plan starts at once when the running subscription has no tournament
-- slot left. Until now a new subscription always queued behind the running
-- one, so an organizer who had used up the plan's tournaments paid and still
-- could not create a tournament until the old period ended. A renewal bought
-- while a slot remains still queues, so none of its days are lost.
--
-- Running subscriptions may now overlap. Access and the team and staff limits
-- already look at every running subscription (organization_access,
-- organization_limits), and a new tournament is charged to the running
-- subscription that ends first and still has a slot.

create or replace function private.next_subscription_start(target_organization_id uuid)
returns timestamptz
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when exists (
      select 1
      from public.subscriptions as subscription
      where subscription.organization_id = target_organization_id
        and subscription.revoked_at is null
        and subscription.starts_at <= now()
        and subscription.expires_at > now()
        and subscription.tournament_limit > (
          select count(*)
          from private.tournament_charges as charge
          where charge.subscription_id = subscription.id
        )
    ) then greatest(now(), (
      select max(subscription.expires_at)
      from public.subscriptions as subscription
      where subscription.organization_id = target_organization_id
        and subscription.revoked_at is null
        and subscription.expires_at > now()
    ))
    else now()
  end;
$$;

revoke all on function private.next_subscription_start(uuid) from public, anon, authenticated;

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

  start_at := coalesce(period_start, private.next_subscription_start(target_organization_id));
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
  start_at := private.next_subscription_start(target_organization_id);
  return private.activate_subscription(
    target_organization_id, target_plan_code, 'manual', null, null,
    start_at, start_at + make_interval(days => period_days)
  );
end;
$$;
