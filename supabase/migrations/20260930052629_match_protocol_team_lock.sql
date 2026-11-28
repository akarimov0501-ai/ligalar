-- Lock team registration after a tournament leaves draft and provide
-- one atomic write path for goals/cards + live score synchronization.

create or replace function public.guard_team_registration_period()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  competition_status public.tournament_status;
begin
  select status
    into competition_status
  from public.tournaments
  where id = new.tournament_id
    and organization_id = new.organization_id;

  if competition_status is null then
    raise exception using
      errcode = '23503',
      constraint = 'teams_tournament_fkey',
      message = 'team_tournament_not_found';
  end if;

  if competition_status <> 'draft'::public.tournament_status then
    raise exception using
      errcode = '23514',
      constraint = 'teams_registration_period_check',
      message = 'teams_can_only_be_added_while_tournament_is_draft';
  end if;

  return new;
end;
$$;

revoke all privileges on function public.guard_team_registration_period() from public, anon, authenticated, service_role;

drop trigger if exists teams_registration_period_guard on public.teams;
create trigger teams_registration_period_guard
before insert on public.teams
for each row execute function public.guard_team_registration_period();

create or replace function public.record_match_event(
  target_match_id uuid,
  target_team_id uuid,
  target_event_type public.match_event_type,
  target_player_name text,
  target_minute integer default null,
  target_note text default null
)
returns public.match_events
language plpgsql
security invoker
set search_path = ''
as $$
declare
  target_match public.matches%rowtype;
  created_event public.match_events%rowtype;
  normalized_player_name text;
  normalized_note text;
begin
  normalized_player_name := nullif(btrim(target_player_name), '');
  normalized_note := nullif(btrim(coalesce(target_note, '')), '');

  if normalized_player_name is null then
    raise exception using
      errcode = '22023',
      message = 'match_event_player_name_required';
  end if;

  if target_minute is not null and (target_minute < 0 or target_minute > 150) then
    raise exception using
      errcode = '22023',
      message = 'match_event_minute_out_of_range';
  end if;

  if target_event_type not in (
    'goal'::public.match_event_type,
    'yellow_card'::public.match_event_type,
    'red_card'::public.match_event_type
  ) then
    raise exception using
      errcode = '22023',
      message = 'unsupported_match_event_type';
  end if;

  select *
    into target_match
  from public.matches
  where id = target_match_id
  for update;

  if not found then
    raise exception using
      errcode = 'P0002',
      message = 'match_not_found';
  end if;

  if not public.can_manage_match(target_match.organization_id, target_match.id) then
    raise exception using
      errcode = '42501',
      message = 'match_event_write_not_allowed';
  end if;

  if target_match.status in (
    'completed'::public.match_status,
    'cancelled'::public.match_status
  ) then
    raise exception using
      errcode = '23514',
      constraint = 'match_events_open_match_check',
      message = 'match_is_not_open_for_events';
  end if;

  if target_team_id is distinct from target_match.home_team_id
    and target_team_id is distinct from target_match.away_team_id then
    raise exception using
      errcode = '23514',
      constraint = 'match_events_participating_team_fkey',
      message = 'match_events_team_must_participate_in_match';
  end if;

  insert into public.match_events (
    organization_id,
    tournament_id,
    match_id,
    team_id,
    player_name,
    event_type,
    minute,
    note
  ) values (
    target_match.organization_id,
    target_match.tournament_id,
    target_match.id,
    target_team_id,
    normalized_player_name,
    target_event_type,
    target_minute,
    normalized_note
  )
  returning * into created_event;

  update public.matches
  set
    home_score = home_score + case
      when target_event_type = 'goal'::public.match_event_type
        and target_team_id = home_team_id then 1
      else 0
    end,
    away_score = away_score + case
      when target_event_type = 'goal'::public.match_event_type
        and target_team_id = away_team_id then 1
      else 0
    end,
    status = case
      when status = 'scheduled'::public.match_status then 'live'::public.match_status
      else status
    end,
    minute = case
      when target_minute is null then minute
      else greatest(coalesce(minute, 0), target_minute)
    end
  where id = target_match.id;

  return created_event;
end;
$$;

revoke all privileges on function public.record_match_event(uuid, uuid, public.match_event_type, text, integer, text)
  from public, anon, authenticated, service_role;
grant execute on function public.record_match_event(uuid, uuid, public.match_event_type, text, integer, text)
  to authenticated;
