-- Byes: a bracket of 4, 8 or 16 slots may now hold fewer teams. An empty slot
-- (null in entrant_ids) is a bye: its first-round opponent goes straight to the
-- next stage when the bracket is created, so a cup of 6, 7 or 15 teams no
-- longer leaves anyone without a match. More than half of the slots must hold
-- a team (fewer fit a smaller bracket) and no first-round pair may be empty.
--
-- Group lock: the bracket is seeded from the final group tables, so once it
-- exists the group results and the group schedule stay as they are. To correct
-- a group result the organizer resets the bracket first (reset_tournament_bracket,
-- allowed until a playoff match has started) and creates it again.

create or replace function public.create_tournament_bracket(target_tournament_id uuid, entrant_ids uuid[])
returns setof public.bracket_nodes
language plpgsql
security invoker
set search_path = ''
as $$
declare
  competition public.tournaments%rowtype;
  entrants uuid[];
  entrant_count integer;
  team_count integer;
  parent_ids uuid[];
  current_ids uuid[];
  new_id uuid;
  round_size integer;
  slot integer;
  stage_name text;
  home_entrant uuid;
  away_entrant uuid;
begin
  if (select auth.uid()) is null or not private.mfa_access_allowed() then
    raise exception using errcode = '42501', message = 'mfa_authenticated_session_required';
  end if;
  select * into competition from public.tournaments where id = target_tournament_id for update;
  if not found or not public.has_organization_role(competition.organization_id, array['admin']::public.app_role[]) then
    raise exception using errcode = '42501', message = 'organization_admin_required';
  end if;
  -- The tournament lock serializes double-clicks; a repeated call returns the existing bracket.
  if exists (select 1 from public.bracket_nodes where tournament_id = competition.id) then
    return query select * from public.bracket_nodes where tournament_id = competition.id order by stage, slot_number;
    return;
  end if;

  -- Re-index from 1 whatever bounds the caller's array has; nulls are byes.
  select coalesce(array_agg(entrant order by position), array[]::uuid[]) into entrants
  from unnest(entrant_ids) with ordinality as listed (entrant, position);
  entrant_count := cardinality(entrants);
  if entrant_count not in (2, 4, 8, 16) then
    raise exception using errcode = '22023', message = 'bracket_requires_2_4_8_or_16_entrants';
  end if;
  select count(entrant) into team_count from unnest(entrants) as listed (entrant);
  if team_count < 2 or (entrant_count > 2 and team_count <= entrant_count / 2) or (entrant_count = 2 and team_count <> 2) then
    raise exception using errcode = '22023', message = 'bracket_too_many_byes';
  end if;
  for slot in 1..entrant_count / 2 loop
    if entrants[slot * 2 - 1] is null and entrants[slot * 2] is null then
      raise exception using errcode = '22023', message = 'bracket_pair_without_teams';
    end if;
  end loop;
  if (select count(distinct entrant) from unnest(entrants) as listed (entrant)) <> team_count then
    raise exception using errcode = '22023', message = 'bracket_entrants_must_be_distinct';
  end if;
  if (
    select count(*) from public.teams
    where tournament_id = competition.id
      and organization_id = competition.organization_id
      and is_active
      and id = any(entrants)
  ) <> team_count then
    raise exception using errcode = '22023', message = 'bracket_entrants_must_be_active_tournament_teams';
  end if;
  -- Seeding comes from the final group table, so every group match must be decided first.
  if exists (
    select 1 from public.matches
    where tournament_id = competition.id
      and organization_id = competition.organization_id
      and bracket_node_id is null
      and status not in ('completed'::public.match_status, 'cancelled'::public.match_status)
  ) then
    raise exception using errcode = '23514', message = 'group_stage_not_finished';
  end if;

  parent_ids := null;
  round_size := 1;
  while round_size <= entrant_count / 2 loop
    stage_name := case round_size when 1 then 'final' when 2 then 'semifinal' when 4 then 'quarterfinal' else 'round_of_16' end;
    current_ids := array[]::uuid[];
    for slot in 1..round_size loop
      home_entrant := null;
      away_entrant := null;
      if round_size = entrant_count / 2 then
        -- A team with a bye sits on the home side of its first-round pair.
        home_entrant := coalesce(entrants[slot * 2 - 1], entrants[slot * 2]);
        away_entrant := case when entrants[slot * 2 - 1] is null then null else entrants[slot * 2] end;
      end if;
      insert into public.bracket_nodes (
        organization_id, tournament_id, stage, slot_number,
        home_team_id, away_team_id, next_node_id, next_slot
      ) values (
        competition.organization_id, competition.id, stage_name, slot,
        home_entrant,
        away_entrant,
        case when round_size > 1 then parent_ids[(slot + 1) / 2] end,
        case when round_size > 1 then case when slot % 2 = 1 then 'home' else 'away' end end
      ) returning id into new_id;
      current_ids := array_append(current_ids, new_id);
      -- The bye winner moves on at once; its pair never gets a match.
      if round_size = entrant_count / 2 and round_size > 1 and away_entrant is null then
        update public.bracket_nodes
        set
          home_team_id = case when slot % 2 = 1 then home_entrant else home_team_id end,
          away_team_id = case when slot % 2 = 0 then home_entrant else away_team_id end
        where id = parent_ids[(slot + 1) / 2];
      end if;
    end loop;
    parent_ids := current_ids;
    round_size := round_size * 2;
  end loop;
  return query select * from public.bracket_nodes where tournament_id = competition.id order by stage, slot_number;
end;
$$;

revoke all on function public.create_tournament_bracket(uuid, uuid[]) from public, anon, authenticated, service_role;
grant execute on function public.create_tournament_bracket(uuid, uuid[]) to authenticated;

create or replace function private.guard_group_matches_after_bracket()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' then
    if old.bracket_node_id is not null
      or (new.home_score, new.away_score, new.status, new.home_team_id, new.away_team_id, new.round_number)
        is not distinct from (old.home_score, old.away_score, old.status, old.home_team_id, old.away_team_id, old.round_number)
    then
      return new;
    end if;
  elsif new.bracket_node_id is not null then
    return new;
  end if;

  if exists (
    select 1 from public.bracket_nodes
    where organization_id = new.organization_id and tournament_id = new.tournament_id
  ) then
    raise exception using errcode = '23514', message = 'group_stage_locked_by_playoff';
  end if;
  return new;
end;
$$;

revoke all on function private.guard_group_matches_after_bracket() from public, anon, authenticated;

drop trigger if exists matches_group_locked_by_playoff on public.matches;
create trigger matches_group_locked_by_playoff
  before insert or update on public.matches
  for each row execute function private.guard_group_matches_after_bracket();
