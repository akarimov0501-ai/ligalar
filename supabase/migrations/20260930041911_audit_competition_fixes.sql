-- Only synchronize a not-started playoff fixture from its stored bracket node.
-- Keep the match trigger SECURITY INVOKER and participant columns unavailable
-- to ordinary API updates. The private helper checks authorization explicitly.
create or replace function private.sync_bracket_fixture(target_node_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  node public.bracket_nodes%rowtype;
begin
  if (select auth.uid()) is null or not private.mfa_access_allowed() then
    raise exception using errcode = '42501', message = 'mfa_authenticated_session_required';
  end if;
  select * into node from public.bracket_nodes where id = target_node_id for update;
  if not found or not public.has_organization_role(node.organization_id, array['admin']::public.app_role[]) then
    raise exception using errcode = '42501', message = 'organization_admin_required';
  end if;
  if node.home_team_id is null or node.away_team_id is null then
    return;
  end if;
  update public.matches
  set home_team_id = node.home_team_id, away_team_id = node.away_team_id
  where bracket_node_id = node.id
    and organization_id = node.organization_id
    and tournament_id = node.tournament_id
    and status in ('scheduled'::public.match_status, 'cancelled'::public.match_status);
end;
$$;
revoke all on function private.sync_bracket_fixture(uuid) from public, anon, authenticated, service_role;
grant execute on function private.sync_bracket_fixture(uuid) to authenticated;

-- Each RPC runs in one transaction. The tournament lock serializes double-clicks
-- and concurrent requests; repeated calls return the existing bracket unchanged.
create or replace function public.create_tournament_bracket(target_tournament_id uuid)
returns setof public.bracket_nodes
language plpgsql
security invoker
set search_path = ''
as $$
declare
  competition public.tournaments%rowtype;
  entrants uuid[];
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
  if exists (select 1 from public.bracket_nodes where tournament_id = competition.id) then
    return query select * from public.bracket_nodes where tournament_id = competition.id order by stage, slot_number;
    return;
  end if;
  select array_agg(id order by name, id) into entrants
  from public.teams where tournament_id = competition.id
    and organization_id = competition.organization_id and is_active;
  if coalesce(array_length(entrants, 1), 0) not in (4, 8, 16) then
    raise exception using errcode = '22023', message = 'bracket_requires_4_8_or_16_active_teams';
  end if;
  parent_ids := null;
  round_size := 1;
  while round_size <= array_length(entrants, 1) / 2 loop
    stage_name := case round_size when 1 then 'final' when 2 then 'semifinal' when 4 then 'quarterfinal' else 'round_of_16' end;
    current_ids := array[]::uuid[];
    for slot in 1..round_size loop
      insert into public.bracket_nodes (
        organization_id, tournament_id, stage, slot_number,
        home_team_id, away_team_id, next_node_id, next_slot
      ) values (
        competition.organization_id, competition.id, stage_name, slot,
        case when round_size = array_length(entrants, 1) / 2 then entrants[slot * 2 - 1] end,
        case when round_size = array_length(entrants, 1) / 2 then entrants[slot * 2] end,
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
revoke all on function public.create_tournament_bracket(uuid) from public, anon, authenticated, service_role;
grant execute on function public.create_tournament_bracket(uuid) to authenticated;

create or replace function public.propagate_bracket_winner()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  current_node public.bracket_nodes%rowtype;
  target_node public.bracket_nodes%rowtype;
  downstream_match public.matches%rowtype;
  resolved_winner uuid;
  previous_winner uuid;
  current_target_team uuid;
begin
  if new.bracket_node_id is null then
    return new;
  end if;

  select *
    into current_node
  from public.bracket_nodes
  where id = new.bracket_node_id
    and organization_id = new.organization_id
    and tournament_id = new.tournament_id
    for update;

  if not found then
    raise exception using
      errcode = '23514',
      constraint = 'matches_bracket_node_fkey',
      message = 'bracket_node_not_found_for_match';
  end if;

  if current_node.home_team_id is distinct from new.home_team_id
    or current_node.away_team_id is distinct from new.away_team_id then
    raise exception using
      errcode = '23514',
      constraint = 'matches_bracket_participants_check',
      message = 'match_teams_must_match_bracket_node';
  end if;

  if tg_op = 'UPDATE' then
    if old.status = 'completed'::public.match_status then
      previous_winner := old.winner_team_id;

      if previous_winner is null then
        if old.home_score > old.away_score then
          previous_winner := old.home_team_id;
        elsif old.away_score > old.home_score then
          previous_winner := old.away_team_id;
        end if;
      end if;
    end if;
  end if;

  if new.status is distinct from 'completed'::public.match_status then
    new.winner_team_id := null;

    if previous_winner is null or current_node.next_node_id is null then
      return new;
    end if;

    select *
      into target_node
    from public.bracket_nodes
    where id = current_node.next_node_id
      and organization_id = new.organization_id
      and tournament_id = new.tournament_id
    for update;

    if not found then
      raise exception using
        errcode = '23514',
        constraint = 'bracket_nodes_next_node_fkey',
        message = 'next_bracket_node_not_found';
    end if;

    current_target_team := case current_node.next_slot
      when 'home' then target_node.home_team_id
      when 'away' then target_node.away_team_id
      else null
    end;

    if current_target_team is distinct from previous_winner then
      return new;
    end if;

    select *
      into downstream_match
    from public.matches
    where bracket_node_id = target_node.id
    limit 1 for update;

    if found and downstream_match.status in (
      'live'::public.match_status,
      'halftime'::public.match_status,
      'completed'::public.match_status
    ) then
      raise exception using
        errcode = '23514',
        constraint = 'matches_downstream_bracket_started_check',
        message = 'downstream_bracket_match_already_started';
    end if;

    if found then
      delete from public.matches
      where id = downstream_match.id
        and status in ('scheduled'::public.match_status, 'cancelled'::public.match_status);
    end if;

    update public.bracket_nodes
    set
      home_team_id = case
        when current_node.next_slot = 'home' and home_team_id = previous_winner then null
        else home_team_id
      end,
      away_team_id = case
        when current_node.next_slot = 'away' and away_team_id = previous_winner then null
        else away_team_id
      end
    where id = target_node.id;

    return new;
  end if;

  resolved_winner := new.winner_team_id;

  if resolved_winner is null then
    if new.home_score > new.away_score then
      resolved_winner := new.home_team_id;
    elsif new.away_score > new.home_score then
      resolved_winner := new.away_team_id;
    else
      raise exception using
        errcode = '23514',
        constraint = 'matches_bracket_winner_required_check',
        message = 'bracket_match_requires_winner';
    end if;
  end if;

  if resolved_winner is distinct from new.home_team_id
    and resolved_winner is distinct from new.away_team_id then
    raise exception using
      errcode = '23514',
      constraint = 'matches_winner_is_participant_check',
      message = 'winner_must_be_match_participant';
  end if;

  new.winner_team_id := resolved_winner;

  if current_node.next_node_id is null then
    return new;
  end if;

  select *
    into target_node
  from public.bracket_nodes
  where id = current_node.next_node_id
    and organization_id = new.organization_id
    and tournament_id = new.tournament_id
    for update;

  if not found then
    raise exception using
      errcode = '23514',
      constraint = 'bracket_nodes_next_node_fkey',
      message = 'next_bracket_node_not_found';
  end if;

  current_target_team := case current_node.next_slot
    when 'home' then target_node.home_team_id
    when 'away' then target_node.away_team_id
    else null
  end;

  select *
    into downstream_match
  from public.matches
  where bracket_node_id = target_node.id
  limit 1 for update;

  if found
    and downstream_match.status in (
      'live'::public.match_status,
      'halftime'::public.match_status,
      'completed'::public.match_status
    )
    and current_target_team is distinct from resolved_winner then
    raise exception using
      errcode = '23514',
      constraint = 'matches_downstream_bracket_started_check',
      message = 'downstream_bracket_match_already_started';
  end if;

  update public.bracket_nodes
  set
    home_team_id = case when current_node.next_slot = 'home' then resolved_winner else home_team_id end,
    away_team_id = case when current_node.next_slot = 'away' then resolved_winner else away_team_id end
  where id = target_node.id;

  perform private.sync_bracket_fixture(target_node.id);

  return new;
end;
$$;

revoke all privileges on function public.propagate_bracket_winner() from public, anon, authenticated, service_role;
