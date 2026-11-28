-- The playoff used to pair every active team in alphabetical order, ignoring the
-- group stage. The organizer now picks the entrants from the group standings
-- (lib/bracket.ts seeds them; the bracket modal lets them adjust the pairs) and
-- the RPC takes them in bracket order: slot 1 home, slot 1 away, slot 2 home, …
-- A 2-team bracket is a final only. Teams that did not qualify stay active, so
-- they keep their place in the group table.
drop function if exists public.create_tournament_bracket(uuid);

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
  parent_ids uuid[];
  current_ids uuid[];
  new_id uuid;
  round_size integer;
  slot integer;
  stage_name text;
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

  -- Re-index from 1 whatever bounds the caller's array has.
  select coalesce(array_agg(entrant order by position), array[]::uuid[]) into entrants
  from unnest(entrant_ids) with ordinality as listed (entrant, position);
  entrant_count := cardinality(entrants);
  if entrant_count not in (2, 4, 8, 16) then
    raise exception using errcode = '22023', message = 'bracket_requires_2_4_8_or_16_entrants';
  end if;
  if (select count(distinct entrant) from unnest(entrants) as listed (entrant)) <> entrant_count then
    raise exception using errcode = '22023', message = 'bracket_entrants_must_be_distinct';
  end if;
  if (
    select count(*) from public.teams
    where tournament_id = competition.id
      and organization_id = competition.organization_id
      and is_active
      and id = any(entrants)
  ) <> entrant_count then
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
      insert into public.bracket_nodes (
        organization_id, tournament_id, stage, slot_number,
        home_team_id, away_team_id, next_node_id, next_slot
      ) values (
        competition.organization_id, competition.id, stage_name, slot,
        case when round_size = entrant_count / 2 then entrants[slot * 2 - 1] end,
        case when round_size = entrant_count / 2 then entrants[slot * 2] end,
        case when round_size > 1 then parent_ids[(slot + 1) / 2] end,
        case when round_size > 1 then case when slot % 2 = 1 then 'home' else 'away' end end
      ) returning id into new_id;
      current_ids := array_append(current_ids, new_id);
    end loop;
    parent_ids := current_ids;
    round_size := round_size * 2;
  end loop;
  return query select * from public.bracket_nodes where tournament_id = competition.id order by stage, slot_number;
end;
$$;
revoke all on function public.create_tournament_bracket(uuid, uuid[]) from public, anon, authenticated, service_role;
grant execute on function public.create_tournament_bracket(uuid, uuid[]) to authenticated;
