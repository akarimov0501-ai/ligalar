-- The organizer can delete a draft or active tournament together with all of
-- its data. Completed tournaments keep the archive flow (restorable for 3
-- days, then purged by pg_cron), so their locked results are never removed
-- without that grace period.
--
-- Same organizer rule as tournament creation: a non-anonymous admin without a
-- staff seat. The usual write guards still apply to every deleted row
-- (subscription must be running, MFA when enrolled).

create or replace function private.delete_tournament(target_tournament_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  target public.tournaments%rowtype;
begin
  select * into target from public.tournaments where id = target_tournament_id for update;

  if not found
    or not public.has_organization_role(target.organization_id, array['admin']::public.app_role[])
    or private.is_anonymous_user()
    or exists (
      select 1
      from public.invites
      where organization_id = target.organization_id
        and kind = 'staff'
        and holder_user_id = (select auth.uid())
    )
  then
    raise exception using errcode = '42501', message = 'tournament_delete_not_allowed';
  end if;

  if target.status = 'completed'::public.tournament_status then
    raise exception using errcode = '23514', message = 'completed_tournament_cannot_be_deleted';
  end if;

  -- Children first: several foreign keys are ON DELETE RESTRICT (matches ->
  -- teams / bracket_nodes, bracket_nodes -> teams / next node). Invites and
  -- tournament codes cascade with the tournament.
  delete from public.match_events where organization_id = target.organization_id and tournament_id = target.id;
  delete from public.matches where organization_id = target.organization_id and tournament_id = target.id;
  delete from public.bracket_nodes where organization_id = target.organization_id and tournament_id = target.id and stage = 'round_of_16';
  delete from public.bracket_nodes where organization_id = target.organization_id and tournament_id = target.id and stage = 'quarterfinal';
  delete from public.bracket_nodes where organization_id = target.organization_id and tournament_id = target.id and stage = 'semifinal';
  delete from public.bracket_nodes where organization_id = target.organization_id and tournament_id = target.id and stage = 'final';
  delete from public.players where organization_id = target.organization_id and tournament_id = target.id;
  delete from public.teams where organization_id = target.organization_id and tournament_id = target.id;
  delete from public.tournaments where id = target.id;

  return true;
end;
$$;

revoke all on function private.delete_tournament(uuid) from public, anon, authenticated;
grant execute on function private.delete_tournament(uuid) to authenticated;

-- Public wrapper (SECURITY INVOKER) so only `private` holds privileged logic.
create or replace function public.delete_tournament(target_tournament_id uuid)
returns boolean
language sql
security invoker
set search_path = ''
as $$ select private.delete_tournament(target_tournament_id); $$;

revoke all on function public.delete_tournament(uuid) from public, anon, authenticated;
grant execute on function public.delete_tournament(uuid) to authenticated;
