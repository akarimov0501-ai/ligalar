create type public.app_role as enum ('admin', 'referee', 'captain');

create type public.membership_status as enum ('invited', 'active', 'suspended');

create type public.tournament_status as enum ('draft', 'active', 'completed');

create type public.match_status as enum ('scheduled', 'live', 'halftime', 'completed', 'cancelled');

create type public.match_event_type as enum ('goal', 'yellow_card', 'red_card', 'substitution', 'note');

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  full_name text,
  phone text,
  avatar_url text,
  created_at timestamptz not null default now(),
  constraint profiles_full_name_check check (
    full_name is null or (char_length(full_name) <= 200 and char_length(btrim(full_name)) > 0)
  ),
  constraint profiles_phone_check check (
    phone is null or char_length(phone) between 1 and 32
  ),
  constraint profiles_avatar_url_check check (
    avatar_url is null or char_length(avatar_url) <= 2048
  )
);

create table public.organizations (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  slug text not null,
  created_at timestamptz not null default now(),
  constraint organizations_slug_key unique (slug),
  constraint organizations_name_check check (
    char_length(name) <= 120 and char_length(btrim(name)) > 0
  ),
  constraint organizations_slug_check check (
    char_length(slug) between 3 and 63 and slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'
  )
);

create table public.organization_members (
  organization_id uuid not null references public.organizations (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  role public.app_role not null,
  status public.membership_status not null,
  created_at timestamptz not null default now(),
  primary key (organization_id, user_id)
);

create table public.tournaments (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  name text not null,
  season text not null,
  status public.tournament_status not null,
  start_date date,
  end_date date,
  created_by uuid not null,
  created_at timestamptz not null default now(),
  constraint tournaments_organization_id_id_key unique (organization_id, id),
  constraint tournaments_created_by_fkey foreign key (organization_id, created_by)
    references public.organization_members (organization_id, user_id)
    on delete restrict,
  constraint tournaments_name_check check (
    char_length(name) <= 160 and char_length(btrim(name)) > 0
  ),
  constraint tournaments_season_check check (
    char_length(season) <= 80 and char_length(btrim(season)) > 0
  ),
  constraint tournaments_date_range_check check (
    end_date is null or start_date is null or end_date >= start_date
  )
);

create table public.teams (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  tournament_id uuid not null,
  name text not null,
  short_name text not null,
  group_name text not null,
  crest_url text,
  created_at timestamptz not null default now(),
  constraint teams_organization_id_id_key unique (organization_id, id),
  constraint teams_organization_id_tournament_id_id_key unique (organization_id, tournament_id, id),
  constraint teams_tournament_fkey foreign key (organization_id, tournament_id)
    references public.tournaments (organization_id, id)
    on delete cascade,
  constraint teams_name_check check (
    char_length(name) <= 160 and char_length(btrim(name)) > 0
  ),
  constraint teams_short_name_check check (
    char_length(short_name) between 1 and 24 and char_length(btrim(short_name)) > 0
  ),
  constraint teams_group_name_check check (
    char_length(group_name) between 1 and 80 and char_length(btrim(group_name)) > 0
  ),
  constraint teams_crest_url_check check (
    crest_url is null or char_length(crest_url) <= 2048
  )
);

create table public.matches (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  tournament_id uuid not null,
  home_team_id uuid not null,
  away_team_id uuid not null,
  kickoff_at timestamptz not null,
  status public.match_status not null,
  home_score integer not null,
  away_score integer not null,
  venue text,
  referee_id uuid references public.profiles (id) on delete set null,
  minute integer,
  created_at timestamptz not null default now(),
  constraint matches_organization_id_id_key unique (organization_id, id),
  constraint matches_organization_id_tournament_id_id_key unique (organization_id, tournament_id, id),
  constraint matches_tournament_fkey foreign key (organization_id, tournament_id)
    references public.tournaments (organization_id, id)
    on delete cascade,
  constraint matches_home_team_fkey foreign key (organization_id, tournament_id, home_team_id)
    references public.teams (organization_id, tournament_id, id)
    on delete restrict,
  constraint matches_away_team_fkey foreign key (organization_id, tournament_id, away_team_id)
    references public.teams (organization_id, tournament_id, id)
    on delete restrict,
  constraint matches_distinct_teams_check check (home_team_id <> away_team_id),
  constraint matches_home_score_check check (home_score between 0 and 999),
  constraint matches_away_score_check check (away_score between 0 and 999),
  constraint matches_venue_check check (
    venue is null or (char_length(venue) <= 200 and char_length(btrim(venue)) > 0)
  ),
  constraint matches_minute_check check (minute is null or minute between 0 and 150)
);

create table public.match_events (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  tournament_id uuid not null,
  match_id uuid not null,
  team_id uuid not null,
  player_name text not null,
  event_type public.match_event_type not null,
  minute integer,
  note text,
  created_at timestamptz not null default now(),
  constraint match_events_match_fkey foreign key (organization_id, tournament_id, match_id)
    references public.matches (organization_id, tournament_id, id)
    on delete cascade,
  constraint match_events_team_fkey foreign key (organization_id, team_id)
    references public.teams (organization_id, id)
    on delete restrict,
  constraint match_events_player_name_check check (
    char_length(player_name) <= 160 and char_length(btrim(player_name)) > 0
  ),
  constraint match_events_minute_check check (minute is null or minute between 0 and 150),
  constraint match_events_note_check check (note is null or char_length(note) <= 1000)
);

create index organization_members_user_id_status_idx
  on public.organization_members (user_id, status);

create index tournaments_organization_id_idx
  on public.tournaments (organization_id, created_at desc);

create index teams_organization_id_tournament_id_idx
  on public.teams (organization_id, tournament_id);

create index matches_organization_id_tournament_id_kickoff_at_idx
  on public.matches (organization_id, tournament_id, kickoff_at);

create index matches_home_team_id_idx
  on public.matches (home_team_id)
  where home_team_id is not null;

create index matches_away_team_id_idx
  on public.matches (away_team_id)
  where away_team_id is not null;

create index matches_referee_id_idx
  on public.matches (referee_id)
  where referee_id is not null;

create index match_events_organization_id_tournament_id_match_id_idx
  on public.match_events (organization_id, tournament_id, match_id, created_at);

create index match_events_organization_id_event_type_idx
  on public.match_events (organization_id, event_type);

create index match_events_team_id_idx
  on public.match_events (team_id, created_at);

create function public.is_organization_member(target_organization_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.organization_members
    where organization_id = target_organization_id
      and user_id = (select auth.uid())
      and status = 'active'::public.membership_status
  );
$$;

create function public.has_organization_role(
  target_organization_id uuid,
  allowed_roles public.app_role[]
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.organization_members
    where organization_id = target_organization_id
      and user_id = (select auth.uid())
      and status = 'active'::public.membership_status
      and role = any (allowed_roles)
  );
$$;

create function public.can_manage_match(
  target_organization_id uuid,
  target_match_id uuid
)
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

create function public.can_view_profile(target_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select
    target_user_id = (select auth.uid())
    or exists (
      select 1
      from public.organization_members as target_membership
      join public.organization_members as current_membership
        on current_membership.organization_id = target_membership.organization_id
      where target_membership.user_id = target_user_id
        and target_membership.status = 'active'::public.membership_status
        and current_membership.user_id = (select auth.uid())
        and current_membership.status = 'active'::public.membership_status
    );
$$;

create function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, full_name, phone, avatar_url)
  values (
    new.id,
    nullif(left(btrim(new.raw_user_meta_data ->> 'full_name'), 200), ''),
    nullif(left(btrim(coalesce(new.phone, new.raw_user_meta_data ->> 'phone')), 32), ''),
    nullif(left(btrim(new.raw_user_meta_data ->> 'avatar_url'), 2048), '')
  )
  on conflict (id) do nothing;

  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row
  execute function public.handle_new_user();

insert into public.profiles (id, full_name, phone, avatar_url)
select
  users.id,
  nullif(left(btrim(users.raw_user_meta_data ->> 'full_name'), 200), ''),
  nullif(left(btrim(coalesce(users.phone, users.raw_user_meta_data ->> 'phone')), 32), ''),
  nullif(left(btrim(users.raw_user_meta_data ->> 'avatar_url'), 2048), '')
from auth.users as users
on conflict (id) do nothing;

create function public.validate_match_event_team()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (
    select 1
    from public.matches
    where id = new.match_id
      and organization_id = new.organization_id
      and tournament_id = new.tournament_id
      and (home_team_id = new.team_id or away_team_id = new.team_id)
  ) then
    raise exception using
      errcode = '23514',
      constraint = 'match_events_participating_team_fkey',
      message = 'match_events_team_must_participate_in_match';
  end if;

  return new;
end;
$$;

create trigger match_events_validate_team
  before insert or update on public.match_events
  for each row
  execute function public.validate_match_event_team();

create function public.validate_match_referee()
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
  ) then
    raise exception using
      errcode = '23514',
      constraint = 'matches_referee_membership_fkey',
      message = 'match_referee_must_be_active_organization_member';
  end if;

  return new;
end;
$$;

create trigger matches_validate_referee
  before insert or update on public.matches
  for each row
  execute function public.validate_match_referee();

create function public.protect_match_referee_assignment()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.referee_id is distinct from old.referee_id
    and (select auth.role()) <> 'service_role'
    and not public.has_organization_role(new.organization_id, array['admin']::public.app_role[]) then
    raise exception using
      errcode = '42501',
      message = 'only_admin_can_assign_match_referee';
  end if;

  return new;
end;
$$;

create trigger matches_protect_referee_assignment
  before update of referee_id on public.matches
  for each row
  execute function public.protect_match_referee_assignment();

create function public.create_organization(
  organization_name text,
  organization_slug text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  created_organization_id uuid;
begin
  if (select auth.uid()) is null then
    raise exception using
      errcode = '42501',
      message = 'authentication_required';
  end if;

  organization_name := btrim(organization_name);
  organization_slug := lower(btrim(organization_slug));

  if organization_name is null
    or char_length(organization_name) = 0
    or char_length(organization_name) > 120 then
    raise exception using
      errcode = '22023',
      message = 'invalid_organization_name';
  end if;

  if organization_slug is null
    or char_length(organization_slug) < 3
    or char_length(organization_slug) > 63
    or organization_slug !~ '^[a-z0-9]+(-[a-z0-9]+)*$' then
    raise exception using
      errcode = '22023',
      message = 'invalid_organization_slug';
  end if;

  insert into public.organizations (name, slug)
  values (organization_name, organization_slug)
  returning id into created_organization_id;

  insert into public.organization_members (organization_id, user_id, role, status)
  values (
    created_organization_id,
    (select auth.uid()),
    'admin'::public.app_role,
    'active'::public.membership_status
  );

  return created_organization_id;
end;
$$;

alter table public.profiles enable row level security;
alter table public.organizations enable row level security;
alter table public.organization_members enable row level security;
alter table public.tournaments enable row level security;
alter table public.teams enable row level security;
alter table public.matches enable row level security;
alter table public.match_events enable row level security;

create policy profiles_select_authenticated
  on public.profiles
  for select
  to authenticated
  using (public.can_view_profile(id));

create policy profiles_update_self
  on public.profiles
  for update
  to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));

create policy organizations_select_associated
  on public.organizations
  for select
  to authenticated
  using (
    exists (
      select 1
      from public.organization_members as membership
      where membership.organization_id = organizations.id
        and membership.user_id = (select auth.uid())
        and membership.status = 'active'::public.membership_status
    )
  );

create policy organizations_update_admin
  on public.organizations
  for update
  to authenticated
  using (public.has_organization_role(id, array['admin']::public.app_role[]))
  with check (public.has_organization_role(id, array['admin']::public.app_role[]));

create policy organization_members_select
  on public.organization_members
  for select
  to authenticated
  using (
    user_id = (select auth.uid())
    or public.is_organization_member(organization_id)
  );

create policy organization_members_insert_admin
  on public.organization_members
  for insert
  to authenticated
  with check (
    user_id <> (select auth.uid())
    and public.has_organization_role(organization_id, array['admin']::public.app_role[])
  );

create policy organization_members_update_admin
  on public.organization_members
  for update
  to authenticated
  using (
    user_id <> (select auth.uid())
    and public.has_organization_role(organization_id, array['admin']::public.app_role[])
  )
  with check (
    user_id <> (select auth.uid())
    and public.has_organization_role(organization_id, array['admin']::public.app_role[])
  );

create policy organization_members_delete_admin
  on public.organization_members
  for delete
  to authenticated
  using (
    user_id <> (select auth.uid())
    and public.has_organization_role(organization_id, array['admin']::public.app_role[])
  );

create policy tournaments_select_members
  on public.tournaments
  for select
  to authenticated
  using (public.is_organization_member(organization_id));

create policy tournaments_insert_admin
  on public.tournaments
  for insert
  to authenticated
  with check (public.has_organization_role(organization_id, array['admin']::public.app_role[]));

create policy tournaments_update_admin
  on public.tournaments
  for update
  to authenticated
  using (public.has_organization_role(organization_id, array['admin']::public.app_role[]))
  with check (public.has_organization_role(organization_id, array['admin']::public.app_role[]));

create policy tournaments_delete_admin
  on public.tournaments
  for delete
  to authenticated
  using (public.has_organization_role(organization_id, array['admin']::public.app_role[]));

create policy teams_select_members
  on public.teams
  for select
  to authenticated
  using (public.is_organization_member(organization_id));

create policy teams_insert_admin
  on public.teams
  for insert
  to authenticated
  with check (public.has_organization_role(organization_id, array['admin']::public.app_role[]));

create policy teams_update_admin
  on public.teams
  for update
  to authenticated
  using (public.has_organization_role(organization_id, array['admin']::public.app_role[]))
  with check (public.has_organization_role(organization_id, array['admin']::public.app_role[]));

create policy teams_delete_admin
  on public.teams
  for delete
  to authenticated
  using (public.has_organization_role(organization_id, array['admin']::public.app_role[]));

create policy matches_select_members
  on public.matches
  for select
  to authenticated
  using (public.is_organization_member(organization_id));

create policy matches_insert_admin_or_referee
  on public.matches
  for insert
  to authenticated
  with check (
    public.has_organization_role(organization_id, array['admin']::public.app_role[])
    or (
      public.has_organization_role(organization_id, array['referee']::public.app_role[])
      and referee_id = (select auth.uid())
    )
  );

create policy matches_update_admin_or_referee
  on public.matches
  for update
  to authenticated
  using (public.can_manage_match(organization_id, id))
  with check (public.can_manage_match(organization_id, id));

create policy matches_delete_admin
  on public.matches
  for delete
  to authenticated
  using (public.has_organization_role(organization_id, array['admin']::public.app_role[]));

create policy match_events_select_members
  on public.match_events
  for select
  to authenticated
  using (public.is_organization_member(organization_id));

create policy match_events_insert_admin_or_referee
  on public.match_events
  for insert
  to authenticated
  with check (public.can_manage_match(organization_id, match_id));

create policy match_events_update_admin_or_referee
  on public.match_events
  for update
  to authenticated
  using (public.can_manage_match(organization_id, match_id))
  with check (public.can_manage_match(organization_id, match_id));

create policy match_events_delete_admin_or_referee
  on public.match_events
  for delete
  to authenticated
  using (public.can_manage_match(organization_id, match_id));

revoke create on schema public from public, anon, authenticated;
grant usage on schema public to anon, authenticated, service_role;

revoke all privileges on type public.app_role from public, anon;
revoke all privileges on type public.membership_status from public, anon;
revoke all privileges on type public.tournament_status from public, anon;
revoke all privileges on type public.match_status from public, anon;
revoke all privileges on type public.match_event_type from public, anon;
grant usage on type public.app_role to authenticated, service_role;
grant usage on type public.membership_status to authenticated, service_role;
grant usage on type public.tournament_status to authenticated, service_role;
grant usage on type public.match_status to authenticated, service_role;
grant usage on type public.match_event_type to authenticated, service_role;

revoke all privileges on table public.profiles from public, anon, authenticated;
revoke all privileges on table public.organizations from public, anon, authenticated;
revoke all privileges on table public.organization_members from public, anon, authenticated;
revoke all privileges on table public.tournaments from public, anon, authenticated;
revoke all privileges on table public.teams from public, anon, authenticated;
revoke all privileges on table public.matches from public, anon, authenticated;
revoke all privileges on table public.match_events from public, anon, authenticated;

grant all privileges on table public.profiles to service_role;
grant all privileges on table public.organizations to service_role;
grant all privileges on table public.organization_members to service_role;
grant all privileges on table public.tournaments to service_role;
grant all privileges on table public.teams to service_role;
grant all privileges on table public.matches to service_role;
grant all privileges on table public.match_events to service_role;

grant select on table public.profiles to authenticated;
grant update (full_name, phone, avatar_url) on table public.profiles to authenticated;

grant select on table public.organizations to authenticated;
grant update (name, slug) on table public.organizations to authenticated;

grant select, delete on table public.organization_members to authenticated;
grant insert (organization_id, user_id, role, status) on table public.organization_members to authenticated;
grant update (role, status) on table public.organization_members to authenticated;

grant select, delete on table public.tournaments to authenticated;
grant insert (organization_id, name, season, status, start_date, end_date, created_by) on table public.tournaments to authenticated;
grant update (name, season, status, start_date, end_date) on table public.tournaments to authenticated;

grant select, delete on table public.teams to authenticated;
grant insert (organization_id, tournament_id, name, short_name, group_name, crest_url) on table public.teams to authenticated;
grant update (name, short_name, group_name, crest_url) on table public.teams to authenticated;

grant select, delete on table public.matches to authenticated;
grant insert (
  organization_id,
  tournament_id,
  home_team_id,
  away_team_id,
  kickoff_at,
  status,
  home_score,
  away_score,
  venue,
  referee_id,
  minute
) on table public.matches to authenticated;
grant update (kickoff_at, status, home_score, away_score, venue, referee_id, minute)
  on table public.matches to authenticated;

grant select, delete on table public.match_events to authenticated;
grant insert (organization_id, tournament_id, match_id, team_id, player_name, event_type, minute, note)
  on table public.match_events to authenticated;
grant update (player_name, event_type, minute, note)
  on table public.match_events to authenticated;

revoke all privileges on function public.is_organization_member(uuid) from public, anon;
revoke all privileges on function public.has_organization_role(uuid, public.app_role[]) from public, anon;
revoke all privileges on function public.can_manage_match(uuid, uuid) from public, anon;
revoke all privileges on function public.can_view_profile(uuid) from public, anon;
revoke all privileges on function public.handle_new_user() from public, anon, authenticated, service_role;
revoke all privileges on function public.validate_match_event_team() from public, anon, authenticated, service_role;
revoke all privileges on function public.validate_match_referee() from public, anon, authenticated, service_role;
revoke all privileges on function public.protect_match_referee_assignment() from public, anon, authenticated, service_role;
revoke all privileges on function public.create_organization(text, text) from public, anon;

grant execute on function public.is_organization_member(uuid) to authenticated, service_role;
grant execute on function public.has_organization_role(uuid, public.app_role[]) to authenticated, service_role;
grant execute on function public.can_manage_match(uuid, uuid) to authenticated, service_role;
grant execute on function public.can_view_profile(uuid) to authenticated, service_role;
grant execute on function public.create_organization(text, text) to authenticated, service_role;

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'matches') then
      alter publication supabase_realtime add table public.matches;
    end if;
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'match_events') then
      alter publication supabase_realtime add table public.match_events;
    end if;
  end if;
end;
$$;
