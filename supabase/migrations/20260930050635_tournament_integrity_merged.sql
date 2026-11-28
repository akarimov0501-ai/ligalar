-- Tournament lifecycle and match integrity hardening.
-- Applied to the live project on 2026-09-30; recovered from
-- supabase_migrations.schema_migrations so the repository matches production.

do $$
begin
  if exists (
    select 1
    from public.matches as m
    join public.tournaments as t
      on t.id = m.tournament_id
     and t.organization_id = m.organization_id
    where m.status <> 'cancelled'::public.match_status
      and (
        (t.start_date is not null and (m.kickoff_at at time zone 'Asia/Tashkent')::date < t.start_date)
        or (t.end_date is not null and (m.kickoff_at at time zone 'Asia/Tashkent')::date > t.end_date)
      )
  ) then
    raise exception 'matches_outside_tournament_dates_must_be_resolved';
  end if;

  if exists (
    select 1
    from public.matches as m
    join public.teams as home
      on home.organization_id = m.organization_id
     and home.tournament_id = m.tournament_id
     and home.id = m.home_team_id
    join public.teams as away
      on away.organization_id = m.organization_id
     and away.tournament_id = m.tournament_id
     and away.id = m.away_team_id
    where m.bracket_node_id is null
      and m.status <> 'cancelled'::public.match_status
      and home.group_name <> away.group_name
  ) then
    raise exception 'cross_group_group_stage_matches_must_be_resolved';
  end if;

  if exists (
    select 1
    from public.matches as first_match
    join public.matches as second_match
      on second_match.organization_id = first_match.organization_id
     and second_match.tournament_id = first_match.tournament_id
     and second_match.round_number = first_match.round_number
     and second_match.id > first_match.id
     and second_match.bracket_node_id is null
     and second_match.status <> 'cancelled'::public.match_status
     and (
       second_match.home_team_id in (first_match.home_team_id, first_match.away_team_id)
       or second_match.away_team_id in (first_match.home_team_id, first_match.away_team_id)
     )
    where first_match.bracket_node_id is null
      and first_match.status <> 'cancelled'::public.match_status
  ) then
    raise exception 'same_team_multiple_matches_in_round_must_be_resolved';
  end if;

  if exists (
    select 1
    from public.matches as first_match
    join public.matches as second_match
      on second_match.organization_id = first_match.organization_id
     and second_match.tournament_id = first_match.tournament_id
     and second_match.kickoff_at = first_match.kickoff_at
     and second_match.id > first_match.id
     and second_match.status <> 'cancelled'::public.match_status
     and (
       second_match.home_team_id in (first_match.home_team_id, first_match.away_team_id)
       or second_match.away_team_id in (first_match.home_team_id, first_match.away_team_id)
     )
    where first_match.status <> 'cancelled'::public.match_status
  ) then
    raise exception 'simultaneous_team_matches_must_be_resolved';
  end if;

  if exists (
    select 1
    from public.matches as m
    join public.organization_members as membership
      on membership.organization_id = m.organization_id
     and membership.user_id = m.referee_id
    where m.referee_id is not null
      and (
        membership.status <> 'active'::public.membership_status
        or membership.role <> 'referee'::public.app_role
      )
  ) then
    raise exception 'invalid_referee_assignments_must_be_resolved';
  end if;
end;
$$;

drop index if exists public.matches_organization_tournament_round_teams_key;

create unique index matches_group_round_teams_key
  on public.matches (
    organization_id,
    tournament_id,
    round_number,
    least(home_team_id, away_team_id),
    greatest(home_team_id, away_team_id)
  )
  where bracket_node_id is null
    and status <> 'cancelled'::public.match_status;

create or replace function public.guard_tournament_lifecycle()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.status = 'completed'::public.tournament_status
    and new.status is distinct from old.status then
    raise exception using
      errcode = '23514',
      constraint = 'tournaments_status_transition_check',
      message = 'completed_tournament_cannot_be_reopened';
  end if;

  if old.status = 'active'::public.tournament_status
    and new.status = 'draft'::public.tournament_status then
    raise exception using
      errcode = '23514',
      constraint = 'tournaments_status_transition_check',
      message = 'active_tournament_cannot_return_to_draft';
  end if;

  if old.status = 'draft'::public.tournament_status
    and new.status = 'completed'::public.tournament_status then
    raise exception using
      errcode = '23514',
      constraint = 'tournaments_status_transition_check',
      message = 'draft_tournament_cannot_be_completed';
  end if;

  if new.status = 'completed'::public.tournament_status
    and old.status is distinct from 'completed'::public.tournament_status then
    if exists (
      select 1
      from public.matches
      where organization_id = new.organization_id
        and tournament_id = new.id
        and status not in ('completed'::public.match_status, 'cancelled'::public.match_status)
    ) then
      raise exception using
        errcode = '23514',
        constraint = 'tournaments_completion_matches_check',
        message = 'tournament_has_unfinished_matches';
    end if;

    if exists (
      select 1
      from public.bracket_nodes
      where organization_id = new.organization_id
        and tournament_id = new.id
    ) and not exists (
      select 1
      from public.bracket_nodes as final_node
      join public.matches as final_match
        on final_match.bracket_node_id = final_node.id
       and final_match.organization_id = final_node.organization_id
       and final_match.tournament_id = final_node.tournament_id
      where final_node.organization_id = new.organization_id
        and final_node.tournament_id = new.id
        and final_node.stage = 'final'
        and final_match.status = 'completed'::public.match_status
    ) then
      raise exception using
        errcode = '23514',
        constraint = 'tournaments_completion_bracket_check',
        message = 'tournament_playoff_final_not_completed';
    end if;
  end if;

  if new.start_date is distinct from old.start_date
    or new.end_date is distinct from old.end_date then
    if exists (
      select 1
      from public.matches
      where organization_id = new.organization_id
        and tournament_id = new.id
        and status <> 'cancelled'::public.match_status
        and (
          (new.start_date is not null and (kickoff_at at time zone 'Asia/Tashkent')::date < new.start_date)
          or (new.end_date is not null and (kickoff_at at time zone 'Asia/Tashkent')::date > new.end_date)
        )
    ) then
      raise exception using
        errcode = '23514',
        constraint = 'tournaments_date_range_matches_check',
        message = 'tournament_dates_exclude_existing_matches';
    end if;
  end if;

  return new;
end;
$$;

revoke all privileges on function public.guard_tournament_lifecycle() from public, anon, authenticated, service_role;

drop trigger if exists tournaments_guard_lifecycle on public.tournaments;
create trigger tournaments_guard_lifecycle
  before update of status, start_date, end_date
  on public.tournaments
  for each row
  execute function public.guard_tournament_lifecycle();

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

drop trigger if exists teams_completed_tournament_guard on public.teams;
create trigger teams_completed_tournament_guard
  before insert or update or delete on public.teams
  for each row
  execute function public.guard_completed_tournament_mutation();

drop trigger if exists matches_completed_tournament_guard on public.matches;
create trigger matches_completed_tournament_guard
  before insert or update or delete on public.matches
  for each row
  execute function public.guard_completed_tournament_mutation();

drop trigger if exists bracket_nodes_completed_tournament_guard on public.bracket_nodes;
create trigger bracket_nodes_completed_tournament_guard
  before insert or update or delete on public.bracket_nodes
  for each row
  execute function public.guard_completed_tournament_mutation();

create or replace function public.protect_team_competition_state()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.group_name is distinct from old.group_name then
    if exists (
      select 1
      from public.matches
      where organization_id = new.organization_id
        and tournament_id = new.tournament_id
        and status <> 'cancelled'::public.match_status
        and (home_team_id = new.id or away_team_id = new.id)
    ) or exists (
      select 1
      from public.bracket_nodes
      where organization_id = new.organization_id
        and tournament_id = new.tournament_id
        and (home_team_id = new.id or away_team_id = new.id)
    ) then
      raise exception using
        errcode = '23514',
        constraint = 'teams_group_lock_check',
        message = 'team_group_locked_after_scheduling';
    end if;
  end if;

  if old.is_active
    and not new.is_active then
    if exists (
      select 1
      from public.matches
      where organization_id = new.organization_id
        and tournament_id = new.tournament_id
        and status in (
          'scheduled'::public.match_status,
          'live'::public.match_status,
          'halftime'::public.match_status
        )
        and (home_team_id = new.id or away_team_id = new.id)
    ) or exists (
      select 1
      from public.bracket_nodes as node
      left join public.matches as linked_match
        on linked_match.bracket_node_id = node.id
       and linked_match.organization_id = node.organization_id
       and linked_match.tournament_id = node.tournament_id
      where node.organization_id = new.organization_id
        and node.tournament_id = new.tournament_id
        and (node.home_team_id = new.id or node.away_team_id = new.id)
        and (linked_match.id is null or linked_match.status <> 'completed'::public.match_status)
    ) then
      raise exception using
        errcode = '23514',
        constraint = 'teams_archive_unfinished_matches_check',
        message = 'team_has_unfinished_matches';
    end if;
  end if;

  return new;
end;
$$;

revoke all privileges on function public.protect_team_competition_state() from public, anon, authenticated, service_role;

drop trigger if exists teams_protect_competition_state on public.teams;
create trigger teams_protect_competition_state
  before update of group_name, is_active
  on public.teams
  for each row
  execute function public.protect_team_competition_state();

create or replace function public.validate_match_integrity()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  tournament_row public.tournaments%rowtype;
  home_team public.teams%rowtype;
  away_team public.teams%rowtype;
  bracket_node public.bracket_nodes%rowtype;
  participants_changed boolean := true;
begin
  select *
    into tournament_row
  from public.tournaments
  where id = new.tournament_id
    and organization_id = new.organization_id
  for update;

  if not found then
    raise exception using
      errcode = '23514',
      constraint = 'matches_tournament_fkey',
      message = 'match_tournament_not_found';
  end if;

  if tournament_row.status = 'completed'::public.tournament_status then
    raise exception using
      errcode = '23514',
      constraint = 'completed_tournament_mutation_check',
      message = 'completed_tournament_is_locked';
  end if;

  if (tournament_row.start_date is not null
      and (new.kickoff_at at time zone 'Asia/Tashkent')::date < tournament_row.start_date)
    or (tournament_row.end_date is not null
      and (new.kickoff_at at time zone 'Asia/Tashkent')::date > tournament_row.end_date) then
    raise exception using
      errcode = '23514',
      constraint = 'matches_tournament_date_range_check',
      message = 'match_outside_tournament_dates';
  end if;

  select *
    into home_team
  from public.teams
  where id = new.home_team_id
    and organization_id = new.organization_id
    and tournament_id = new.tournament_id;

  if not found then
    raise exception using
      errcode = '23514',
      constraint = 'matches_home_team_fkey',
      message = 'home_team_not_found_for_tournament';
  end if;

  select *
    into away_team
  from public.teams
  where id = new.away_team_id
    and organization_id = new.organization_id
    and tournament_id = new.tournament_id;

  if not found then
    raise exception using
      errcode = '23514',
      constraint = 'matches_away_team_fkey',
      message = 'away_team_not_found_for_tournament';
  end if;

  if tg_op = 'UPDATE' then
    participants_changed :=
      new.home_team_id is distinct from old.home_team_id
      or new.away_team_id is distinct from old.away_team_id;
  end if;

  if participants_changed
    and (not home_team.is_active or not away_team.is_active) then
    raise exception using
      errcode = '23514',
      constraint = 'matches_active_teams_check',
      message = 'match_requires_active_teams';
  end if;

  if new.bracket_node_id is null then
    if new.status <> 'cancelled'::public.match_status
      and home_team.group_name <> away_team.group_name then
      raise exception using
        errcode = '23514',
        constraint = 'matches_group_stage_group_check',
        message = 'group_stage_match_requires_same_group';
    end if;
  else
    select *
      into bracket_node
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

    if bracket_node.home_team_id is distinct from new.home_team_id
      or bracket_node.away_team_id is distinct from new.away_team_id then
      raise exception using
        errcode = '23514',
        constraint = 'matches_bracket_participants_check',
        message = 'match_teams_must_match_bracket_node';
    end if;
  end if;

  if new.status <> 'cancelled'::public.match_status then
    if new.bracket_node_id is null and exists (
      select 1
      from public.matches as other_match
      where other_match.organization_id = new.organization_id
        and other_match.tournament_id = new.tournament_id
        and other_match.id is distinct from new.id
        and other_match.bracket_node_id is null
        and other_match.status <> 'cancelled'::public.match_status
        and other_match.round_number = new.round_number
        and (
          other_match.home_team_id in (new.home_team_id, new.away_team_id)
          or other_match.away_team_id in (new.home_team_id, new.away_team_id)
        )
    ) then
      raise exception using
        errcode = '23505',
        constraint = 'matches_team_once_per_round_check',
        message = 'team_already_scheduled_in_round';
    end if;

    if exists (
      select 1
      from public.matches as other_match
      where other_match.organization_id = new.organization_id
        and other_match.tournament_id = new.tournament_id
        and other_match.id is distinct from new.id
        and other_match.status <> 'cancelled'::public.match_status
        and other_match.kickoff_at = new.kickoff_at
        and (
          other_match.home_team_id in (new.home_team_id, new.away_team_id)
          or other_match.away_team_id in (new.home_team_id, new.away_team_id)
        )
    ) then
      raise exception using
        errcode = '23505',
        constraint = 'matches_team_simultaneous_check',
        message = 'team_has_simultaneous_match';
    end if;
  end if;

  return new;
end;
$$;

revoke all privileges on function public.validate_match_integrity() from public, anon, authenticated, service_role;

drop trigger if exists matches_integrity_guard on public.matches;
create trigger matches_integrity_guard
  before insert or update of
    home_team_id,
    away_team_id,
    kickoff_at,
    status,
    round_number,
    bracket_node_id
  on public.matches
  for each row
  execute function public.validate_match_integrity();

create or replace function public.validate_match_referee()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.referee_id is not null and not exists (
    select 1
    from public.organization_members
    where organization_id = new.organization_id
      and user_id = new.referee_id
      and status = 'active'::public.membership_status
      and role = 'referee'::public.app_role
  ) then
    raise exception using
      errcode = '23514',
      constraint = 'matches_referee_membership_fkey',
      message = 'match_referee_must_be_active_referee';
  end if;

  return new;
end;
$$;

create or replace function public.can_manage_match(target_organization_id uuid, target_match_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.has_organization_role(
    target_organization_id,
    array['admin']::public.app_role[]
  )
  or exists (
    select 1
    from public.matches
    where id = target_match_id
      and organization_id = target_organization_id
      and referee_id = (select auth.uid())
      and public.has_organization_role(
        organization_id,
        array['referee']::public.app_role[]
      )
  );
$$;

revoke all privileges on function public.can_manage_match(uuid, uuid) from public, anon;
grant execute on function public.can_manage_match(uuid, uuid) to authenticated, service_role;

drop policy if exists matches_update_admin on public.matches;
drop policy if exists matches_update_admin_or_referee on public.matches;

create policy matches_update_admin_or_referee
  on public.matches
  for update
  to authenticated
  using (public.can_manage_match(organization_id, id))
  with check (public.can_manage_match(organization_id, id));

create or replace function public.protect_referee_match_update()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if current_user in ('postgres', 'service_role') then
    return new;
  end if;

  if public.has_organization_role(
    old.organization_id,
    array['admin']::public.app_role[]
  ) then
    return new;
  end if;

  if (select auth.uid()) is null
    or old.referee_id is distinct from (select auth.uid())
    or not public.has_organization_role(
      old.organization_id,
      array['referee']::public.app_role[]
    ) then
    raise exception using
      errcode = '42501',
      message = 'match_update_not_allowed';
  end if;

  if new.organization_id is distinct from old.organization_id
    or new.tournament_id is distinct from old.tournament_id
    or new.home_team_id is distinct from old.home_team_id
    or new.away_team_id is distinct from old.away_team_id
    or new.kickoff_at is distinct from old.kickoff_at
    or new.venue is distinct from old.venue
    or new.referee_id is distinct from old.referee_id
    or new.round_number is distinct from old.round_number
    or new.bracket_node_id is distinct from old.bracket_node_id then
    raise exception using
      errcode = '42501',
      message = 'referee_can_only_update_match_progress';
  end if;

  return new;
end;
$$;

revoke all privileges on function public.protect_referee_match_update() from public, anon, authenticated, service_role;

drop trigger if exists matches_protect_referee_match_update on public.matches;
create trigger matches_protect_referee_match_update
  before update on public.matches
  for each row
  execute function public.protect_referee_match_update();

create or replace function public.propagate_bracket_winner()
returns trigger
language plpgsql
security definer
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

  -- Privileged trigger propagation is limited to the authorized source match.
  -- API callers cannot execute this trigger directly or update participant columns.
  if (select auth.uid()) is not null and (
    not private.mfa_access_allowed()
    or not public.can_manage_match(new.organization_id, new.id)
  ) then
    raise exception using errcode = '42501', message = 'authorized_match_session_required';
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

  select * into target_node from public.bracket_nodes where id = target_node.id;
  if target_node.home_team_id is not null and target_node.away_team_id is not null then
    update public.matches
    set home_team_id = target_node.home_team_id, away_team_id = target_node.away_team_id
    where bracket_node_id = target_node.id
      and organization_id = new.organization_id and tournament_id = new.tournament_id
      and status in ('scheduled'::public.match_status, 'cancelled'::public.match_status);
  end if;

  return new;
end;
$$;

revoke all privileges on function public.propagate_bracket_winner() from public, anon, authenticated, service_role;

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    if not exists (
      select 1
      from pg_publication_tables
      where pubname = 'supabase_realtime'
        and schemaname = 'public'
        and tablename = 'bracket_nodes'
    ) then
      alter publication supabase_realtime add table public.bracket_nodes;
    end if;
  end if;
end;
$$;
