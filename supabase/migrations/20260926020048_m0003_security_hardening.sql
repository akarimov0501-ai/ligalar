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
    );
$$;

create or replace function public.create_organization(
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

revoke all privileges on function public.can_view_profile(uuid) from public, anon;
revoke all privileges on function public.create_organization(text, text) from public, anon;
grant execute on function public.can_view_profile(uuid) to authenticated, service_role;
grant execute on function public.create_organization(text, text) to authenticated, service_role;

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename in ('matches', 'match_events', 'teams', 'tournaments') group by pubname having count(*) = 4) then
      raise exception 'supabase_realtime publication is missing required application tables';
    end if;
  end if;
end;
$$;
