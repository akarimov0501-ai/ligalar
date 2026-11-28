-- Tournament archive with a 3-day retention window.
--
-- A completed tournament can be archived by an organization admin. It stays
-- restorable for 3 days, after which an hourly pg_cron job deletes it and all
-- of its data. Completed tournaments are normally immutable (see
-- guard_completed_tournament_mutation), so the guards get a narrow exemption
-- for deletes of tournaments whose retention window has expired.

alter table public.tournaments
  add column if not exists archived_at timestamptz;

create index if not exists tournaments_archived_at_idx
  on public.tournaments (archived_at)
  where archived_at is not null;

create schema if not exists private;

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
      and archived_at <= now() - interval '3 days'
  );
$$;

revoke all on function private.tournament_purge_due(uuid, uuid) from public, anon, authenticated;

-- Same as 20260930050635_tournament_integrity_merged, plus the purge exemption.
create or replace function public.guard_completed_tournament_mutation()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  target_organization_id uuid;
  target_tournament_id uuid;
begin
  if tg_op = 'DELETE' then
    target_organization_id := old.organization_id;
    target_tournament_id := old.tournament_id;

    if private.tournament_purge_due(target_organization_id, target_tournament_id) then
      return old;
    end if;
  else
    target_organization_id := new.organization_id;
    target_tournament_id := new.tournament_id;
  end if;

  perform 1 from public.tournaments
  where id = target_tournament_id and organization_id = target_organization_id
  for update;
  if tg_op = 'UPDATE' and (old.tournament_id is distinct from new.tournament_id or old.organization_id is distinct from new.organization_id) then
    if exists (select 1 from public.tournaments where id = old.tournament_id and organization_id = old.organization_id and status = 'completed'::public.tournament_status) then
      raise exception using errcode = '23514', message = 'completed_tournament_is_locked';
    end if;
  end if;
  if exists (
    select 1
    from public.tournaments
    where id = target_tournament_id
      and organization_id = target_organization_id
      and status = 'completed'::public.tournament_status
  ) then
    raise exception using
      errcode = '23514',
      constraint = 'completed_tournament_mutation_check',
      message = 'completed_tournament_is_locked';
  end if;

  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

revoke all privileges on function public.guard_completed_tournament_mutation() from public, anon, authenticated, service_role;

-- Same as 20260930090721_roster_guard_delete_and_race, plus the purge exemption.
create or replace function public.guard_team_roster_limit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  max_players integer;
  current_count integer;
  competition_status public.tournament_status;
  target_row public.players%rowtype;
begin
  if tg_op = 'DELETE' then
    target_row := old;
    if private.tournament_purge_due(old.organization_id, old.tournament_id) then
      return old;
    end if;
  else
    target_row := new;
  end if;

  select roster_limit, status
    into max_players, competition_status
  from public.tournaments
  where id = target_row.tournament_id and organization_id = target_row.organization_id;

  if competition_status = 'completed'::public.tournament_status then
    raise exception using
      errcode = '23514',
      constraint = 'players_tournament_open_check',
      message = 'roster_locked_tournament_completed';
  end if;

  if tg_op = 'DELETE' then
    return old;
  end if;

  if tg_op = 'UPDATE' and old.team_id = new.team_id then
    return new;
  end if;

  perform 1 from public.teams where id = new.team_id for update;

  select count(*) into current_count from public.players where team_id = new.team_id;

  if current_count >= max_players then
    raise exception using
      errcode = '23514',
      constraint = 'players_roster_limit_check',
      message = 'roster_limit_reached';
  end if;

  return new;
end;
$$;

revoke all privileges on function public.guard_team_roster_limit() from public, anon, authenticated, service_role;

-- Admin: archive a completed tournament.
create or replace function private.archive_tournament(target_tournament_id uuid)
returns timestamptz
language plpgsql
security definer
set search_path = ''
as $$
declare
  target public.tournaments%rowtype;
  archived timestamptz := now();
begin
  select * into target from public.tournaments where id = target_tournament_id for update;

  if not found or not public.has_organization_role(target.organization_id, array['admin']::public.app_role[]) then
    raise exception using errcode = '42501', message = 'tournament_archive_not_allowed';
  end if;

  if target.status <> 'completed'::public.tournament_status then
    raise exception using errcode = '23514', message = 'only_completed_tournament_can_be_archived';
  end if;

  if target.archived_at is not null then
    return target.archived_at;
  end if;

  update public.tournaments set archived_at = archived where id = target.id;
  return archived;
end;
$$;

-- Admin: take a tournament back out of the archive before it is purged.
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

  if target.archived_at <= now() - interval '3 days' then
    raise exception using errcode = '23514', message = 'tournament_archive_expired';
  end if;

  update public.tournaments set archived_at = null where id = target.id;
  return true;
end;
$$;

-- Deletes archived tournaments whose retention window ended. Children go first
-- because several foreign keys are ON DELETE RESTRICT (matches -> teams,
-- bracket_nodes -> teams / next node, matches -> bracket_nodes).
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
      and archived_at <= now() - interval '3 days'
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

revoke all on function private.archive_tournament(uuid) from public, anon, authenticated;
revoke all on function private.restore_tournament(uuid) from public, anon, authenticated;
revoke all on function private.purge_expired_archived_tournaments() from public, anon, authenticated;
grant execute on function private.archive_tournament(uuid) to authenticated;
grant execute on function private.restore_tournament(uuid) to authenticated;

-- Public wrappers (SECURITY INVOKER) so only `private` holds privileged logic.
create or replace function public.archive_tournament(target_tournament_id uuid)
returns timestamptz
language sql
security invoker
set search_path = ''
as $$ select private.archive_tournament(target_tournament_id); $$;

create or replace function public.restore_tournament(target_tournament_id uuid)
returns boolean
language sql
security invoker
set search_path = ''
as $$ select private.restore_tournament(target_tournament_id); $$;

revoke all on function public.archive_tournament(uuid) from public, anon, authenticated;
revoke all on function public.restore_tournament(uuid) from public, anon, authenticated;
grant execute on function public.archive_tournament(uuid) to authenticated;
grant execute on function public.restore_tournament(uuid) to authenticated;

-- Hourly purge. Supabase ships pg_cron; scheduling by name replaces an
-- existing job with the same name, so re-running this migration is safe.
create extension if not exists pg_cron;

select cron.schedule(
  'purge-archived-tournaments',
  '17 * * * *',
  $cron$select private.purge_expired_archived_tournaments();$cron$
);
