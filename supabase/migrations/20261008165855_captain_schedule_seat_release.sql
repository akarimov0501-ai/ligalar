-- Captains see the tournament they play in, and code-only sessions hand their
-- seats back when they sign out.
--
-- Captains are never organization members (captain_member_exclusive), and the
-- read policies were member-only, so a captain could not see the schedule,
-- results or table of their own tournament. A captain seat now grants read
-- access to that tournament, its teams, matches, bracket and match events.
-- Rosters stay limited to the captain's own team.
--
-- An anonymous session cannot be signed into again, so its seats were left
-- behind: viewer seats kept counting against the plan's limit for good.
-- release_my_invite_seats() frees them (viewer seats are deleted, captain and
-- staff seats wait for their personal code); the sign-out buttons call it.

create or replace function private.captain_tournament_ids()
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select distinct invite.tournament_id
  from public.invites as invite
  where invite.kind = 'captain'
    and invite.holder_user_id = (select auth.uid());
$$;

revoke all on function private.captain_tournament_ids() from public, anon, authenticated;
grant execute on function private.captain_tournament_ids() to authenticated;

create policy tournaments_select_captain on public.tournaments
  for select to authenticated
  using (id in (select private.captain_tournament_ids()));

create policy teams_select_captain on public.teams
  for select to authenticated
  using (tournament_id in (select private.captain_tournament_ids()));

create policy matches_select_captain on public.matches
  for select to authenticated
  using (tournament_id in (select private.captain_tournament_ids()));

create policy bracket_nodes_select_captain on public.bracket_nodes
  for select to authenticated
  using (tournament_id in (select private.captain_tournament_ids()));

create policy match_events_select_captain on public.match_events
  for select to authenticated
  using (tournament_id in (select private.captain_tournament_ids()));

create or replace function private.release_my_invite_seats()
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- Google accounts sign in again and keep their seats.
  if (select auth.uid()) is null or not private.is_anonymous_user() then
    return;
  end if;
  perform private.release_invite_seats((select auth.uid()));
end;
$$;

revoke all on function private.release_my_invite_seats() from public, anon, authenticated;
grant execute on function private.release_my_invite_seats() to authenticated;

-- Public wrapper (SECURITY INVOKER) so only `private` holds privileged logic.
create or replace function public.release_my_invite_seats()
returns void
language sql
security invoker
set search_path = ''
as $$ select private.release_my_invite_seats(); $$;

revoke all on function public.release_my_invite_seats() from public, anon, authenticated;
grant execute on function public.release_my_invite_seats() to authenticated;
