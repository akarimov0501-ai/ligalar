create schema if not exists private;

create or replace function private.mfa_access_allowed()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select
    (select auth.uid()) is not null
    and (
      coalesce((select auth.jwt() ->> 'aal'), 'aal1') = 'aal2'
      or not exists (
        select 1
        from auth.mfa_factors
        where user_id = (select auth.uid())
          and status = 'verified'
      )
    );
$$;

revoke all on function private.mfa_access_allowed() from public, anon, authenticated;
grant usage on schema private to authenticated;
grant execute on function private.mfa_access_allowed() to authenticated;

drop policy if exists organization_members_require_verified_mfa_when_enrolled on public.organization_members;
create policy organization_members_require_verified_mfa_when_enrolled
  on public.organization_members
  as restrictive
  for all
  to authenticated
  using ((select private.mfa_access_allowed()))
  with check ((select private.mfa_access_allowed()));

drop policy if exists organizations_require_verified_mfa_when_enrolled on public.organizations;
create policy organizations_require_verified_mfa_when_enrolled
  on public.organizations
  as restrictive
  for all
  to authenticated
  using ((select private.mfa_access_allowed()))
  with check ((select private.mfa_access_allowed()));

drop policy if exists profiles_require_verified_mfa_when_enrolled on public.profiles;
create policy profiles_require_verified_mfa_when_enrolled
  on public.profiles
  as restrictive
  for all
  to authenticated
  using ((select private.mfa_access_allowed()))
  with check ((select private.mfa_access_allowed()));

drop policy if exists tournaments_require_verified_mfa_when_enrolled on public.tournaments;
create policy tournaments_require_verified_mfa_when_enrolled
  on public.tournaments
  as restrictive
  for all
  to authenticated
  using ((select private.mfa_access_allowed()))
  with check ((select private.mfa_access_allowed()));

drop policy if exists teams_require_verified_mfa_when_enrolled on public.teams;
create policy teams_require_verified_mfa_when_enrolled
  on public.teams
  as restrictive
  for all
  to authenticated
  using ((select private.mfa_access_allowed()))
  with check ((select private.mfa_access_allowed()));

drop policy if exists matches_require_verified_mfa_when_enrolled on public.matches;
create policy matches_require_verified_mfa_when_enrolled
  on public.matches
  as restrictive
  for all
  to authenticated
  using ((select private.mfa_access_allowed()))
  with check ((select private.mfa_access_allowed()));

drop policy if exists match_events_require_verified_mfa_when_enrolled on public.match_events;
create policy match_events_require_verified_mfa_when_enrolled
  on public.match_events
  as restrictive
  for all
  to authenticated
  using ((select private.mfa_access_allowed()))
  with check ((select private.mfa_access_allowed()));

drop policy if exists bracket_nodes_require_verified_mfa_when_enrolled on public.bracket_nodes;
create policy bracket_nodes_require_verified_mfa_when_enrolled
  on public.bracket_nodes
  as restrictive
  for all
  to authenticated
  using ((select private.mfa_access_allowed()))
  with check ((select private.mfa_access_allowed()));
