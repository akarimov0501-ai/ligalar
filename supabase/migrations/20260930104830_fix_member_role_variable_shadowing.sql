-- update_organization_member and remove_organization_member declared a
-- PL/pgSQL variable named `current_role`. CURRENT_ROLE is an SQL keyword that
-- returns the session role (type `name`), so `current_role = 'admin'::app_role`
-- never read the variable and failed with "operator does not exist:
-- name = public.app_role". Every role/status change and every member removal
-- from the members screen errored. Only the variable names change here.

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
  existing_role public.app_role;
  existing_status public.membership_status;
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
    into existing_role, existing_status
  from public.organization_members as membership
  where membership.organization_id = target_organization_id
    and membership.user_id = resolved_user_id
  for update;

  if not found then
    raise exception using
      errcode = '22023',
      message = 'member_not_found';
  end if;

  if existing_role = 'admin'::public.app_role
    and existing_status = 'active'::public.membership_status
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
  existing_role public.app_role;
  existing_status public.membership_status;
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
    into existing_role, existing_status
  from public.organization_members as membership
  where membership.organization_id = target_organization_id
    and membership.user_id = resolved_user_id
  for update;

  if not found then
    raise exception using
      errcode = '22023',
      message = 'member_not_found';
  end if;

  if existing_role = 'admin'::public.app_role
    and existing_status = 'active'::public.membership_status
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
