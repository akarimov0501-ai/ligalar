-- Two shared codes per tournament.
--
-- * Captain code: everyone who enters it gets their own captain seat and
--   creates (and then manages) their team while the tournament is a draft.
-- * Viewer code: a read-only membership ('viewer'). Viewers share the plan's
--   extra-seat limit (staff_invite_limit) with the older staff seats.
--
-- So there are three roles: the organizer, captains and viewers. Organizers can
-- still enter teams themselves; those teams keep their per-team captain code.

-- 1. Codes -----------------------------------------------------------------------

create table public.tournament_codes (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  tournament_id uuid not null,
  kind text not null,
  code text not null,
  created_at timestamptz not null default now(),
  constraint tournament_codes_kind_check check (kind in ('captain', 'viewer')),
  constraint tournament_codes_code_check check (code ~ '^[A-HJKMNP-Z2-9]{10}$'),
  constraint tournament_codes_code_key unique (code),
  constraint tournament_codes_tournament_kind_key unique (tournament_id, kind),
  constraint tournament_codes_tournament_fkey foreign key (organization_id, tournament_id)
    references public.tournaments (organization_id, id) on delete cascade
);

create index tournament_codes_organization_idx on public.tournament_codes (organization_id, tournament_id);

alter table public.tournament_codes enable row level security;

-- Codes are credentials: only admins see them.
create policy tournament_codes_select_admin
  on public.tournament_codes
  for select
  to authenticated
  using (public.has_organization_role(organization_id, array['admin']::public.app_role[]));

create policy tournament_codes_require_verified_mfa_when_enrolled
  on public.tournament_codes
  as restrictive
  for all
  to authenticated
  using ((select private.mfa_access_allowed()))
  with check ((select private.mfa_access_allowed()));

revoke all on table public.tournament_codes from anon, authenticated;
grant select on table public.tournament_codes to authenticated;

-- Seat codes and shared codes come from one namespace.
create or replace function private.new_invite_code()
returns text
language plpgsql
volatile
set search_path = ''
as $$
declare
  alphabet constant text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  random_bytes bytea;
  candidate text;
  byte_index integer;
begin
  loop
    random_bytes := uuid_send(gen_random_uuid());
    candidate := '';
    -- Bytes 6 and 8 of a v4 UUID carry the version and variant bits.
    foreach byte_index in array array[0, 1, 2, 3, 4, 5, 7, 9, 10, 11] loop
      candidate := candidate || substr(alphabet, get_byte(random_bytes, byte_index) % 31 + 1, 1);
    end loop;
    exit when not exists (select 1 from public.invites where code = candidate)
      and not exists (select 1 from public.tournament_codes where code = candidate);
  end loop;
  return candidate;
end;
$$;

create or replace function private.create_tournament_codes()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.tournament_codes (organization_id, tournament_id, kind, code)
  values
    (new.organization_id, new.id, 'captain', private.new_invite_code()),
    (new.organization_id, new.id, 'viewer', private.new_invite_code())
  on conflict (tournament_id, kind) do nothing;
  return new;
end;
$$;

revoke all on function private.create_tournament_codes() from public, anon, authenticated;

create trigger tournaments_create_codes
  after insert on public.tournaments
  for each row execute function private.create_tournament_codes();

insert into public.tournament_codes (organization_id, tournament_id, kind, code)
select tournament.organization_id, tournament.id, kind.value, private.new_invite_code()
from public.tournaments as tournament
cross join (values ('captain'), ('viewer')) as kind (value)
on conflict (tournament_id, kind) do nothing;

-- 2. Viewer seats ------------------------------------------------------------------

-- A viewer seat is created when someone enters the viewer code; it belongs to
-- the tournament and carries the membership.
alter table public.invites drop constraint invites_kind_check;
alter table public.invites add constraint invites_kind_check check (
  (kind = 'captain' and role is null and tournament_id is not null)
  or (kind = 'staff' and role in ('admin', 'referee') and tournament_id is null and team_id is null)
  or (kind = 'viewer' and role = 'viewer' and tournament_id is not null and team_id is null)
);

-- Losing a viewer seat (deleted, purged with its tournament, regenerated or
-- moved) ends the membership it carried.
create or replace function private.end_viewer_membership()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.kind = 'viewer' and old.holder_user_id is not null
    and (tg_op = 'DELETE' or new.holder_user_id is distinct from old.holder_user_id) then
    delete from public.organization_members
    where organization_id = old.organization_id
      and user_id = old.holder_user_id
      and role = 'viewer'::public.app_role;
  end if;

  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

revoke all on function private.end_viewer_membership() from public, anon, authenticated;

create trigger invites_end_viewer_membership
  after update of holder_user_id or delete on public.invites
  for each row execute function private.end_viewer_membership();

-- Frees every seat a user holds (one seat per anonymous identity). Viewer
-- seats exist only while held, so they are deleted.
create or replace function private.release_invite_seats(target_user_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  seat record;
begin
  for seat in
    select id, kind, organization_id from public.invites where holder_user_id = target_user_id for update
  loop
    if seat.kind = 'viewer' then
      delete from public.invites where id = seat.id;
      continue;
    end if;
    if seat.kind = 'staff' then
      delete from public.organization_members
      where organization_id = seat.organization_id and user_id = target_user_id;
    end if;
    update public.invites set holder_user_id = null, claimed_at = null where id = seat.id;
  end loop;
end;
$$;

-- Staff seats and viewers share the plan's extra-seat limit.
create or replace function private.create_staff_invite(target_organization_id uuid, staff_role public.app_role)
returns public.invites
language plpgsql
security definer
set search_path = ''
as $$
declare
  max_seats integer;
  used integer;
  created public.invites%rowtype;
begin
  perform private.require_invite_admin(target_organization_id);

  if staff_role is null or staff_role not in ('admin'::public.app_role, 'referee'::public.app_role) then
    raise exception using errcode = '22023', message = 'invalid_staff_role';
  end if;

  perform 1 from public.organizations where id = target_organization_id for update;
  select staff_invite_limit into max_seats from private.organization_limits(target_organization_id);
  select count(*) into used from public.invites
  where organization_id = target_organization_id and kind in ('staff', 'viewer');

  if used >= coalesce(max_seats, 0) then
    raise exception using errcode = '23514', message = 'staff_invite_limit_reached';
  end if;

  insert into public.invites (organization_id, kind, role, code)
  values (target_organization_id, 'staff', staff_role, private.new_invite_code())
  returning * into created;

  return created;
end;
$$;

-- 3. Entering a code ---------------------------------------------------------------

create or replace function private.redeem_invite(invite_code text, display_name text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller uuid := (select auth.uid());
  normalized text := upper(regexp_replace(coalesce(invite_code, ''), '[^0-9A-Za-z]', '', 'g'));
  clean_name text := nullif(left(btrim(coalesce(display_name, '')), 120), '');
  target public.invites%rowtype;
  shared public.tournament_codes%rowtype;
  competition public.tournaments%rowtype;
  seat public.invites%rowtype;
  max_seats integer;
  used integer;
begin
  if caller is null then
    raise exception using errcode = '42501', message = 'invite_requires_session';
  end if;

  delete from private.invite_redeem_failures where attempted_at < now() - interval '1 day';

  if (
    select count(*) from private.invite_redeem_failures
    where user_id = caller and attempted_at > now() - interval '15 minutes'
  ) >= 10 then
    return jsonb_build_object('status', 'rate_limited');
  end if;

  if normalized ~ '^[A-HJKMNP-Z2-9]{10}$' then
    select * into target from public.invites where code = normalized for update;
    if target.id is null then
      select * into shared from public.tournament_codes where code = normalized;
    end if;
  end if;

  if target.id is null and shared.id is null then
    insert into private.invite_redeem_failures (user_id) values (caller);
    return jsonb_build_object('status', 'not_found');
  end if;

  if private.organization_access(coalesce(target.organization_id, shared.organization_id)) = 'none' then
    return jsonb_build_object('status', 'subscription_inactive');
  end if;

  -- Shared tournament codes create a seat for the caller.
  if shared.id is not null then
    select * into competition from public.tournaments where id = shared.tournament_id for update;

    select * into seat
    from public.invites
    where tournament_id = shared.tournament_id and kind = shared.kind and holder_user_id = caller
    order by team_id is null, created_at
    limit 1;

    if seat.id is null then
      if shared.kind = 'captain' then
        if competition.status <> 'draft'::public.tournament_status then
          return jsonb_build_object('status', 'registration_closed');
        end if;
      end if;

      if private.is_anonymous_user() then
        perform private.release_invite_seats(caller);
      end if;

      if shared.kind = 'captain' then
        if exists (
          select 1 from public.organization_members
          where user_id = caller and status = 'active'::public.membership_status
        ) then
          return jsonb_build_object('status', 'member_cannot_be_captain');
        end if;

        select team_limit into max_seats from private.organization_limits(shared.organization_id);
        select
          (select count(*) from public.teams where organization_id = shared.organization_id and tournament_id = shared.tournament_id)
          + (select count(*) from public.invites
             where organization_id = shared.organization_id and tournament_id = shared.tournament_id
               and kind = 'captain' and team_id is null)
        into used;
        if used >= coalesce(max_seats, 0) then
          return jsonb_build_object('status', 'team_limit_reached');
        end if;

        insert into public.invites (organization_id, tournament_id, kind, code, holder_user_id, claimed_at)
        values (shared.organization_id, shared.tournament_id, 'captain', private.new_invite_code(), caller, now())
        returning * into seat;
      else
        if exists (select 1 from public.invites where kind = 'captain' and holder_user_id = caller) then
          return jsonb_build_object('status', 'captain_cannot_be_member');
        end if;
        if exists (
          select 1 from public.organization_members
          where organization_id = shared.organization_id and user_id = caller
        ) then
          return jsonb_build_object('status', 'already_member');
        end if;

        perform 1 from public.organizations where id = shared.organization_id for update;
        select staff_invite_limit into max_seats from private.organization_limits(shared.organization_id);
        select count(*) into used from public.invites
        where organization_id = shared.organization_id and kind in ('staff', 'viewer');
        if used >= coalesce(max_seats, 0) then
          return jsonb_build_object('status', 'viewer_limit_reached');
        end if;

        insert into public.invites (organization_id, tournament_id, kind, role, code, holder_user_id, claimed_at)
        values (shared.organization_id, shared.tournament_id, 'viewer', 'viewer'::public.app_role, private.new_invite_code(), caller, now())
        returning * into seat;

        insert into public.organization_members (organization_id, user_id, role, status)
        values (shared.organization_id, caller, 'viewer'::public.app_role, 'active'::public.membership_status);
      end if;
    end if;

    if clean_name is not null then
      update public.profiles set full_name = clean_name where id = caller;
    end if;

    return jsonb_build_object(
      'status', 'ok',
      'kind', seat.kind,
      'organization_id', seat.organization_id,
      'tournament_id', seat.tournament_id,
      'team_id', seat.team_id,
      'role', seat.role
    );
  end if;

  -- Personal seat codes: entering one on another device moves the seat there.
  if target.holder_user_id is distinct from caller then
    if private.is_anonymous_user() then
      perform private.release_invite_seats(caller);
    end if;

    if target.kind = 'captain' then
      if exists (
        select 1 from public.organization_members
        where user_id = caller and status = 'active'::public.membership_status
      ) then
        return jsonb_build_object('status', 'member_cannot_be_captain');
      end if;
    else
      if exists (select 1 from public.invites where kind = 'captain' and holder_user_id = caller) then
        return jsonb_build_object('status', 'captain_cannot_be_member');
      end if;
      if exists (
        select 1 from public.organization_members
        where organization_id = target.organization_id and user_id = caller
      ) then
        return jsonb_build_object('status', 'already_member');
      end if;
      if target.holder_user_id is not null then
        delete from public.organization_members
        where organization_id = target.organization_id and user_id = target.holder_user_id;
      end if;
      insert into public.organization_members (organization_id, user_id, role, status)
      values (target.organization_id, caller, target.role, 'active'::public.membership_status);
    end if;

    update public.invites set holder_user_id = caller, claimed_at = now() where id = target.id;
  end if;

  if clean_name is not null then
    update public.profiles set full_name = clean_name where id = caller;
  end if;

  return jsonb_build_object(
    'status', 'ok',
    'kind', target.kind,
    'organization_id', target.organization_id,
    'tournament_id', target.tournament_id,
    'team_id', target.team_id,
    'role', target.role
  );
end;
$$;

-- New shared code; people who already entered keep their seats.
create or replace function private.regenerate_tournament_code(target_tournament_id uuid, code_kind text)
returns public.tournament_codes
language plpgsql
security definer
set search_path = ''
as $$
declare
  competition public.tournaments%rowtype;
  updated public.tournament_codes%rowtype;
begin
  select * into competition from public.tournaments where id = target_tournament_id;
  if not found then
    raise exception using errcode = 'P0002', message = 'tournament_not_found';
  end if;

  perform private.require_invite_admin(competition.organization_id);

  if code_kind is null or code_kind not in ('captain', 'viewer') then
    raise exception using errcode = '22023', message = 'invalid_code_kind';
  end if;

  insert into public.tournament_codes (organization_id, tournament_id, kind, code)
  values (competition.organization_id, competition.id, code_kind, private.new_invite_code())
  on conflict (tournament_id, kind) do update set code = excluded.code, created_at = now()
  returning * into updated;

  return updated;
end;
$$;

-- 4. Captains enter their team in every tournament ------------------------------------

create or replace function private.save_captain_team(
  target_invite_id uuid,
  team_name text,
  team_short_name text,
  team_crest_url text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  invite public.invites%rowtype;
  competition public.tournaments%rowtype;
  clean_name text := btrim(coalesce(team_name, ''));
  clean_short_name text := upper(btrim(coalesce(team_short_name, '')));
  saved_team_id uuid;
begin
  select * into invite
  from public.invites
  where id = target_invite_id and kind = 'captain' and holder_user_id = (select auth.uid())
  for update;
  if not found then
    raise exception using errcode = 'P0002', message = 'captain_invite_not_found';
  end if;

  select * into competition
  from public.tournaments
  where id = invite.tournament_id and organization_id = invite.organization_id;

  if competition.status <> 'draft'::public.tournament_status then
    raise exception using errcode = '23514', message = 'teams_can_only_be_added_while_tournament_is_draft';
  end if;
  if char_length(clean_name) = 0 or char_length(clean_name) > 160 then
    raise exception using errcode = '22023', message = 'invalid_team_name';
  end if;
  if char_length(clean_short_name) = 0 or char_length(clean_short_name) > 24 then
    raise exception using errcode = '22023', message = 'invalid_team_short_name';
  end if;

  if invite.team_id is null then
    if team_crest_url is not null then
      raise exception using errcode = '22023', message = 'invalid_team_crest';
    end if;

    insert into public.teams (organization_id, tournament_id, name, short_name, group_name)
    values (invite.organization_id, invite.tournament_id, clean_name, clean_short_name, 'A guruhi')
    returning id into saved_team_id;

    update public.invites set team_id = saved_team_id where id = invite.id;
  else
    if team_crest_url is not null and (
      char_length(team_crest_url) > 2048
      or position(('/team-crests/' || invite.organization_id::text || '/' || invite.team_id::text || '.') in team_crest_url) = 0
    ) then
      raise exception using errcode = '22023', message = 'invalid_team_crest';
    end if;

    update public.teams
       set name = clean_name,
           short_name = clean_short_name,
           crest_url = coalesce(team_crest_url, crest_url)
     where id = invite.team_id
    returning id into saved_team_id;
  end if;

  return saved_team_id;
end;
$$;

-- 5. Grants ------------------------------------------------------------------------

revoke all on function private.regenerate_tournament_code(uuid, text) from public, anon, authenticated;
grant execute on function private.regenerate_tournament_code(uuid, text) to authenticated;

create or replace function public.regenerate_tournament_code(target_tournament_id uuid, code_kind text)
returns public.tournament_codes
language sql
security invoker
set search_path = ''
as $$ select * from private.regenerate_tournament_code(target_tournament_id, code_kind); $$;

revoke all on function public.regenerate_tournament_code(uuid, text) from public, anon, authenticated;
grant execute on function public.regenerate_tournament_code(uuid, text) to authenticated;
