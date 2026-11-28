-- Tournament limits per plan. /pricing sells plans by tournament count (1 for
-- the 7/15/20-day amateur plans, 2 for a month, 10 or 20 in a stadium
-- package), but pricing_plans.tournament_limit was never enforced.
--
-- Every tournament an organizer creates is charged to the running
-- subscription. A charge outlives its tournament (completed, archived and
-- purged tournaments still count), so a package is used up by the tournaments
-- created in it, not by the ones that still exist. Deleting a tournament that
-- never had a result (no live or finished match, no protocol event) gives its
-- slot back, so a tournament created by mistake does not cost the package.
--
-- Like the subscription write guard, the limit applies to signed-in users;
-- rows written as postgres (SQL editor, migrations) are not charged.

-- 1. Subscriptions keep the plan's tournament limit ---------------------------

alter table public.subscriptions add column tournament_limit integer;

update public.subscriptions as subscription
set tournament_limit = plan.tournament_limit
from public.pricing_plans as plan
where plan.code = subscription.plan_code;

alter table public.subscriptions
  alter column tournament_limit set not null,
  add constraint subscriptions_tournament_limit_check check (tournament_limit > 0);

-- Copied when the subscription is created, like team_limit, so a later plan
-- change does not alter a running subscription.
create or replace function private.fill_subscription_tournament_limit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.tournament_limit is null then
    select plan.tournament_limit into new.tournament_limit
    from public.pricing_plans as plan
    where plan.code = new.plan_code;
  end if;
  return new;
end;
$$;

revoke all on function private.fill_subscription_tournament_limit() from public, anon, authenticated;

create trigger subscriptions_fill_tournament_limit
  before insert on public.subscriptions
  for each row execute function private.fill_subscription_tournament_limit();

-- 2. Charges --------------------------------------------------------------------

create table private.tournament_charges (
  id uuid primary key default gen_random_uuid(),
  subscription_id uuid not null references public.subscriptions (id) on delete cascade,
  -- Set to null when the tournament is deleted or purged; the slot stays used.
  tournament_id uuid unique references public.tournaments (id) on delete set null,
  created_at timestamptz not null default now()
);

create index tournament_charges_subscription_id_idx on private.tournament_charges (subscription_id);

alter table private.tournament_charges enable row level security;
revoke all on table private.tournament_charges from public, anon, authenticated;

-- Existing tournaments count against the subscription they were created in.
insert into private.tournament_charges (subscription_id, tournament_id, created_at)
select distinct on (tournament.id) subscription.id, tournament.id, tournament.created_at
from public.tournaments as tournament
join public.subscriptions as subscription
  on subscription.organization_id = tournament.organization_id
 and subscription.revoked_at is null
 and tournament.created_at >= subscription.starts_at
 and tournament.created_at < subscription.expires_at
order by tournament.id, subscription.expires_at;

create or replace function private.charge_tournament_to_subscription()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  charged_subscription_id uuid;
begin
  if (select auth.uid()) is null then
    return null;
  end if;

  -- One tournament insert per organization at a time, so two cannot both
  -- take the last slot. NO KEY UPDATE does not conflict with the key-share
  -- lock that the tournaments foreign key holds on the same row.
  perform 1 from public.organizations where id = new.organization_id for no key update;

  -- The running subscription that ends first and still has a free slot.
  select subscription.id into charged_subscription_id
  from public.subscriptions as subscription
  where subscription.organization_id = new.organization_id
    and subscription.revoked_at is null
    and subscription.starts_at <= now()
    and subscription.expires_at > now()
    and subscription.tournament_limit > (
      select count(*)
      from private.tournament_charges as charge
      where charge.subscription_id = subscription.id
    )
  order by subscription.expires_at
  limit 1;

  if charged_subscription_id is null then
    raise exception using errcode = '23514', message = 'tournament_limit_reached';
  end if;

  insert into private.tournament_charges (subscription_id, tournament_id)
  values (charged_subscription_id, new.id);
  return null;
end;
$$;

revoke all on function private.charge_tournament_to_subscription() from public, anon, authenticated;

create trigger tournaments_charge_subscription
  after insert on public.tournaments
  for each row execute function private.charge_tournament_to_subscription();

-- 3. Deleting an unplayed tournament refunds its slot ----------------------------

create or replace function private.delete_tournament(target_tournament_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  target public.tournaments%rowtype;
begin
  select * into target from public.tournaments where id = target_tournament_id for update;

  if not found
    or not public.has_organization_role(target.organization_id, array['admin']::public.app_role[])
    or private.is_anonymous_user()
    or exists (
      select 1
      from public.invites
      where organization_id = target.organization_id
        and kind = 'staff'
        and holder_user_id = (select auth.uid())
    )
  then
    raise exception using errcode = '42501', message = 'tournament_delete_not_allowed';
  end if;

  if target.status = 'completed'::public.tournament_status then
    raise exception using errcode = '23514', message = 'completed_tournament_cannot_be_deleted';
  end if;

  -- No result was ever recorded: the tournament did not use its slot.
  if not exists (
    select 1
    from public.matches
    where organization_id = target.organization_id
      and tournament_id = target.id
      and status in ('live', 'halftime', 'completed')
  ) and not exists (
    select 1
    from public.match_events
    where organization_id = target.organization_id
      and tournament_id = target.id
  ) then
    delete from private.tournament_charges where tournament_id = target.id;
  end if;

  -- Children first: several foreign keys are ON DELETE RESTRICT (matches ->
  -- teams / bracket_nodes, bracket_nodes -> teams / next node). Invites and
  -- tournament codes cascade with the tournament.
  delete from public.match_events where organization_id = target.organization_id and tournament_id = target.id;
  delete from public.matches where organization_id = target.organization_id and tournament_id = target.id;
  delete from public.bracket_nodes where organization_id = target.organization_id and tournament_id = target.id and stage = 'round_of_16';
  delete from public.bracket_nodes where organization_id = target.organization_id and tournament_id = target.id and stage = 'quarterfinal';
  delete from public.bracket_nodes where organization_id = target.organization_id and tournament_id = target.id and stage = 'semifinal';
  delete from public.bracket_nodes where organization_id = target.organization_id and tournament_id = target.id and stage = 'final';
  delete from public.players where organization_id = target.organization_id and tournament_id = target.id;
  delete from public.teams where organization_id = target.organization_id and tournament_id = target.id;
  delete from public.tournaments where id = target.id;

  return true;
end;
$$;

-- 4. Subscription status reports the tournament limit and usage ------------------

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
  tournaments_used integer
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
         )
  from public.subscriptions as subscription
  join public.pricing_plans as plan on plan.code = subscription.plan_code
  where subscription.organization_id = target_organization_id
    and subscription.revoked_at is null
  order by (subscription.starts_at <= now() and subscription.expires_at > now()) desc, subscription.expires_at desc
  limit 1;

  if not found then
    return query
    select private.organization_access(target_organization_id), null::text, null::text, null::timestamptz,
           null::timestamptz, null::timestamptz, null::integer, null::integer, null::integer, null::integer;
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
  starts_at timestamptz,
  expires_at timestamptz,
  read_only_until timestamptz,
  team_limit integer,
  staff_invite_limit integer,
  tournament_limit integer,
  tournaments_used integer
)
language sql
stable
set search_path = ''
as $$ select * from private.get_subscription_status(target_organization_id); $$;

revoke all on function public.get_subscription_status(uuid) from public, anon, authenticated;
grant execute on function public.get_subscription_status(uuid) to authenticated;
