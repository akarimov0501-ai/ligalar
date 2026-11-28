-- Deactivating a subscription from /admin. Run with the Supabase SQL
-- editor/connector as postgres. All fixtures roll back.
begin;
do $$
declare
  organizer uuid := gen_random_uuid();
  grace_organizer uuid := gen_random_uuid();
  owner uuid := gen_random_uuid();
  org_id uuid;
  grace_org_id uuid;
  revoked integer;
  status_row record;
  renewed public.subscriptions%rowtype;
begin
  insert into auth.users (id, email, raw_user_meta_data, is_anonymous)
  values
    (organizer, organizer::text || '@example.invalid', '{"full_name":"Organizer"}', false),
    (grace_organizer, grace_organizer::text || '@example.invalid', '{"full_name":"Grace Organizer"}', false),
    (owner, owner::text || '@example.invalid', '{"full_name":"Owner"}', false);
  insert into private.platform_admins (user_id) values (owner);

  perform set_config('request.jwt.claims', jsonb_build_object('sub', organizer, 'role', 'authenticated', 'aal', 'aal1', 'is_anonymous', false)::text, true);
  set local role authenticated;
  org_id := public.create_organization('Revoke Liga', 'revoke-' || replace(organizer::text, '-', ''));
  perform set_config('request.jwt.claims', jsonb_build_object('sub', grace_organizer, 'role', 'authenticated', 'aal', 'aal1', 'is_anonymous', false)::text, true);
  grace_org_id := public.create_organization('Grace Liga', 'grace-' || replace(grace_organizer::text, '-', ''));
  reset role;

  -- A running subscription plus a queued renewal; another league in its read-only days.
  perform private.activate_subscription(org_id, 'amateur_7d');
  perform private.activate_subscription(org_id, 'amateur_15d');
  perform private.activate_subscription(grace_org_id, 'amateur_7d', 'manual', null, null, now() - interval '8 days', now() - interval '1 day');
  if private.organization_access(org_id) <> 'full' or private.organization_access(grace_org_id) <> 'read_only' then
    raise exception 'Fixture access is wrong';
  end if;

  -- Only platform admins deactivate.
  perform set_config('request.jwt.claims', jsonb_build_object('sub', organizer, 'role', 'authenticated', 'aal', 'aal1', 'is_anonymous', false)::text, true);
  set local role authenticated;
  begin
    perform public.admin_deactivate_subscription(org_id, null);
    raise exception 'Organizer deactivated a subscription';
  exception when others then
    if sqlerrm not like '%platform_admin_required%' then raise; end if;
  end;

  -- Deactivation revokes the running and queued periods; access is gone at once.
  perform set_config('request.jwt.claims', jsonb_build_object('sub', owner, 'role', 'authenticated', 'aal', 'aal1', 'is_anonymous', false)::text, true);
  revoked := public.admin_deactivate_subscription(org_id, '  Xato faollashtirilgan  ');
  if revoked <> 2 then raise exception 'Revoked % subscriptions instead of 2', revoked; end if;
  if exists (
    select 1 from public.admin_list_organizations() as listed
    where listed.organization_id = org_id and (listed.access <> 'none' or listed.plan_name is not null)
  ) then
    raise exception 'Admin overview still shows the revoked subscription';
  end if;
  begin
    perform public.admin_deactivate_subscription(org_id, null);
    raise exception 'Deactivated twice';
  exception when others then
    if sqlerrm not like '%no_active_subscription%' then raise; end if;
  end;
  if public.admin_deactivate_subscription(grace_org_id, null) <> 1 then
    raise exception 'Read-only subscription was not revoked';
  end if;

  -- The organizer sees no subscription and cannot write.
  perform set_config('request.jwt.claims', jsonb_build_object('sub', organizer, 'role', 'authenticated', 'aal', 'aal1', 'is_anonymous', false)::text, true);
  select * into status_row from public.get_subscription_status(org_id);
  if status_row.access <> 'none' or status_row.plan_code is not null then
    raise exception 'Revoked subscription still reported: %', status_row.access;
  end if;
  perform set_config('request.jwt.claims', jsonb_build_object('sub', grace_organizer, 'role', 'authenticated', 'aal', 'aal1', 'is_anonymous', false)::text, true);
  select * into status_row from public.get_subscription_status(grace_org_id);
  perform set_config('request.jwt.claims', jsonb_build_object('sub', organizer, 'role', 'authenticated', 'aal', 'aal1', 'is_anonymous', false)::text, true);
  if status_row.access <> 'none' then raise exception 'Revoked read-only league still has access'; end if;
  begin
    insert into public.tournaments (organization_id, name, season, status, created_by)
    values (org_id, 'Revoked Cup', '2026', 'draft', organizer);
    raise exception 'Tournament created after deactivation';
  exception when others then
    if sqlerrm not like '%subscription_required%' then raise; end if;
  end;

  -- A new activation starts now, not after the revoked periods.
  perform set_config('request.jwt.claims', jsonb_build_object('sub', owner, 'role', 'authenticated', 'aal', 'aal1', 'is_anonymous', false)::text, true);
  renewed := public.admin_activate_subscription(org_id, 'amateur_7d', null);
  if renewed.starts_at > now() + interval '1 minute' then
    raise exception 'Reactivation was queued behind revoked subscriptions';
  end if;

  reset role;
  if private.organization_access(org_id) <> 'full' then raise exception 'Reactivation did not restore access'; end if;
  if (
    select count(*) from public.subscriptions
    where organization_id = org_id and revoked_by = owner and revoke_reason = 'Xato faollashtirilgan'
  ) <> 2 then
    raise exception 'Revocation audit columns are wrong';
  end if;
end;
$$;
rollback;
