-- Optimize MFA RLS auth.jwt() lookup as an init plan.

drop policy if exists "profiles_require_verified_mfa_when_enrolled" on public.profiles;
create policy "profiles_require_verified_mfa_when_enrolled"
  on public.profiles
  as restrictive
  for all
  to authenticated
  using ((array[((select auth.jwt())->>'aal')] <@ (
  select case
    when count(id) > 0 then array['aal2']
    else array['aal1', 'aal2']
  end
  from auth.mfa_factors
  where (select auth.uid()) = user_id
    and status = 'verified'
)))
  with check ((array[((select auth.jwt())->>'aal')] <@ (
  select case
    when count(id) > 0 then array['aal2']
    else array['aal1', 'aal2']
  end
  from auth.mfa_factors
  where (select auth.uid()) = user_id
    and status = 'verified'
)));

drop policy if exists "organizations_require_verified_mfa_when_enrolled" on public.organizations;
create policy "organizations_require_verified_mfa_when_enrolled"
  on public.organizations
  as restrictive
  for all
  to authenticated
  using ((array[((select auth.jwt())->>'aal')] <@ (
  select case
    when count(id) > 0 then array['aal2']
    else array['aal1', 'aal2']
  end
  from auth.mfa_factors
  where (select auth.uid()) = user_id
    and status = 'verified'
)))
  with check ((array[((select auth.jwt())->>'aal')] <@ (
  select case
    when count(id) > 0 then array['aal2']
    else array['aal1', 'aal2']
  end
  from auth.mfa_factors
  where (select auth.uid()) = user_id
    and status = 'verified'
)));

drop policy if exists "organization_members_require_verified_mfa_when_enrolled" on public.organization_members;
create policy "organization_members_require_verified_mfa_when_enrolled"
  on public.organization_members
  as restrictive
  for all
  to authenticated
  using ((array[((select auth.jwt())->>'aal')] <@ (
  select case
    when count(id) > 0 then array['aal2']
    else array['aal1', 'aal2']
  end
  from auth.mfa_factors
  where (select auth.uid()) = user_id
    and status = 'verified'
)))
  with check ((array[((select auth.jwt())->>'aal')] <@ (
  select case
    when count(id) > 0 then array['aal2']
    else array['aal1', 'aal2']
  end
  from auth.mfa_factors
  where (select auth.uid()) = user_id
    and status = 'verified'
)));

drop policy if exists "tournaments_require_verified_mfa_when_enrolled" on public.tournaments;
create policy "tournaments_require_verified_mfa_when_enrolled"
  on public.tournaments
  as restrictive
  for all
  to authenticated
  using ((array[((select auth.jwt())->>'aal')] <@ (
  select case
    when count(id) > 0 then array['aal2']
    else array['aal1', 'aal2']
  end
  from auth.mfa_factors
  where (select auth.uid()) = user_id
    and status = 'verified'
)))
  with check ((array[((select auth.jwt())->>'aal')] <@ (
  select case
    when count(id) > 0 then array['aal2']
    else array['aal1', 'aal2']
  end
  from auth.mfa_factors
  where (select auth.uid()) = user_id
    and status = 'verified'
)));

drop policy if exists "teams_require_verified_mfa_when_enrolled" on public.teams;
create policy "teams_require_verified_mfa_when_enrolled"
  on public.teams
  as restrictive
  for all
  to authenticated
  using ((array[((select auth.jwt())->>'aal')] <@ (
  select case
    when count(id) > 0 then array['aal2']
    else array['aal1', 'aal2']
  end
  from auth.mfa_factors
  where (select auth.uid()) = user_id
    and status = 'verified'
)))
  with check ((array[((select auth.jwt())->>'aal')] <@ (
  select case
    when count(id) > 0 then array['aal2']
    else array['aal1', 'aal2']
  end
  from auth.mfa_factors
  where (select auth.uid()) = user_id
    and status = 'verified'
)));

drop policy if exists "matches_require_verified_mfa_when_enrolled" on public.matches;
create policy "matches_require_verified_mfa_when_enrolled"
  on public.matches
  as restrictive
  for all
  to authenticated
  using ((array[((select auth.jwt())->>'aal')] <@ (
  select case
    when count(id) > 0 then array['aal2']
    else array['aal1', 'aal2']
  end
  from auth.mfa_factors
  where (select auth.uid()) = user_id
    and status = 'verified'
)))
  with check ((array[((select auth.jwt())->>'aal')] <@ (
  select case
    when count(id) > 0 then array['aal2']
    else array['aal1', 'aal2']
  end
  from auth.mfa_factors
  where (select auth.uid()) = user_id
    and status = 'verified'
)));

drop policy if exists "match_events_require_verified_mfa_when_enrolled" on public.match_events;
create policy "match_events_require_verified_mfa_when_enrolled"
  on public.match_events
  as restrictive
  for all
  to authenticated
  using ((array[((select auth.jwt())->>'aal')] <@ (
  select case
    when count(id) > 0 then array['aal2']
    else array['aal1', 'aal2']
  end
  from auth.mfa_factors
  where (select auth.uid()) = user_id
    and status = 'verified'
)))
  with check ((array[((select auth.jwt())->>'aal')] <@ (
  select case
    when count(id) > 0 then array['aal2']
    else array['aal1', 'aal2']
  end
  from auth.mfa_factors
  where (select auth.uid()) = user_id
    and status = 'verified'
)));

drop policy if exists "bracket_nodes_require_verified_mfa_when_enrolled" on public.bracket_nodes;
create policy "bracket_nodes_require_verified_mfa_when_enrolled"
  on public.bracket_nodes
  as restrictive
  for all
  to authenticated
  using ((array[((select auth.jwt())->>'aal')] <@ (
  select case
    when count(id) > 0 then array['aal2']
    else array['aal1', 'aal2']
  end
  from auth.mfa_factors
  where (select auth.uid()) = user_id
    and status = 'verified'
)))
  with check ((array[((select auth.jwt())->>'aal')] <@ (
  select case
    when count(id) > 0 then array['aal2']
    else array['aal1', 'aal2']
  end
  from auth.mfa_factors
  where (select auth.uid()) = user_id
    and status = 'verified'
)));
