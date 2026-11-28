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
    and tournament_id = new.tournament_id;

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
      and tournament_id = new.tournament_id;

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
    limit 1;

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
    and tournament_id = new.tournament_id;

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
  limit 1;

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

  update public.matches
  set
    home_team_id = case when current_node.next_slot = 'home' then resolved_winner else home_team_id end,
    away_team_id = case when current_node.next_slot = 'away' then resolved_winner else away_team_id end
  where bracket_node_id = target_node.id
    and status in ('scheduled'::public.match_status, 'cancelled'::public.match_status);

  return new;
end;
$$;

revoke all privileges on function public.propagate_bracket_winner() from public, anon, authenticated, service_role;
