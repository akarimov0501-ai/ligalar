-- Roster guard fixes:
-- 1. Deleting players from a completed tournament was still allowed because the
--    guard only ran on INSERT/UPDATE. Completed tournaments are now fully locked,
--    matching teams/matches/bracket_nodes (guard_completed_tournament_mutation).
-- 2. Two concurrent inserts could both pass the roster_limit count check. The
--    team row is now locked before counting so inserts per team are serialized.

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

drop trigger if exists players_roster_limit_guard on public.players;
create trigger players_roster_limit_guard
  before insert or update or delete on public.players
  for each row execute function public.guard_team_roster_limit();
