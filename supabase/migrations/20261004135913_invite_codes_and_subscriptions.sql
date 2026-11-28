-- Access model v2.
--
-- * Organizers sign in with Google and need a running subscription to create
--   and change tournaments. After a subscription ends the organization is
--   read-only for 2 days, then closed until it is renewed.
-- * Everyone else enters with an invite code (on an anonymous Supabase
--   session): one captain per team plus a fixed number of extra "staff" seats
--   (admin or referee) chosen by the organizer. The cheapest plan allows
--   8 teams + 7 staff seats = 15 invites.
-- * public.invites replaces public.team_captain_invites and the e-mail based
--   member RPCs, which revealed whether an address was registered, exposed the
--   person's name and attached them to an organization without consent.

-- 1. Helpers -----------------------------------------------------------------

create or replace function private.is_anonymous_user()
returns boolean
language sql
stable
set search_path = ''
as $$
  select coalesce(((select auth.jwt()) ->> 'is_anonymous')::boolean, false);
$$;

revoke all on function private.is_anonymous_user() from public, anon, authenticated;
grant execute on function private.is_anonymous_user() to authenticated;

-- Profiles take the e-mail only from the verified auth column. The metadata
-- fallback let an anonymous sign-in claim somebody else's address (and block
-- that person's later Google sign-up on the unique index).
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
    nullif(left(btrim(new.phone), 32), ''),
    nullif(left(btrim(new.raw_user_meta_data ->> 'avatar_url'), 2048), ''),
    lower(nullif(left(btrim(new.email), 320), ''))
  )
  on conflict (id) do nothing;

  return new;
end;
$$;

-- 2. Plans and subscriptions --------------------------------------------------

alter table public.pricing_plans
  add column team_limit integer not null default 8,
  add column staff_invite_limit integer not null default 7;

alter table public.pricing_plans
  add constraint pricing_plans_team_limit_check check (team_limit between 2 and 64),
  add constraint pricing_plans_staff_invite_limit_check check (staff_invite_limit between 0 and 50);

create table public.subscriptions (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  plan_code text not null references public.pricing_plans (code) on update cascade on delete restrict,
  starts_at timestamptz not null default now(),
  expires_at timestamptz not null,
  -- Limits are copied from the plan at purchase time.
  team_limit integer not null,
  staff_invite_limit integer not null,
  provider text not null default 'manual',
  payment_reference text,
  amount_uzs bigint,
  created_at timestamptz not null default now(),
  constraint subscriptions_period_check check (expires_at > starts_at),
  constraint subscriptions_limits_check check (team_limit > 0 and staff_invite_limit >= 0),
  constraint subscriptions_provider_check check (provider in ('manual', 'click', 'payme')),
  constraint subscriptions_amount_check check (amount_uzs is null or amount_uzs >= 0),
  constraint subscriptions_payment_reference_key unique (provider, payment_reference)
);

create index subscriptions_organization_period_idx on public.subscriptions (organization_id, expires_at desc);
create index subscriptions_plan_code_idx on public.subscriptions (plan_code);

alter table public.subscriptions enable row level security;

create policy subscriptions_select_members
  on public.subscriptions
  for select
  to authenticated
  using (public.is_organization_member(organization_id));

create policy subscriptions_require_verified_mfa_when_enrolled
  on public.subscriptions
  as restrictive
  for all
  to authenticated
  using ((select private.mfa_access_allowed()))
  with check ((select private.mfa_access_allowed()));

revoke all on table public.subscriptions from anon, authenticated;
grant select on table public.subscriptions to authenticated;

-- 'full' while a subscription runs, 'read_only' for 2 days after the last one
-- ended, otherwise 'none'.
create or replace function private.organization_access(target_organization_id uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when exists (
      select 1 from public.subscriptions
      where organization_id = target_organization_id
        and starts_at <= now()
        and expires_at > now()
    ) then 'full'
    when exists (
      select 1 from public.subscriptions
      where organization_id = target_organization_id
        and expires_at <= now()
        and expires_at > now() - interval '2 days'
    ) then 'read_only'
    else 'none'
  end;
$$;

create or replace function private.organization_limits(
  target_organization_id uuid,
  out team_limit integer,
  out staff_invite_limit integer
)
language sql
stable
security definer
set search_path = ''
as $$
  select max(subscription.team_limit), max(subscription.staff_invite_limit)
  from public.subscriptions as subscription
  where subscription.organization_id = target_organization_id
    and subscription.starts_at <= now()
    and subscription.expires_at > now();
$$;

revoke all on function private.organization_access(uuid) from public, anon, authenticated;
revoke all on function private.organization_limits(uuid) from public, anon, authenticated;
grant execute on function private.organization_access(uuid) to authenticated;

-- Tournament data only changes while the organization has a running
-- subscription. Jobs, migrations and the SQL editor run without a user.
create or replace function private.guard_subscription_write()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  target_organization_id uuid := case when tg_op = 'DELETE' then old.organization_id else new.organization_id end;
begin
  if (select auth.uid()) is not null
    and private.organization_access(target_organization_id) <> 'full' then
    raise exception using
      errcode = '42501',
      message = 'subscription_required';
  end if;

  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

revoke all on function private.guard_subscription_write() from public, anon, authenticated;

create trigger tournaments_subscription_guard
  before insert or update or delete on public.tournaments
  for each row execute function private.guard_subscription_write();
create trigger teams_subscription_guard
  before insert or update or delete on public.teams
  for each row execute function private.guard_subscription_write();
create trigger matches_subscription_guard
  before insert or update or delete on public.matches
  for each row execute function private.guard_subscription_write();
create trigger match_events_subscription_guard
  before insert or update or delete on public.match_events
  for each row execute function private.guard_subscription_write();
create trigger bracket_nodes_subscription_guard
  before insert or update or delete on public.bracket_nodes
  for each row execute function private.guard_subscription_write();
create trigger players_subscription_guard
  before insert or update or delete on public.players
  for each row execute function private.guard_subscription_write();

-- Manual activation today (SQL editor), Click/Payme callbacks later.
-- A renewal starts when the running subscription ends.
create or replace function private.activate_subscription(
  target_organization_id uuid,
  target_plan_code text,
  payment_provider text default 'manual',
  payment_ref text default null,
  paid_amount_uzs bigint default null,
  period_start timestamptz default null,
  period_end timestamptz default null
)
returns public.subscriptions
language plpgsql
security definer
set search_path = ''
as $$
declare
  plan public.pricing_plans%rowtype;
  start_at timestamptz;
  end_at timestamptz;
  created public.subscriptions%rowtype;
begin
  select * into plan from public.pricing_plans where code = target_plan_code;
  if not found then
    raise exception using errcode = 'P0002', message = 'pricing_plan_not_found';
  end if;

  perform 1 from public.organizations where id = target_organization_id for update;
  if not found then
    raise exception using errcode = 'P0002', message = 'organization_not_found';
  end if;

  start_at := coalesce(period_start, greatest(now(), (
    select max(expires_at) from public.subscriptions
    where organization_id = target_organization_id and expires_at > now()
  )));
  end_at := coalesce(period_end, start_at + make_interval(days => plan.duration_days));
  if end_at is null then
    raise exception using errcode = '22023', message = 'subscription_period_required';
  end if;

  insert into public.subscriptions (
    organization_id, plan_code, starts_at, expires_at, team_limit, staff_invite_limit,
    provider, payment_reference, amount_uzs
  )
  values (
    target_organization_id, plan.code, start_at, end_at, plan.team_limit, plan.staff_invite_limit,
    payment_provider, payment_ref, paid_amount_uzs
  )
  returning * into created;

  return created;
end;
$$;

revoke all on function private.activate_subscription(uuid, text, text, text, bigint, timestamptz, timestamptz)
  from public, anon, authenticated;

-- Existing organizations keep working while the new model is rolled out.
insert into public.subscriptions (organization_id, plan_code, starts_at, expires_at, team_limit, staff_invite_limit, provider)
select organization.id, plan.code, now(), now() + interval '30 days', plan.team_limit, plan.staff_invite_limit, 'manual'
from public.organizations as organization
cross join public.pricing_plans as plan
where plan.code = 'amateur_30d';

-- 3. Organizers ----------------------------------------------------------------

-- Organizations are created only by real (Google) accounts.
create or replace function public.create_organization(organization_name text, organization_slug text)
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

  if private.is_anonymous_user() then
    raise exception using
      errcode = '42501',
      message = 'organization_requires_google_account';
  end if;

  if exists (
    select 1
    from public.organization_members
    where user_id = (select auth.uid())
      and status = 'active'::public.membership_status
  ) then
    raise exception using
      errcode = '23505',
      message = 'user_already_has_organization';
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

-- 4. Invites -----------------------------------------------------------------

alter table public.tournaments
  add column team_entry_mode text not null default 'organizer';
alter table public.tournaments
  add constraint tournaments_team_entry_mode_check check (team_entry_mode in ('organizer', 'captain'));

grant insert (team_entry_mode) on table public.tournaments to authenticated;
grant update (team_entry_mode) on table public.tournaments to authenticated;

create table public.invites (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  -- Captain invites belong to a tournament; team_id stays empty for a captain
  -- who still has to create their team (team_entry_mode = 'captain').
  tournament_id uuid,
  team_id uuid,
  kind text not null,
  role public.app_role,
  code text not null,
  holder_user_id uuid references public.profiles (id) on delete set null,
  claimed_at timestamptz,
  created_at timestamptz not null default now(),
  constraint invites_code_key unique (code),
  constraint invites_team_id_key unique (team_id),
  constraint invites_code_check check (code ~ '^[A-HJKMNP-Z2-9]{10}$'),
  constraint invites_kind_check check (
    (kind = 'captain' and role is null and tournament_id is not null)
    or (kind = 'staff' and role in ('admin', 'referee') and tournament_id is null and team_id is null)
  ),
  constraint invites_tournament_fkey foreign key (organization_id, tournament_id)
    references public.tournaments (organization_id, id) on delete cascade,
  constraint invites_team_fkey foreign key (organization_id, tournament_id, team_id)
    references public.teams (organization_id, tournament_id, id) on delete cascade
);

create index invites_organization_kind_idx on public.invites (organization_id, kind);
create index invites_tournament_idx on public.invites (organization_id, tournament_id);
create index invites_team_idx on public.invites (organization_id, tournament_id, team_id);
create index invites_holder_idx on public.invites (holder_user_id);

alter table public.invites enable row level security;

-- Codes are credentials: only admins and the current holder see a row.
create policy invites_select_admin_or_holder
  on public.invites
  for select
  to authenticated
  using (
    holder_user_id = (select auth.uid())
    or public.has_organization_role(organization_id, array['admin']::public.app_role[])
  );

create policy invites_require_verified_mfa_when_enrolled
  on public.invites
  as restrictive
  for all
  to authenticated
  using ((select private.mfa_access_allowed()))
  with check ((select private.mfa_access_allowed()));

revoke all on table public.invites from anon, authenticated;
grant select on table public.invites to authenticated;

-- 10 characters from a 31-symbol alphabet without 0/O, 1/I/L (~49 bits),
-- shown to people as XXXXX-XXXXX.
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
    exit when not exists (select 1 from public.invites where code = candidate);
  end loop;
  return candidate;
end;
$$;

revoke all on function private.new_invite_code() from public, anon, authenticated;

insert into public.invites (organization_id, tournament_id, team_id, kind, code, holder_user_id, claimed_at, created_at)
select old_invite.organization_id, team.tournament_id, old_invite.team_id, 'captain', private.new_invite_code(),
       old_invite.captain_user_id, old_invite.claimed_at, old_invite.created_at
from public.team_captain_invites as old_invite
join public.teams as team on team.id = old_invite.team_id;

create or replace function private.is_team_captain(target_team_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.invites as invite
    where invite.team_id = target_team_id
      and invite.kind = 'captain'
      and invite.holder_user_id = (select auth.uid())
  );
$$;

create or replace function private.guard_captain_not_organization_member()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status = 'active'::public.membership_status
    and (tg_op = 'INSERT' or old.status is distinct from new.status or old.user_id is distinct from new.user_id)
    and exists (
      select 1
      from public.invites
      where kind = 'captain'
        and holder_user_id = new.user_id
    ) then
    raise exception using
      errcode = '42501',
      message = 'captain_cannot_be_organization_member';
  end if;

  return new;
end;
$$;

-- Teams entered by the organizer get a captain invite automatically. A captain
-- creating their own team binds the invite they already hold instead.
create or replace function private.create_team_captain_invite()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (
    select 1
    from public.invites
    where tournament_id = new.tournament_id
      and kind = 'captain'
      and team_id is null
      and holder_user_id = (select auth.uid())
  ) then
    return new;
  end if;

  insert into public.invites (organization_id, tournament_id, team_id, kind, code)
  values (new.organization_id, new.tournament_id, new.id, 'captain', private.new_invite_code())
  on conflict (team_id) do nothing;
  return new;
end;
$$;

drop function if exists public.claim_captain_invite(text);
drop function if exists public.reset_captain_invite(uuid);
drop function if exists public.get_captain_teams();
drop function if exists private.claim_captain_invite(text);
drop function if exists private.reset_captain_invite(uuid);
drop function if exists private.get_captain_teams();
drop table public.team_captain_invites;

-- Admins may see captains' (display) names as well as members'.
create or replace function public.can_view_profile(target_user_id uuid)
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
        and current_membership.role = 'admin'::public.app_role
    )
    or exists (
      select 1
      from public.invites as invite
      where invite.holder_user_id = target_user_id
        and public.has_organization_role(invite.organization_id, array['admin']::public.app_role[])
    );
$$;

-- Memberships now come only from invites (and create_organization), so the
-- direct table writes and the e-mail based RPCs go away.
drop function if exists public.add_organization_member(uuid, text, public.app_role, public.membership_status);
drop function if exists public.update_organization_member(uuid, text, public.app_role, public.membership_status);
drop function if exists public.remove_organization_member(uuid, text);
drop function if exists public.find_organization_member_by_email(uuid, text);

drop policy if exists organization_members_insert_admin on public.organization_members;
drop policy if exists organization_members_update_admin on public.organization_members;
drop policy if exists organization_members_delete_admin on public.organization_members;
revoke insert, update, delete on table public.organization_members from authenticated;

-- 5. Limits and creator rules ------------------------------------------------------

-- Tournaments are created by the organizer: a real account that is not
-- holding one of the organization's invite seats.
create or replace function private.guard_tournament_creator()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select auth.uid()) is not null and (
    private.is_anonymous_user()
    or exists (
      select 1
      from public.invites
      where organization_id = new.organization_id
        and kind = 'staff'
        and holder_user_id = (select auth.uid())
    )
  ) then
    raise exception using
      errcode = '42501',
      message = 'tournament_creation_requires_organizer';
  end if;
  return new;
end;
$$;

revoke all on function private.guard_tournament_creator() from public, anon, authenticated;

create trigger tournaments_creator_guard
  before insert on public.tournaments
  for each row execute function private.guard_tournament_creator();

-- Who enters teams is fixed once the tournament has teams or captain invites.
create or replace function private.guard_team_entry_mode_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.team_entry_mode is distinct from old.team_entry_mode and (
    exists (select 1 from public.teams where organization_id = new.organization_id and tournament_id = new.id)
    or exists (select 1 from public.invites where organization_id = new.organization_id and tournament_id = new.id)
  ) then
    raise exception using
      errcode = '23514',
      message = 'team_entry_mode_locked';
  end if;
  return new;
end;
$$;

revoke all on function private.guard_team_entry_mode_change() from public, anon, authenticated;

create trigger tournaments_team_entry_mode_guard
  before update of team_entry_mode on public.tournaments
  for each row execute function private.guard_team_entry_mode_change();

-- Teams plus still-unused captain invites may not exceed the plan's team limit.
-- The caller's own unused invite is not counted: it becomes this team.
create or replace function private.guard_team_limit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller uuid := (select auth.uid());
  max_teams integer;
  used integer;
begin
  if caller is null then
    return new;
  end if;

  select team_limit into max_teams from private.organization_limits(new.organization_id);
  if max_teams is null then
    return new;
  end if;

  perform 1 from public.tournaments
  where id = new.tournament_id and organization_id = new.organization_id
  for update;

  select count(*) into used
  from public.teams
  where organization_id = new.organization_id and tournament_id = new.tournament_id;

  used := used + (
    select count(*)
    from public.invites
    where organization_id = new.organization_id
      and tournament_id = new.tournament_id
      and kind = 'captain'
      and team_id is null
      and holder_user_id is distinct from caller
  );

  if used >= max_teams then
    raise exception using
      errcode = '23514',
      message = 'team_limit_reached';
  end if;
  return new;
end;
$$;

revoke all on function private.guard_team_limit() from public, anon, authenticated;

create trigger teams_team_limit_guard
  before insert on public.teams
  for each row execute function private.guard_team_limit();

-- 6. Invite RPCs --------------------------------------------------------------

create or replace function private.require_invite_admin(target_organization_id uuid)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.has_organization_role(target_organization_id, array['admin']::public.app_role[]) then
    raise exception using errcode = '42501', message = 'organization_admin_required';
  end if;
  if private.organization_access(target_organization_id) <> 'full' then
    raise exception using errcode = '42501', message = 'subscription_required';
  end if;
end;
$$;

-- Frees every seat a user holds (one seat per anonymous identity).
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
    if seat.kind = 'staff' then
      delete from public.organization_members
      where organization_id = seat.organization_id and user_id = target_user_id;
    end if;
    update public.invites set holder_user_id = null, claimed_at = null where id = seat.id;
  end loop;
end;
$$;

create table private.invite_redeem_failures (
  user_id uuid not null,
  attempted_at timestamptz not null default now()
);

create index invite_redeem_failures_user_idx on private.invite_redeem_failures (user_id, attempted_at);
create index invite_redeem_failures_attempted_idx on private.invite_redeem_failures (attempted_at);
alter table private.invite_redeem_failures enable row level security;
revoke all on table private.invite_redeem_failures from public, anon, authenticated;

-- Enter with a code. The code is the credential: entering it on another device
-- moves the seat there. Failures are returned (not raised) so they are
-- recorded for the attempt limit.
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
  end if;

  if target.id is null then
    insert into private.invite_redeem_failures (user_id) values (caller);
    return jsonb_build_object('status', 'not_found');
  end if;

  if private.organization_access(target.organization_id) = 'none' then
    return jsonb_build_object('status', 'subscription_inactive');
  end if;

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
  select count(*) into used from public.invites where organization_id = target_organization_id and kind = 'staff';

  if used >= coalesce(max_seats, 0) then
    raise exception using errcode = '23514', message = 'staff_invite_limit_reached';
  end if;

  insert into public.invites (organization_id, kind, role, code)
  values (target_organization_id, 'staff', staff_role, private.new_invite_code())
  returning * into created;

  return created;
end;
$$;

-- Captain invites without a team, for tournaments where captains enter teams.
create or replace function private.create_captain_invites(target_tournament_id uuid, slot_count integer)
returns setof public.invites
language plpgsql
security definer
set search_path = ''
as $$
declare
  competition public.tournaments%rowtype;
  max_teams integer;
  used integer;
  created public.invites%rowtype;
begin
  select * into competition from public.tournaments where id = target_tournament_id for update;
  if not found then
    raise exception using errcode = 'P0002', message = 'tournament_not_found';
  end if;

  perform private.require_invite_admin(competition.organization_id);

  if competition.team_entry_mode <> 'captain' then
    raise exception using errcode = '23514', message = 'team_entry_by_organizer';
  end if;
  if competition.status <> 'draft'::public.tournament_status then
    raise exception using errcode = '23514', message = 'teams_can_only_be_added_while_tournament_is_draft';
  end if;
  if slot_count is null or slot_count < 1 or slot_count > 64 then
    raise exception using errcode = '22023', message = 'invalid_slot_count';
  end if;

  select team_limit into max_teams from private.organization_limits(competition.organization_id);
  select
    (select count(*) from public.teams where organization_id = competition.organization_id and tournament_id = competition.id)
    + (select count(*) from public.invites
       where organization_id = competition.organization_id and tournament_id = competition.id
         and kind = 'captain' and team_id is null)
  into used;

  if used + slot_count > coalesce(max_teams, 0) then
    raise exception using errcode = '23514', message = 'team_limit_reached';
  end if;

  for counter in 1..slot_count loop
    insert into public.invites (organization_id, tournament_id, kind, code)
    values (competition.organization_id, competition.id, 'captain', private.new_invite_code())
    returning * into created;
    return next created;
  end loop;
end;
$$;

-- New code; the current holder loses access (a staff holder also loses the membership).
create or replace function private.regenerate_invite_code(target_invite_id uuid)
returns public.invites
language plpgsql
security definer
set search_path = ''
as $$
declare
  target public.invites%rowtype;
  updated public.invites%rowtype;
begin
  select * into target from public.invites where id = target_invite_id for update;
  if not found then
    raise exception using errcode = 'P0002', message = 'invite_not_found';
  end if;

  perform private.require_invite_admin(target.organization_id);

  if target.holder_user_id = (select auth.uid()) then
    raise exception using errcode = '42501', message = 'cannot_manage_own_membership';
  end if;

  if target.kind = 'staff' and target.holder_user_id is not null then
    delete from public.organization_members
    where organization_id = target.organization_id and user_id = target.holder_user_id;
  end if;

  update public.invites
     set code = private.new_invite_code(), holder_user_id = null, claimed_at = null
   where id = target.id
  returning * into updated;

  return updated;
end;
$$;

-- Frees a seat. A team's captain invite stays (regenerate it instead).
create or replace function private.delete_invite(target_invite_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  target public.invites%rowtype;
begin
  select * into target from public.invites where id = target_invite_id for update;
  if not found then
    raise exception using errcode = 'P0002', message = 'invite_not_found';
  end if;

  perform private.require_invite_admin(target.organization_id);

  if target.holder_user_id = (select auth.uid()) then
    raise exception using errcode = '42501', message = 'cannot_manage_own_membership';
  end if;
  if target.kind = 'captain' and target.team_id is not null then
    raise exception using errcode = '23514', message = 'team_invite_cannot_be_deleted';
  end if;

  if target.kind = 'staff' and target.holder_user_id is not null then
    delete from public.organization_members
    where organization_id = target.organization_id and user_id = target.holder_user_id;
  end if;

  delete from public.invites where id = target.id;
end;
$$;

create or replace function private.update_staff_invite_role(target_invite_id uuid, staff_role public.app_role)
returns public.invites
language plpgsql
security definer
set search_path = ''
as $$
declare
  target public.invites%rowtype;
  updated public.invites%rowtype;
begin
  select * into target from public.invites where id = target_invite_id and kind = 'staff' for update;
  if not found then
    raise exception using errcode = 'P0002', message = 'invite_not_found';
  end if;

  perform private.require_invite_admin(target.organization_id);

  if target.holder_user_id = (select auth.uid()) then
    raise exception using errcode = '42501', message = 'cannot_manage_own_membership';
  end if;
  if staff_role is null or staff_role not in ('admin'::public.app_role, 'referee'::public.app_role) then
    raise exception using errcode = '22023', message = 'invalid_staff_role';
  end if;

  update public.invites set role = staff_role where id = target.id returning * into updated;

  if target.holder_user_id is not null then
    update public.organization_members
       set role = staff_role
     where organization_id = target.organization_id and user_id = target.holder_user_id;
  end if;

  return updated;
end;
$$;

-- Captain portal: the caller's captain invites, with their team if it exists.
create or replace function private.get_captain_seats()
returns table (
  invite_id uuid,
  organization_id uuid,
  organization_name text,
  tournament_id uuid,
  tournament_name text,
  tournament_status public.tournament_status,
  team_entry_mode text,
  roster_limit integer,
  team_id uuid,
  team_name text,
  short_name text,
  crest_url text,
  access text
)
language sql
stable
security definer
set search_path = ''
as $$
  select invite.id, invite.organization_id, organization.name, tournament.id, tournament.name,
         tournament.status, tournament.team_entry_mode, tournament.roster_limit,
         team.id, team.name, team.short_name, team.crest_url,
         private.organization_access(invite.organization_id)
  from public.invites as invite
  join public.organizations as organization on organization.id = invite.organization_id
  join public.tournaments as tournament
    on tournament.id = invite.tournament_id and tournament.organization_id = invite.organization_id
  left join public.teams as team on team.id = invite.team_id
  where invite.kind = 'captain'
    and invite.holder_user_id = (select auth.uid())
  order by invite.created_at;
$$;

-- Captain enters (or renames) their own team while the tournament is a draft.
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

  if competition.team_entry_mode <> 'captain' then
    raise exception using errcode = '42501', message = 'team_entry_by_organizer';
  end if;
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

create or replace function private.get_subscription_status(target_organization_id uuid)
returns table (
  access text,
  plan_code text,
  plan_name text,
  starts_at timestamptz,
  expires_at timestamptz,
  read_only_until timestamptz,
  team_limit integer,
  staff_invite_limit integer
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not (
    public.is_organization_member(target_organization_id)
    or exists (
      select 1 from public.invites
      where organization_id = target_organization_id and holder_user_id = (select auth.uid())
    )
  ) then
    raise exception using errcode = '42501', message = 'organization_member_required';
  end if;

  return query
  select private.organization_access(target_organization_id), subscription.plan_code, plan.name,
         subscription.starts_at, subscription.expires_at, subscription.expires_at + interval '2 days',
         subscription.team_limit, subscription.staff_invite_limit
  from public.subscriptions as subscription
  join public.pricing_plans as plan on plan.code = subscription.plan_code
  where subscription.organization_id = target_organization_id
  order by (subscription.starts_at <= now() and subscription.expires_at > now()) desc, subscription.expires_at desc
  limit 1;

  if not found then
    return query
    select private.organization_access(target_organization_id), null::text, null::text, null::timestamptz,
           null::timestamptz, null::timestamptz, null::integer, null::integer;
  end if;
end;
$$;

create or replace function private.list_pricing_plans()
returns table (
  code text,
  category text,
  name text,
  duration_days integer,
  tournament_limit integer,
  team_limit integer,
  staff_invite_limit integer,
  price_uzs bigint
)
language sql
stable
security definer
set search_path = ''
as $$
  select plan.code, plan.category, plan.name, plan.duration_days, plan.tournament_limit,
         plan.team_limit, plan.staff_invite_limit, plan.price_uzs
  from public.pricing_plans as plan
  where plan.is_active
  order by plan.category, plan.price_uzs;
$$;

revoke all on function private.require_invite_admin(uuid) from public, anon, authenticated;
revoke all on function private.release_invite_seats(uuid) from public, anon, authenticated;
revoke all on function private.redeem_invite(text, text) from public, anon, authenticated;
revoke all on function private.create_staff_invite(uuid, public.app_role) from public, anon, authenticated;
revoke all on function private.create_captain_invites(uuid, integer) from public, anon, authenticated;
revoke all on function private.regenerate_invite_code(uuid) from public, anon, authenticated;
revoke all on function private.delete_invite(uuid) from public, anon, authenticated;
revoke all on function private.update_staff_invite_role(uuid, public.app_role) from public, anon, authenticated;
revoke all on function private.get_captain_seats() from public, anon, authenticated;
revoke all on function private.save_captain_team(uuid, text, text, text) from public, anon, authenticated;
revoke all on function private.get_subscription_status(uuid) from public, anon, authenticated;
revoke all on function private.list_pricing_plans() from public, anon, authenticated;

grant execute on function private.redeem_invite(text, text) to authenticated;
grant execute on function private.create_staff_invite(uuid, public.app_role) to authenticated;
grant execute on function private.create_captain_invites(uuid, integer) to authenticated;
grant execute on function private.regenerate_invite_code(uuid) to authenticated;
grant execute on function private.delete_invite(uuid) to authenticated;
grant execute on function private.update_staff_invite_role(uuid, public.app_role) to authenticated;
grant execute on function private.get_captain_seats() to authenticated;
grant execute on function private.save_captain_team(uuid, text, text, text) to authenticated;
grant execute on function private.get_subscription_status(uuid) to authenticated;
grant execute on function private.list_pricing_plans() to authenticated;

-- Public wrappers (SECURITY INVOKER) so only `private` holds privileged logic.
create or replace function public.redeem_invite(invite_code text, display_name text default null)
returns jsonb
language sql
security invoker
set search_path = ''
as $$ select private.redeem_invite(invite_code, display_name); $$;

create or replace function public.create_staff_invite(target_organization_id uuid, staff_role public.app_role)
returns public.invites
language sql
security invoker
set search_path = ''
as $$ select * from private.create_staff_invite(target_organization_id, staff_role); $$;

create or replace function public.create_captain_invites(target_tournament_id uuid, slot_count integer)
returns setof public.invites
language sql
security invoker
set search_path = ''
as $$ select * from private.create_captain_invites(target_tournament_id, slot_count); $$;

create or replace function public.regenerate_invite_code(target_invite_id uuid)
returns public.invites
language sql
security invoker
set search_path = ''
as $$ select * from private.regenerate_invite_code(target_invite_id); $$;

create or replace function public.delete_invite(target_invite_id uuid)
returns void
language sql
security invoker
set search_path = ''
as $$ select private.delete_invite(target_invite_id); $$;

create or replace function public.update_staff_invite_role(target_invite_id uuid, staff_role public.app_role)
returns public.invites
language sql
security invoker
set search_path = ''
as $$ select * from private.update_staff_invite_role(target_invite_id, staff_role); $$;

create or replace function public.get_captain_seats()
returns table (
  invite_id uuid,
  organization_id uuid,
  organization_name text,
  tournament_id uuid,
  tournament_name text,
  tournament_status public.tournament_status,
  team_entry_mode text,
  roster_limit integer,
  team_id uuid,
  team_name text,
  short_name text,
  crest_url text,
  access text
)
language sql
stable
security invoker
set search_path = ''
as $$ select * from private.get_captain_seats(); $$;

create or replace function public.save_captain_team(
  target_invite_id uuid,
  team_name text,
  team_short_name text,
  team_crest_url text default null
)
returns uuid
language sql
security invoker
set search_path = ''
as $$ select private.save_captain_team(target_invite_id, team_name, team_short_name, team_crest_url); $$;

create or replace function public.get_subscription_status(target_organization_id uuid)
returns table (
  access text,
  plan_code text,
  plan_name text,
  starts_at timestamptz,
  expires_at timestamptz,
  read_only_until timestamptz,
  team_limit integer,
  staff_invite_limit integer
)
language sql
stable
security invoker
set search_path = ''
as $$ select * from private.get_subscription_status(target_organization_id); $$;

create or replace function public.list_pricing_plans()
returns table (
  code text,
  category text,
  name text,
  duration_days integer,
  tournament_limit integer,
  team_limit integer,
  staff_invite_limit integer,
  price_uzs bigint
)
language sql
stable
security invoker
set search_path = ''
as $$ select * from private.list_pricing_plans(); $$;

revoke all on function public.redeem_invite(text, text) from public, anon, authenticated;
revoke all on function public.create_staff_invite(uuid, public.app_role) from public, anon, authenticated;
revoke all on function public.create_captain_invites(uuid, integer) from public, anon, authenticated;
revoke all on function public.regenerate_invite_code(uuid) from public, anon, authenticated;
revoke all on function public.delete_invite(uuid) from public, anon, authenticated;
revoke all on function public.update_staff_invite_role(uuid, public.app_role) from public, anon, authenticated;
revoke all on function public.get_captain_seats() from public, anon, authenticated;
revoke all on function public.save_captain_team(uuid, text, text, text) from public, anon, authenticated;
revoke all on function public.get_subscription_status(uuid) from public, anon, authenticated;
revoke all on function public.list_pricing_plans() from public, anon, authenticated;

grant execute on function public.redeem_invite(text, text) to authenticated;
grant execute on function public.create_staff_invite(uuid, public.app_role) to authenticated;
grant execute on function public.create_captain_invites(uuid, integer) to authenticated;
grant execute on function public.regenerate_invite_code(uuid) to authenticated;
grant execute on function public.delete_invite(uuid) to authenticated;
grant execute on function public.update_staff_invite_role(uuid, public.app_role) to authenticated;
grant execute on function public.get_captain_seats() to authenticated;
grant execute on function public.save_captain_team(uuid, text, text, text) to authenticated;
grant execute on function public.get_subscription_status(uuid) to authenticated;
grant execute on function public.list_pricing_plans() to authenticated;

-- 7. Team crests -------------------------------------------------------------------

-- No SVG (scriptable) in the public bucket; captains may upload their own
-- team's crest; writes need a running subscription.
update storage.buckets
   set allowed_mime_types = array['image/png', 'image/jpeg', 'image/webp']
 where id = 'team-crests';

create or replace function private.can_write_team_crest(object_name text)
returns boolean
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  organization_part uuid;
  team_part uuid;
begin
  if not private.mfa_access_allowed() or object_name is null
    or object_name !~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.(png|jpg|webp)$' then
    return false;
  end if;
  begin
    organization_part := split_part(object_name, '/', 1)::uuid;
    team_part := split_part(split_part(object_name, '/', 2), '.', 1)::uuid;
  exception when invalid_text_representation then
    return false;
  end;
  if private.organization_access(organization_part) <> 'full' then
    return false;
  end if;
  return (
    public.has_organization_role(organization_part, array['admin']::public.app_role[])
    and exists (select 1 from public.teams where id = team_part and organization_id = organization_part)
  ) or exists (
    select 1 from public.invites
    where team_id = team_part
      and organization_id = organization_part
      and kind = 'captain'
      and holder_user_id = (select auth.uid())
  );
end;
$$;
