-- Amateur plans are sold by days, not by tournaments: within the period an
-- organizer may run tournaments one after another. On an amateur plan
-- tournament_limit now caps the tournaments open at the same time (draft or
-- active: 1, or 2 on the monthly plan); a completed or deleted tournament
-- frees its slot. Stadium packages keep counting every tournament created.
--
-- Creating a tournament on an amateur plan moves the league's completed
-- tournaments to the archive, and archives are purged after 2 days instead
-- of 3, so finished tournaments do not pile up.
--
-- A renewal of an amateur plan always queues behind the running period: an
-- open tournament is no reason to start the paid days early. A used-up
-- stadium package still lets the next plan start at once.

-- 1. Slots in use -----------------------------------------------------------------

create or replace function private.subscription_tournaments_used(target_subscription_id uuid)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select count(*)::integer
  from private.tournament_charges as charge
  join public.subscriptions as subscription on subscription.id = charge.subscription_id
  join public.pricing_plans as plan on plan.code = subscription.plan_code
  left join public.tournaments as tournament on tournament.id = charge.tournament_id
  where charge.subscription_id = target_subscription_id
    and (
      plan.category <> 'amateur'
      or tournament.status in ('draft'::public.tournament_status, 'active'::public.tournament_status)
    );
$$;

revoke all on function private.subscription_tournaments_used(uuid) from public, anon, authenticated;

-- 2. Charging a new tournament ----------------------------------------------------

create or replace function private.charge_tournament_to_subscription()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  charged_subscription_id uuid;
  charged_category text;
begin
  if (select auth.uid()) is null then
    return null;
  end if;

  -- One tournament insert per organization at a time, so two cannot both
  -- take the last slot. NO KEY UPDATE does not conflict with the key-share
  -- lock that the tournaments foreign key holds on the same row.
  perform 1 from public.organizations where id = new.organization_id for no key update;

  -- The running subscription that ends first and still has a free slot.
  select subscription.id, plan.category into charged_subscription_id, charged_category
  from public.subscriptions as subscription
  join public.pricing_plans as plan on plan.code = subscription.plan_code
  where subscription.organization_id = new.organization_id
    and subscription.revoked_at is null
    and subscription.starts_at <= now()
    and subscription.expires_at > now()
    and subscription.tournament_limit > private.subscription_tournaments_used(subscription.id)
  order by subscription.expires_at
  limit 1;

  if charged_subscription_id is null then
    -- On an amateur plan the slot comes back once the open tournament finishes.
    if exists (
      select 1
      from public.subscriptions as subscription
      join public.pricing_plans as plan on plan.code = subscription.plan_code
      where subscription.organization_id = new.organization_id
        and subscription.revoked_at is null
        and subscription.starts_at <= now()
        and subscription.expires_at > now()
        and plan.category = 'amateur'
    ) then
      raise exception using errcode = '23514', message = 'unfinished_tournament_limit';
    end if;
    raise exception using errcode = '23514', message = 'tournament_limit_reached';
  end if;

  insert into private.tournament_charges (subscription_id, tournament_id)
  values (charged_subscription_id, new.id);

  -- The finished tournaments make way for the new one.
  if charged_category = 'amateur' then
    update public.tournaments
       set archived_at = now()
     where organization_id = new.organization_id
       and status = 'completed'::public.tournament_status
       and archived_at is null;
  end if;

  return null;
end;
$$;

-- 3. When a newly paid plan starts -------------------------------------------------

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
      join public.pricing_plans as plan on plan.code = subscription.plan_code
      where subscription.organization_id = target_organization_id
        and subscription.revoked_at is null
        and subscription.starts_at <= now()
        and subscription.expires_at > now()
        and (
          plan.category = 'amateur'
          or subscription.tournament_limit > private.subscription_tournaments_used(subscription.id)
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

-- 4. Archives are kept for 2 days -------------------------------------------------

create or replace function private.purge_expired_archived_tournaments()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  expired record;
  purged integer := 0;
begin
  for expired in
    select id, organization_id
    from public.tournaments
    where archived_at is not null
      and archived_at <= now() - interval '2 days'
    for update skip locked
  loop
    delete from public.match_events where organization_id = expired.organization_id and tournament_id = expired.id;
    delete from public.matches where organization_id = expired.organization_id and tournament_id = expired.id;
    delete from public.bracket_nodes where organization_id = expired.organization_id and tournament_id = expired.id and stage = 'round_of_16';
    delete from public.bracket_nodes where organization_id = expired.organization_id and tournament_id = expired.id and stage = 'quarterfinal';
    delete from public.bracket_nodes where organization_id = expired.organization_id and tournament_id = expired.id and stage = 'semifinal';
    delete from public.bracket_nodes where organization_id = expired.organization_id and tournament_id = expired.id and stage = 'final';
    delete from public.players where organization_id = expired.organization_id and tournament_id = expired.id;
    delete from public.teams where organization_id = expired.organization_id and tournament_id = expired.id;
    delete from public.tournaments where id = expired.id;
    purged := purged + 1;
  end loop;

  return purged;
end;
$$;

create or replace function private.tournament_purge_due(target_organization_id uuid, target_tournament_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.tournaments
    where id = target_tournament_id
      and organization_id = target_organization_id
      and archived_at is not null
      and archived_at <= now() - interval '2 days'
  );
$$;

create or replace function private.restore_tournament(target_tournament_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  target public.tournaments%rowtype;
begin
  select * into target from public.tournaments where id = target_tournament_id for update;

  if not found or not public.has_organization_role(target.organization_id, array['admin']::public.app_role[]) then
    raise exception using errcode = '42501', message = 'tournament_archive_not_allowed';
  end if;

  if target.archived_at is null then
    return true;
  end if;

  if target.archived_at <= now() - interval '2 days' then
    raise exception using errcode = '23514', message = 'tournament_archive_expired';
  end if;

  update public.tournaments set archived_at = null where id = target.id;
  return true;
end;
$$;

-- 5. Subscription status reports the plan category and open slots ----------------

drop function public.get_subscription_status(uuid);
drop function private.get_subscription_status(uuid);

create function private.get_subscription_status(target_organization_id uuid)
returns table (
  access text,
  plan_code text,
  plan_name text,
  plan_category text,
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
  select private.organization_access(target_organization_id), subscription.plan_code, plan.name, plan.category,
         subscription.starts_at, subscription.expires_at, subscription.expires_at + interval '2 days',
         subscription.team_limit, subscription.staff_invite_limit, subscription.tournament_limit,
         private.subscription_tournaments_used(subscription.id),
         subscription.id is not distinct from private.extendable_subscription(target_organization_id)
  from public.subscriptions as subscription
  join public.pricing_plans as plan on plan.code = subscription.plan_code
  where subscription.organization_id = target_organization_id
    and subscription.revoked_at is null
  order by (subscription.starts_at <= now() and subscription.expires_at > now()) desc, subscription.expires_at desc
  limit 1;

  if not found then
    return query
    select private.organization_access(target_organization_id), null::text, null::text, null::text, null::timestamptz,
           null::timestamptz, null::timestamptz, null::integer, null::integer, null::integer, null::integer, false;
  end if;
end;
$$;

revoke all on function private.get_subscription_status(uuid) from public, anon, authenticated;
grant execute on function private.get_subscription_status(uuid) to authenticated;

-- Public wrapper (SECURITY INVOKER) so only `private` holds privileged logic.
create function public.get_subscription_status(target_organization_id uuid)
returns table (
  access text,
  plan_code text,
  plan_name text,
  plan_category text,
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
