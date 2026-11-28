-- Defense in depth for SECURITY DEFINER RPCs and direct writes.
-- Statement-level triggers enforce AAL2 for users who have enrolled MFA.

create schema if not exists private;
revoke all on schema private from public;

create or replace function private.enforce_mfa_if_enrolled()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select auth.uid()) is not null
    and exists (
      select 1
      from auth.mfa_factors
      where user_id = (select auth.uid())
        and status = 'verified'
    )
    and coalesce((select auth.jwt()->>'aal'), 'aal1') <> 'aal2'
  then
    raise exception using
      errcode = '42501',
      message = 'mfa_verification_required';
  end if;

  return null;
end;
$$;

revoke all on function private.enforce_mfa_if_enrolled() from public;

drop trigger if exists "profiles_enforce_mfa_if_enrolled" on public.profiles;
create trigger "profiles_enforce_mfa_if_enrolled"
before insert or update or delete on public.profiles
for each statement
execute function private.enforce_mfa_if_enrolled();

drop trigger if exists "organizations_enforce_mfa_if_enrolled" on public.organizations;
create trigger "organizations_enforce_mfa_if_enrolled"
before insert or update or delete on public.organizations
for each statement
execute function private.enforce_mfa_if_enrolled();

drop trigger if exists "organization_members_enforce_mfa_if_enrolled" on public.organization_members;
create trigger "organization_members_enforce_mfa_if_enrolled"
before insert or update or delete on public.organization_members
for each statement
execute function private.enforce_mfa_if_enrolled();

drop trigger if exists "tournaments_enforce_mfa_if_enrolled" on public.tournaments;
create trigger "tournaments_enforce_mfa_if_enrolled"
before insert or update or delete on public.tournaments
for each statement
execute function private.enforce_mfa_if_enrolled();

drop trigger if exists "teams_enforce_mfa_if_enrolled" on public.teams;
create trigger "teams_enforce_mfa_if_enrolled"
before insert or update or delete on public.teams
for each statement
execute function private.enforce_mfa_if_enrolled();

drop trigger if exists "matches_enforce_mfa_if_enrolled" on public.matches;
create trigger "matches_enforce_mfa_if_enrolled"
before insert or update or delete on public.matches
for each statement
execute function private.enforce_mfa_if_enrolled();

drop trigger if exists "match_events_enforce_mfa_if_enrolled" on public.match_events;
create trigger "match_events_enforce_mfa_if_enrolled"
before insert or update or delete on public.match_events
for each statement
execute function private.enforce_mfa_if_enrolled();

drop trigger if exists "bracket_nodes_enforce_mfa_if_enrolled" on public.bracket_nodes;
create trigger "bracket_nodes_enforce_mfa_if_enrolled"
before insert or update or delete on public.bracket_nodes
for each statement
execute function private.enforce_mfa_if_enrolled();
