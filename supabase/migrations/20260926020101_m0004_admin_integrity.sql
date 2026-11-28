alter table public.profiles
  add column email text;

alter table public.profiles
  add constraint profiles_email_check check (
    email is null
    or (
      char_length(email) between 3 and 320
      and email = lower(btrim(email))
      and email !~ '[[:space:]]'
      and position('@' in email) > 1
    )
  );

do $$
begin
  if exists (
    select 1
    from public.profiles
    where email is not null
    group by email
    having count(*) > 1
  ) then
    raise exception using
      errcode = '23505',
      constraint = 'profiles_email_key',
      message = 'duplicate_profile_emails_must_be_resolved';
  end if;
end;
$$;

create unique index if not exists profiles_email_key
  on public.profiles (email)
  where email is not null;

update public.profiles as member_profile
set email = lower(nullif(left(btrim(users.email), 320), ''))
from auth.users as users
where users.id = member_profile.id
  and member_profile.email is null
  and users.email is not null
  and lower(nullif(left(btrim(users.email), 320), '')) !~ '[[:space:]]'
  and position('@' in lower(nullif(left(btrim(users.email), 320), ''))) > 1;

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, full_name, phone, avatar_url, email)
  values (
    new.id,
    nullif(left(btrim(new.raw_user_meta_data ->> 'full_name'), 200), ''),
    nullif(left(btrim(coalesce(new.phone, new.raw_user_meta_data ->> 'phone')), 32), ''),
    nullif(left(btrim(new.raw_user_meta_data ->> 'avatar_url'), 2048), ''),
    lower(nullif(left(btrim(coalesce(new.email, new.raw_user_meta_data ->> 'email')), 320), ''))
  )
  on conflict (id) do nothing;

  return new;
end;
$$;

create or replace function public.handle_updated_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.profiles
  set email = lower(nullif(left(btrim(new.email), 320), ''))
  where id = new.id
    and new.email is distinct from old.email;
  return new;
end;
$$;

create trigger profiles_sync_updated_user
  after update of email on auth.users
  for each row
  execute function public.handle_updated_user();

do $$
begin
  if exists (
    select 1
    from public.matches
    group by
      organization_id,
      tournament_id,
      round_number,
      least(home_team_id, away_team_id),
      greatest(home_team_id, away_team_id)
    having count(*) > 1
  ) then
    raise exception using
      errcode = '23505',
      constraint = 'matches_organization_tournament_round_teams_key',
      message = 'duplicate_fixtures_must_be_resolved_before_creating_unique_index';
  end if;
end;
$$;

create unique index if not exists matches_organization_tournament_round_teams_key
  on public.matches (
    organization_id,
    tournament_id,
    round_number,
    least(home_team_id, away_team_id),
    greatest(home_team_id, away_team_id)
  );

do $$
begin
  if exists (
    select 1
    from public.tournaments
    where status = 'active'
    group by organization_id
    having count(*) > 1
  ) then
    raise exception using
      errcode = '23505',
      constraint = 'tournaments_one_active_per_organization_key',
      message = 'multiple_active_tournaments_must_be_resolved';
  end if;
end;
$$;

create unique index if not exists tournaments_one_active_per_organization_key
  on public.tournaments (organization_id)
  where status = 'active';

drop policy if exists matches_insert_admin_or_referee on public.matches;
drop policy if exists matches_update_admin_or_referee on public.matches;

create policy matches_insert_admin
  on public.matches
  for insert
  to authenticated
  with check (public.has_organization_role(organization_id, array['admin']::public.app_role[]));

create policy matches_update_admin
  on public.matches
  for update
  to authenticated
  using (public.has_organization_role(organization_id, array['admin']::public.app_role[]))
  with check (public.has_organization_role(organization_id, array['admin']::public.app_role[]));

create or replace function public.can_manage_match(target_organization_id uuid, target_match_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.has_organization_role(
    target_organization_id,
    array['admin']::public.app_role[]
  );
$$;

revoke truncate, references, trigger on table public.matches from public, anon, authenticated;

revoke insert, update, delete, truncate, references, trigger
  on table public.matches
  from public, anon;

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
  minute,
  round_number
) on table public.matches to authenticated;

grant update (kickoff_at, status, home_score, away_score, venue, referee_id, minute, round_number, updated_at)
  on table public.matches to authenticated;

create or replace function public.has_other_active_admin(target_organization_id uuid, target_user_id uuid)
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
      and user_id is distinct from target_user_id
      and role = 'admin'::public.app_role
      and status = 'active'::public.membership_status
  );
$$;

create or replace function public.guard_last_active_admin()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    if not exists (
      select 1
      from public.organizations
      where id = old.organization_id
    ) or not exists (
      select 1
      from public.profiles
      where id = old.user_id
    ) then
      return old;
    end if;

    if old.role = 'admin'::public.app_role
      and old.status = 'active'::public.membership_status
      and not public.has_other_active_admin(old.organization_id, old.user_id) then
      raise exception using
        errcode = '23514',
        constraint = 'organization_members_last_active_admin_check',
        message = 'organization_must_keep_active_admin';
    end if;

    return old;
  end if;

  if old.role = 'admin'::public.app_role
    and old.status = 'active'::public.membership_status
    and (
      new.role is distinct from 'admin'::public.app_role
      or new.status is distinct from 'active'::public.membership_status
    )
    and not public.has_other_active_admin(old.organization_id, old.user_id) then
    raise exception using
      errcode = '23514',
      constraint = 'organization_members_last_active_admin_check',
      message = 'organization_must_keep_active_admin';
  end if;

  return new;
end;
$$;

create trigger organization_members_guard_last_active_admin
  before update or delete on public.organization_members
  for each row
  execute function public.guard_last_active_admin();

create or replace function public.find_organization_member_by_email(
  target_organization_id uuid,
  target_email text
)
returns table (
  user_id uuid,
  full_name text,
  role public.app_role,
  status public.membership_status
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  normalized_email text;
  resolved_user_id uuid;
begin
  if (select auth.uid()) is null then
    raise exception using
      errcode = '42501',
      message = 'authentication_required';
  end if;

  if not public.has_organization_role(target_organization_id, array['admin']::public.app_role[]) then
    raise exception using
      errcode = '42501',
      message = 'organization_admin_required';
  end if;

  normalized_email := lower(btrim(target_email));

  if normalized_email is null
    or char_length(normalized_email) < 3
    or char_length(normalized_email) > 320
    or normalized_email !~ '^[^@[:space:]]+@[^@[:space:]]+$' then
    raise exception using
      errcode = '22023',
      message = 'invalid_member_email';
  end if;

  select member_profile.id
    into resolved_user_id
  from public.profiles as member_profile
  where member_profile.email = normalized_email;

  if resolved_user_id is null then
    return;
  end if;

  return query
  select
    membership.user_id,
    member_profile.full_name,
    membership.role,
    membership.status
  from public.organization_members as membership
  join public.profiles as member_profile
    on member_profile.id = membership.user_id
  where membership.organization_id = target_organization_id
    and membership.user_id = resolved_user_id;
end;
$$;

create or replace function public.add_organization_member(
  target_organization_id uuid,
  member_email text,
  member_role public.app_role default 'captain'::public.app_role,
  member_status public.membership_status default 'invited'::public.membership_status
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  normalized_email text;
  resolved_user_id uuid;
begin
  if (select auth.uid()) is null then
    raise exception using
      errcode = '42501',
      message = 'authentication_required';
  end if;

  if not public.has_organization_role(target_organization_id, array['admin']::public.app_role[]) then
    raise exception using
      errcode = '42501',
      message = 'organization_admin_required';
  end if;

  normalized_email := lower(btrim(member_email));

  if normalized_email is null
    or char_length(normalized_email) < 3
    or char_length(normalized_email) > 320
    or normalized_email !~ '^[^@[:space:]]+@[^@[:space:]]+$' then
    raise exception using
      errcode = '22023',
      message = 'invalid_member_email';
  end if;

  if member_role is null or member_status is null then
    raise exception using
      errcode = '22023',
      message = 'invalid_member_role_or_status';
  end if;

  select member_profile.id
    into resolved_user_id
  from public.profiles as member_profile
  where member_profile.email = normalized_email;

  if resolved_user_id is null then
    raise exception using
      errcode = '22023',
      message = 'member_profile_not_found';
  end if;

  if resolved_user_id = (select auth.uid()) then
    raise exception using
      errcode = '42501',
      message = 'cannot_manage_own_membership';
  end if;

  if exists (
    select 1
    from public.organization_members
    where organization_id = target_organization_id
      and user_id = resolved_user_id
  ) then
    raise exception using
      errcode = '23505',
      constraint = 'organization_members_pkey',
      message = 'member_already_exists';
  end if;

  insert into public.organization_members (organization_id, user_id, role, status)
  values (
    target_organization_id,
    resolved_user_id,
    member_role,
    member_status
  );

  return resolved_user_id;
end;
$$;

create or replace function public.update_organization_member(
  target_organization_id uuid,
  member_email text,
  member_role public.app_role,
  member_status public.membership_status
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  normalized_email text;
  resolved_user_id uuid;
  current_role public.app_role;
  current_status public.membership_status;
begin
  if (select auth.uid()) is null then
    raise exception using
      errcode = '42501',
      message = 'authentication_required';
  end if;

  if not public.has_organization_role(target_organization_id, array['admin']::public.app_role[]) then
    raise exception using
      errcode = '42501',
      message = 'organization_admin_required';
  end if;

  normalized_email := lower(btrim(member_email));

  if normalized_email is null
    or char_length(normalized_email) < 3
    or char_length(normalized_email) > 320
    or normalized_email !~ '^[^@[:space:]]+@[^@[:space:]]+$' then
    raise exception using
      errcode = '22023',
      message = 'invalid_member_email';
  end if;

  if member_role is null or member_status is null then
    raise exception using
      errcode = '22023',
      message = 'invalid_member_role_or_status';
  end if;

  select member_profile.id
    into resolved_user_id
  from public.profiles as member_profile
  where member_profile.email = normalized_email;

  if resolved_user_id is null then
    raise exception using
      errcode = '22023',
      message = 'member_profile_not_found';
  end if;

  if resolved_user_id = (select auth.uid()) then
    raise exception using
      errcode = '42501',
      message = 'cannot_manage_own_membership';
  end if;

  select membership.role, membership.status
    into current_role, current_status
  from public.organization_members as membership
  where membership.organization_id = target_organization_id
    and membership.user_id = resolved_user_id
  for update;

  if not found then
    raise exception using
      errcode = '22023',
      message = 'member_not_found';
  end if;

  if current_role = 'admin'::public.app_role
    and current_status = 'active'::public.membership_status
    and (
      member_role is distinct from 'admin'::public.app_role
      or member_status is distinct from 'active'::public.membership_status
    )
    and not public.has_other_active_admin(target_organization_id, resolved_user_id) then
    raise exception using
      errcode = '23514',
      constraint = 'organization_members_last_active_admin_check',
      message = 'organization_must_keep_active_admin';
  end if;

  update public.organization_members
  set role = member_role,
      status = member_status
  where organization_id = target_organization_id
    and user_id = resolved_user_id;

  return resolved_user_id;
end;
$$;

create or replace function public.remove_organization_member(
  target_organization_id uuid,
  member_email text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  normalized_email text;
  resolved_user_id uuid;
  current_role public.app_role;
  current_status public.membership_status;
begin
  if (select auth.uid()) is null then
    raise exception using
      errcode = '42501',
      message = 'authentication_required';
  end if;

  if not public.has_organization_role(target_organization_id, array['admin']::public.app_role[]) then
    raise exception using
      errcode = '42501',
      message = 'organization_admin_required';
  end if;

  normalized_email := lower(btrim(member_email));

  if normalized_email is null
    or char_length(normalized_email) < 3
    or char_length(normalized_email) > 320
    or normalized_email !~ '^[^@[:space:]]+@[^@[:space:]]+$' then
    raise exception using
      errcode = '22023',
      message = 'invalid_member_email';
  end if;

  select member_profile.id
    into resolved_user_id
  from public.profiles as member_profile
  where member_profile.email = normalized_email;

  if resolved_user_id is null then
    raise exception using
      errcode = '22023',
      message = 'member_profile_not_found';
  end if;

  if resolved_user_id = (select auth.uid()) then
    raise exception using
      errcode = '42501',
      message = 'cannot_manage_own_membership';
  end if;

  select membership.role, membership.status
    into current_role, current_status
  from public.organization_members as membership
  where membership.organization_id = target_organization_id
    and membership.user_id = resolved_user_id
  for update;

  if not found then
    raise exception using
      errcode = '22023',
      message = 'member_not_found';
  end if;

  if current_role = 'admin'::public.app_role
    and current_status = 'active'::public.membership_status
    and not public.has_other_active_admin(target_organization_id, resolved_user_id) then
    raise exception using
      errcode = '23514',
      constraint = 'organization_members_last_active_admin_check',
      message = 'organization_must_keep_active_admin';
  end if;

  delete from public.organization_members
  where organization_id = target_organization_id
    and user_id = resolved_user_id;

  return resolved_user_id;
end;
$$;

revoke all privileges on function public.handle_new_user() from public, anon, authenticated, service_role;
revoke all privileges on function public.handle_updated_user() from public, anon, authenticated, service_role;
revoke all privileges on function public.can_manage_match(uuid, uuid) from public, anon;
revoke all privileges on function public.has_other_active_admin(uuid, uuid) from public, anon, authenticated, service_role;
revoke all privileges on function public.guard_last_active_admin() from public, anon, authenticated, service_role;
revoke all privileges on function public.find_organization_member_by_email(uuid, text) from public, anon;
revoke all privileges on function public.add_organization_member(uuid, text, public.app_role, public.membership_status) from public, anon;
revoke all privileges on function public.update_organization_member(uuid, text, public.app_role, public.membership_status) from public, anon;
revoke all privileges on function public.remove_organization_member(uuid, text) from public, anon;

grant execute on function public.can_manage_match(uuid, uuid) to authenticated, service_role;
grant execute on function public.find_organization_member_by_email(uuid, text) to authenticated, service_role;
grant execute on function public.add_organization_member(uuid, text, public.app_role, public.membership_status) to authenticated, service_role;
grant execute on function public.update_organization_member(uuid, text, public.app_role, public.membership_status) to authenticated, service_role;
grant execute on function public.remove_organization_member(uuid, text) to authenticated, service_role;

grant usage on type public.app_role to authenticated, service_role;
grant usage on type public.membership_status to authenticated, service_role;

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename in ('matches', 'match_events', 'teams', 'tournaments') group by pubname having count(*) = 4) then
      raise exception 'supabase_realtime publication is missing required application tables';
    end if;
  end if;
end;
$$;
