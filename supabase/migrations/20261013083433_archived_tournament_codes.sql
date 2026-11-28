-- The shared codes of an archived tournament kept working: its viewer code still created
-- viewer seats (and organization memberships) after the tournament was archived, and the
-- old viewers kept holding the organization's 7 viewer seats into the next tournament.
-- Now archiving releases the tournament's viewer seats (end_viewer_membership ends their
-- memberships), and redeem_invite refuses the shared codes of an archived tournament.

create or replace function private.release_archived_tournament_viewers()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.archived_at is null and new.archived_at is not null then
    delete from public.invites where tournament_id = new.id and kind = 'viewer';
  end if;
  return new;
end;
$$;

revoke all on function private.release_archived_tournament_viewers() from public, anon, authenticated;

create trigger tournaments_release_archived_viewers
after update of archived_at on public.tournaments
for each row execute function private.release_archived_tournament_viewers();

create or replace function private.redeem_invite(invite_code text, display_name text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  caller uuid := (select auth.uid());
  caller_is_anonymous boolean := private.is_anonymous_user();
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

    -- An archived tournament is about to be purged: its shared codes no longer let anyone in.
    if competition.archived_at is not null then
      return jsonb_build_object('status', 'tournament_archived');
    end if;

    select * into seat
    from public.invites
    where tournament_id = shared.tournament_id and kind = shared.kind and holder_user_id = caller
    order by team_id is null, created_at
    limit 1;

    if seat.id is null then
      if private.organization_access(shared.organization_id) <> 'full' then
        return jsonb_build_object('status', 'subscription_inactive');
      end if;

      -- Everything that can refuse the new seat is checked before the
      -- caller's current seats are released.
      if shared.kind = 'captain' then
        if competition.status <> 'draft'::public.tournament_status then
          return jsonb_build_object('status', 'registration_closed');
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
      else
        perform 1 from public.organizations where id = shared.organization_id for update;
        select staff_invite_limit into max_seats from private.organization_limits(shared.organization_id);
        -- The caller's own viewer seats are released (deleted) below when anonymous.
        select count(*) into used from public.invites
        where organization_id = shared.organization_id
          and (kind = 'staff' or (kind = 'viewer' and (not caller_is_anonymous or holder_user_id is distinct from caller)));
        if used >= coalesce(max_seats, 0) then
          return jsonb_build_object('status', 'viewer_limit_reached');
        end if;
      end if;

      if caller_is_anonymous then
        perform private.release_invite_seats(caller);
      end if;

      if shared.kind = 'captain' then
        if exists (
          select 1 from public.organization_members
          where user_id = caller and status = 'active'::public.membership_status
        ) then
          return jsonb_build_object('status', 'member_cannot_be_captain');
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
    if caller_is_anonymous then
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
$function$;

-- Tournaments archived before this migration release their viewer seats now.
delete from public.invites as invite
using public.tournaments as tournament
where invite.tournament_id = tournament.id
  and invite.kind = 'viewer'
  and tournament.archived_at is not null;
