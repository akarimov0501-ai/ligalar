-- A tournament starts either with the group stage (the draw builds round robins,
-- the playoff is seeded from the tables) or straight with the playoff (a
-- knockout cup: the bracket is drawn from the registered teams). The choice is
-- made when the tournament is created and can be changed until the schedule or
-- the bracket exists. A playoff-start tournament has no group matches.

alter table public.tournaments
  add column start_stage text not null default 'group';
alter table public.tournaments
  add constraint tournaments_start_stage_check check (start_stage in ('group', 'playoff'));

grant insert (start_stage) on table public.tournaments to authenticated;
grant update (start_stage) on table public.tournaments to authenticated;

create or replace function private.guard_tournament_start_stage_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.start_stage is distinct from old.start_stage and (
    exists (select 1 from public.matches where organization_id = new.organization_id and tournament_id = new.id)
    or exists (select 1 from public.bracket_nodes where organization_id = new.organization_id and tournament_id = new.id)
  ) then
    raise exception using
      errcode = '23514',
      message = 'tournament_start_stage_locked';
  end if;
  return new;
end;
$$;

revoke all on function private.guard_tournament_start_stage_change() from public, anon, authenticated;

create trigger tournaments_start_stage_guard
  before update of start_stage on public.tournaments
  for each row execute function private.guard_tournament_start_stage_change();

-- Group matches only exist in a tournament that starts with the group stage.
-- The tournament row lock taken by validate_match_integrity serializes this
-- check with a concurrent start_stage change.
create or replace function private.guard_playoff_start_group_match()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.bracket_node_id is null and exists (
    select 1 from public.tournaments
    where id = new.tournament_id
      and organization_id = new.organization_id
      and start_stage = 'playoff'
  ) then
    raise exception using
      errcode = '23514',
      message = 'playoff_start_has_no_group_matches';
  end if;
  return new;
end;
$$;

revoke all on function private.guard_playoff_start_group_match() from public, anon, authenticated;

create trigger matches_playoff_start_guard
  before insert or update of bracket_node_id on public.matches
  for each row execute function private.guard_playoff_start_group_match();
