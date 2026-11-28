-- Protocol corrections: the organizer (or the match's referee) can remove a
-- wrongly recorded goal or card. While the match is open the score follows
-- the protocol, so removing a goal lowers it again (record_match_event raised
-- it). A finished match keeps the result the organizer entered; only the
-- protocol, and with it the top scorers, changes.
--
-- Match events of a completed tournament are locked like its matches, teams
-- and bracket: the same guard now also runs on match_events.

create or replace function private.delete_match_event(target_event_id uuid)
returns public.match_events
language plpgsql
security definer
set search_path = ''
as $$
declare
  target_match_id uuid;
  target_match public.matches%rowtype;
  removed public.match_events%rowtype;
begin
  select match_id into target_match_id from public.match_events where id = target_event_id;
  if not found then
    raise exception using errcode = 'P0002', message = 'match_event_not_found';
  end if;

  -- Same lock order as record_match_event: the match first, then its events.
  select * into target_match from public.matches where id = target_match_id for update;
  if not found
    or not private.mfa_access_allowed()
    or not public.can_manage_match(target_match.organization_id, target_match.id)
  then
    raise exception using errcode = '42501', message = 'match_event_write_not_allowed';
  end if;

  delete from public.match_events
  where id = target_event_id and match_id = target_match.id
  returning * into removed;
  if not found then
    raise exception using errcode = 'P0002', message = 'match_event_not_found';
  end if;

  if removed.event_type = 'goal'::public.match_event_type
    and target_match.status in (
      'scheduled'::public.match_status,
      'live'::public.match_status,
      'halftime'::public.match_status
    )
  then
    update public.matches
    set
      home_score = greatest(home_score - case when removed.team_id = home_team_id then 1 else 0 end, 0),
      away_score = greatest(away_score - case when removed.team_id = away_team_id then 1 else 0 end, 0)
    where id = target_match.id;
  end if;

  return removed;
end;
$$;

revoke all on function private.delete_match_event(uuid) from public, anon, authenticated;
grant execute on function private.delete_match_event(uuid) to authenticated;

-- Public wrapper (SECURITY INVOKER) so only `private` holds privileged logic.
create or replace function public.delete_match_event(target_event_id uuid)
returns public.match_events
language sql
security invoker
set search_path = ''
as $$ select * from private.delete_match_event(target_event_id); $$;

revoke all on function public.delete_match_event(uuid) from public, anon, authenticated;
grant execute on function public.delete_match_event(uuid) to authenticated;

create trigger match_events_completed_tournament_guard
  before insert or update or delete on public.match_events
  for each row execute function public.guard_completed_tournament_mutation();
