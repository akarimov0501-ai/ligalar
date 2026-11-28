-- Team rosters (players) and the captain portal, ported from the legacy
-- "Ligalar" app: admins hand out a per-team invite code, a signed-in captain
-- claims it and manages only that team's squad.

create schema if not exists private;

alter table public.tournaments
  add column if not exists roster_limit integer not null default 15;

alter table public.tournaments
  drop constraint if exists tournaments_roster_limit_check;
alter table public.tournaments
  add constraint tournaments_roster_limit_check check (roster_limit between 5 and 30);

grant update (roster_limit) on table public.tournaments to authenticated;

create type public.player_position as enum ('goalkeeper', 'defender', 'midfielder', 'forward');

create table public.players (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  tournament_id uuid not null,
  team_id uuid not null,
  full_name text not null,
  shirt_number integer,
  position public.player_position,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint players_team_fkey foreign key (organization_id, tournament_id, team_id)
    references public.teams (organization_id, tournament_id, id)
    on delete cascade,
  constraint players_full_name_check check (
    char_length(full_name) <= 160 and char_length(btrim(full_name)) > 0
  ),
  constraint players_shirt_number_check check (shirt_number is null or shirt_number between 1 and 99)
);

create unique index players_team_shirt_number_key
  on public.players (team_id, shirt_number)
  where shirt_number is not null;
create index players_team_idx on public.players (organization_id, tournament_id, team_id);

create trigger players_set_updated_at
  before update on public.players
  for each row execute function public.set_updated_at();

create table public.team_captain_invites (
  team_id uuid primary key references public.teams (id) on delete cascade,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  code text not null default replace(gen_random_uuid()::text, '-', ''),
  captain_user_id uuid references public.profiles (id) on delete set null,
  claimed_at timestamptz,
  created_at timestamptz not null default now(),
  constraint team_captain_invites_code_key unique (code)
);

create index team_captain_invites_captain_idx on public.team_captain_invites (captain_user_id);
create index team_captain_invites_org_idx on public.team_captain_invites (organization_id);

-- Every team gets an invite row automatically (and existing teams are backfilled).
create or replace function private.create_team_captain_invite()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.team_captain_invites (team_id, organization_id)
  values (new.id, new.organization_id)
  on conflict (team_id) do nothing;
  return new;
end;
$$;

revoke all on function private.create_team_captain_invite() from public, anon, authenticated;

create trigger teams_create_captain_invite
  after insert on public.teams
  for each row execute function private.create_team_captain_invite();

insert into public.team_captain_invites (team_id, organization_id)
select id, organization_id from public.teams
on conflict (team_id) do nothing;

-- Is the current user the claimed captain of this team?
create or replace function private.is_team_captain(target_team_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.team_captain_invites as invite
    where invite.team_id = target_team_id
      and invite.captain_user_id = (select auth.uid())
  );
$$;

revoke all on function private.is_team_captain(uuid) from public, anon, authenticated;
grant usage on schema private to authenticated;
grant execute on function private.is_team_captain(uuid) to authenticated;

-- Roster size is capped by the tournament setting; registration is draft-only
-- for admins, while captains may edit until the tournament is completed.
create or replace function public.guard_team_roster_limit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  max_players integer;
  current_count integer;
  competition_status public.tournament_status;
begin
  select roster_limit, status
    into max_players, competition_status
  from public.tournaments
  where id = new.tournament_id and organization_id = new.organization_id;

  if competition_status = 'completed'::public.tournament_status then
    raise exception using
      errcode = '23514',
      constraint = 'players_tournament_open_check',
      message = 'roster_locked_tournament_completed';
  end if;

  if tg_op = 'UPDATE' and old.team_id = new.team_id then
    return new;
  end if;

  select count(*) into current_count from public.players where team_id = new.team_id;

  if current_count >= max_players then
    raise exception using
      errcode = '23514',
      constraint = 'players_roster_limit_check',
      message = 'roster_limit_reached';
  end if;

  return new;
end;
$$;

revoke all privileges on function public.guard_team_roster_limit() from public, anon, authenticated, service_role;

create trigger players_roster_limit_guard
  before insert or update on public.players
  for each row execute function public.guard_team_roster_limit();

-- Lowering the limit below an existing squad size is refused.
create or replace function public.guard_tournament_roster_limit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  largest_roster integer;
begin
  if new.roster_limit is distinct from old.roster_limit then
    select coalesce(max(roster_size), 0)
      into largest_roster
    from (
      select count(*) as roster_size
      from public.players
      where tournament_id = new.id
      group by team_id
    ) as sizes;

    if new.roster_limit < largest_roster then
      raise exception using
        errcode = '23514',
        constraint = 'tournaments_roster_limit_below_squad_check',
        message = 'roster_limit_below_existing_squad';
    end if;
  end if;
  return new;
end;
$$;

revoke all privileges on function public.guard_tournament_roster_limit() from public, anon, authenticated, service_role;

create trigger tournaments_roster_limit_guard
  before update of roster_limit on public.tournaments
  for each row execute function public.guard_tournament_roster_limit();

alter table public.players enable row level security;
alter table public.team_captain_invites enable row level security;

create policy players_select_members_or_captain
  on public.players
  for select
  to authenticated
  using (public.is_organization_member(organization_id) or private.is_team_captain(team_id));

create policy players_insert_admin_or_captain
  on public.players
  for insert
  to authenticated
  with check (
    public.has_organization_role(organization_id, array['admin']::public.app_role[])
    or private.is_team_captain(team_id)
  );

create policy players_update_admin_or_captain
  on public.players
  for update
  to authenticated
  using (
    public.has_organization_role(organization_id, array['admin']::public.app_role[])
    or private.is_team_captain(team_id)
  )
  with check (
    public.has_organization_role(organization_id, array['admin']::public.app_role[])
    or private.is_team_captain(team_id)
  );

create policy players_delete_admin_or_captain
  on public.players
  for delete
  to authenticated
  using (
    public.has_organization_role(organization_id, array['admin']::public.app_role[])
    or private.is_team_captain(team_id)
  );

create policy players_require_verified_mfa_when_enrolled
  on public.players
  as restrictive
  for all
  to authenticated
  using ((select private.mfa_access_allowed()))
  with check ((select private.mfa_access_allowed()));

-- Invite codes are visible to organization admins only.
create policy team_captain_invites_select_admin
  on public.team_captain_invites
  for select
  to authenticated
  using (public.has_organization_role(organization_id, array['admin']::public.app_role[]));

create policy team_captain_invites_require_verified_mfa_when_enrolled
  on public.team_captain_invites
  as restrictive
  for all
  to authenticated
  using ((select private.mfa_access_allowed()))
  with check ((select private.mfa_access_allowed()));

revoke all on table public.players from anon, authenticated;
grant select on table public.players to authenticated;
grant insert (organization_id, tournament_id, team_id, full_name, shirt_number, position)
  on table public.players to authenticated;
grant update (full_name, shirt_number, position) on table public.players to authenticated;
grant delete on table public.players to authenticated;

revoke all on table public.team_captain_invites from anon, authenticated;
grant select on table public.team_captain_invites to authenticated;

-- Admin: rotate a team's invite code and detach the current captain.
create or replace function private.reset_captain_invite(target_team_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  target_org uuid;
  new_code text := replace(gen_random_uuid()::text, '-', '');
begin
  select organization_id into target_org from public.teams where id = target_team_id;

  if target_org is null
    or not public.has_organization_role(target_org, array['admin']::public.app_role[]) then
    raise exception using errcode = '42501', message = 'captain_invite_reset_not_allowed';
  end if;

  update public.team_captain_invites
     set code = new_code, captain_user_id = null, claimed_at = null
   where team_id = target_team_id;

  return new_code;
end;
$$;

-- Captain: claim an invite with its code. Organization members cannot become
-- captains so the two roles never overlap.
create or replace function private.claim_captain_invite(invite_code text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller uuid := (select auth.uid());
  invite public.team_captain_invites%rowtype;
begin
  if caller is null then
    raise exception using errcode = '42501', message = 'captain_invite_requires_sign_in';
  end if;

  select * into invite
  from public.team_captain_invites
  where code = btrim(coalesce(invite_code, ''))
  for update;

  if not found then
    raise exception using errcode = 'P0002', message = 'captain_invite_not_found';
  end if;

  if exists (
    select 1 from public.organization_members
    where user_id = caller and status = 'active'::public.membership_status
  ) then
    raise exception using errcode = '42501', message = 'organization_member_cannot_be_captain';
  end if;

  if invite.captain_user_id is not null and invite.captain_user_id <> caller then
    raise exception using errcode = '23505', message = 'captain_invite_already_claimed';
  end if;

  update public.team_captain_invites
     set captain_user_id = caller, claimed_at = coalesce(claimed_at, now())
   where team_id = invite.team_id;

  return invite.team_id;
end;
$$;

-- Captain: the team (and tournament) they manage.
create or replace function private.get_captain_teams()
returns table (
  team_id uuid,
  organization_id uuid,
  team_name text,
  short_name text,
  tournament_id uuid,
  tournament_name text,
  roster_limit integer,
  tournament_status public.tournament_status
)
language sql
stable
security definer
set search_path = ''
as $$
  select team.id, team.organization_id, team.name, team.short_name, tournament.id, tournament.name,
         tournament.roster_limit, tournament.status
  from public.team_captain_invites as invite
  join public.teams as team on team.id = invite.team_id
  join public.tournaments as tournament
    on tournament.id = team.tournament_id and tournament.organization_id = team.organization_id
  where invite.captain_user_id = (select auth.uid());
$$;

-- Public wrappers (SECURITY INVOKER) so only `private` holds privileged logic.
create or replace function public.reset_captain_invite(target_team_id uuid)
returns text
language sql
security invoker
set search_path = ''
as $$ select private.reset_captain_invite(target_team_id); $$;

create or replace function public.claim_captain_invite(invite_code text)
returns uuid
language sql
security invoker
set search_path = ''
as $$ select private.claim_captain_invite(invite_code); $$;

create or replace function public.get_captain_teams()
returns table (
  team_id uuid,
  organization_id uuid,
  team_name text,
  short_name text,
  tournament_id uuid,
  tournament_name text,
  roster_limit integer,
  tournament_status public.tournament_status
)
language sql
stable
security invoker
set search_path = ''
as $$ select * from private.get_captain_teams(); $$;

revoke all on function private.reset_captain_invite(uuid) from public, anon, authenticated;
revoke all on function private.claim_captain_invite(text) from public, anon, authenticated;
revoke all on function private.get_captain_teams() from public, anon, authenticated;
grant execute on function private.reset_captain_invite(uuid) to authenticated;
grant execute on function private.claim_captain_invite(text) to authenticated;
grant execute on function private.get_captain_teams() to authenticated;

revoke all on function public.reset_captain_invite(uuid) from public, anon, authenticated;
revoke all on function public.claim_captain_invite(text) from public, anon, authenticated;
revoke all on function public.get_captain_teams() from public, anon, authenticated;
grant execute on function public.reset_captain_invite(uuid) to authenticated;
grant execute on function public.claim_captain_invite(text) to authenticated;
grant execute on function public.get_captain_teams() to authenticated;
