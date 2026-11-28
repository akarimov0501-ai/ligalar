-- The organizer can rebuild the playoff bracket until it is in play: the
-- bracket and its scheduled playoff matches are removed in one transaction and
-- create_tournament_bracket can run again. Once a playoff match has started
-- or finished (results already moved winners forward) the bracket stays.

create or replace function public.reset_tournament_bracket(target_tournament_id uuid)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  competition public.tournaments%rowtype;
begin
  if (select auth.uid()) is null or not private.mfa_access_allowed() then
    raise exception using errcode = '42501', message = 'mfa_authenticated_session_required';
  end if;
  -- Same lock as create_tournament_bracket, so a reset and a create never interleave.
  select * into competition from public.tournaments where id = target_tournament_id for update;
  if not found or not public.has_organization_role(competition.organization_id, array['admin']::public.app_role[]) then
    raise exception using errcode = '42501', message = 'organization_admin_required';
  end if;

  if exists (
    select 1 from public.matches
    where tournament_id = competition.id
      and organization_id = competition.organization_id
      and bracket_node_id is not null
      and status not in ('scheduled'::public.match_status, 'cancelled'::public.match_status)
  ) then
    raise exception using errcode = '23514', message = 'bracket_already_in_play';
  end if;

  delete from public.matches
  where organization_id = competition.organization_id
    and tournament_id = competition.id
    and bracket_node_id is not null;
  -- next_node_id is ON DELETE RESTRICT: earlier stages go first.
  delete from public.bracket_nodes where organization_id = competition.organization_id and tournament_id = competition.id and stage = 'round_of_16';
  delete from public.bracket_nodes where organization_id = competition.organization_id and tournament_id = competition.id and stage = 'quarterfinal';
  delete from public.bracket_nodes where organization_id = competition.organization_id and tournament_id = competition.id and stage = 'semifinal';
  delete from public.bracket_nodes where organization_id = competition.organization_id and tournament_id = competition.id and stage = 'final';
end;
$$;

revoke all on function public.reset_tournament_bracket(uuid) from public, anon, authenticated, service_role;
grant execute on function public.reset_tournament_bracket(uuid) to authenticated;
