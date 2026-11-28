-- One-time 2-day extension of amateur plans. Run with the Supabase SQL
-- editor/connector as postgres after applying the subscription_extension
-- migration. All fixtures roll back.
begin;
do $$
declare
  organizer uuid := gen_random_uuid();
  late_organizer uuid := gen_random_uuid();
  stadium_organizer uuid := gen_random_uuid();
  renewed_organizer uuid := gen_random_uuid();
  stranger uuid := gen_random_uuid();
  org_id uuid := gen_random_uuid();
  late_org_id uuid := gen_random_uuid();
  stadium_org_id uuid := gen_random_uuid();
  renewed_org_id uuid := gen_random_uuid();
  cup_id uuid;
  plan public.subscriptions%rowtype;
  extended public.subscriptions%rowtype;
  status record;
begin
  insert into auth.users (id, email, raw_user_meta_data, is_anonymous)
  select id, id::text || '@example.invalid', '{}', false
  from unnest(array[organizer, late_organizer, stadium_organizer, renewed_organizer, stranger]) as id;
  insert into public.organizations (id, name, slug)
  select id, 'Extension fixture', 'extension-' || id::text
  from unnest(array[org_id, late_org_id, stadium_org_id, renewed_org_id]) as id;
  insert into public.organization_members (organization_id, user_id, role, status)
  values (org_id, organizer, 'admin', 'active'), (late_org_id, late_organizer, 'admin', 'active'),
    (stadium_org_id, stadium_organizer, 'admin', 'active'), (renewed_org_id, renewed_organizer, 'admin', 'active');

  -- An amateur plan in its last day.
  plan := private.activate_subscription(org_id, 'amateur_7d', 'manual', null, null, now() - interval '6 days 12 hours', now() + interval '12 hours');

  perform set_config('request.jwt.claims', jsonb_build_object('sub', organizer, 'role', 'authenticated', 'aal', 'aal1', 'is_anonymous', false)::text, true);
  set local role authenticated;

  -- Without an active tournament there is nothing to finish.
  select * into status from public.get_subscription_status(org_id);
  if status.extension_available then
    raise exception 'Extension offered without an active tournament';
  end if;
  begin
    perform public.extend_subscription(org_id);
    raise exception 'Extended without an active tournament';
  exception when invalid_parameter_value then
    if sqlerrm <> 'subscription_extension_not_available' then raise; end if;
  end;

  insert into public.tournaments (organization_id, name, season, status, created_by)
  values (org_id, 'Late cup', '2026', 'draft', organizer)
  returning id into cup_id;
  update public.tournaments set status = 'active' where id = cup_id;

  select * into status from public.get_subscription_status(org_id);
  if not status.extension_available then
    raise exception 'Extension not offered in the last day with an active tournament';
  end if;

  -- Only the organizer extends.
  perform set_config('request.jwt.claims', jsonb_build_object('sub', stranger, 'role', 'authenticated', 'aal', 'aal1', 'is_anonymous', false)::text, true);
  begin
    perform public.extend_subscription(org_id);
    raise exception 'A stranger extended the subscription';
  exception when insufficient_privilege then
    if sqlerrm <> 'extension_requires_organizer' then raise; end if;
  end;

  -- Two more days after the plan's end, once.
  perform set_config('request.jwt.claims', jsonb_build_object('sub', organizer, 'role', 'authenticated', 'aal', 'aal1', 'is_anonymous', false)::text, true);
  extended := public.extend_subscription(org_id);
  if extended.id <> plan.id or extended.expires_at <> plan.expires_at + interval '2 days' or extended.extended_at is null then
    raise exception 'Extension is wrong: % -> %', plan.expires_at, extended.expires_at;
  end if;
  select * into status from public.get_subscription_status(org_id);
  if status.extension_available or status.expires_at <> extended.expires_at then
    raise exception 'Status after extension is wrong';
  end if;
  begin
    perform public.extend_subscription(org_id);
    raise exception 'Extended twice';
  exception when invalid_parameter_value then
    if sqlerrm <> 'subscription_extension_not_available' then raise; end if;
  end;
  reset role;
  perform set_config('request.jwt.claims', '{}', true);

  -- During the read-only window the two days count from the moment of extending.
  perform private.activate_subscription(late_org_id, 'amateur_15d', 'manual', null, null, now() - interval '16 days', now() - interval '1 day');
  insert into public.tournaments (organization_id, name, season, status, created_by)
  values (late_org_id, 'Read-only cup', '2026', 'active', late_organizer);
  if private.organization_access(late_org_id) <> 'read_only' then
    raise exception 'Fixture is not read-only';
  end if;
  perform set_config('request.jwt.claims', jsonb_build_object('sub', late_organizer, 'role', 'authenticated', 'aal', 'aal1', 'is_anonymous', false)::text, true);
  set local role authenticated;
  extended := public.extend_subscription(late_org_id);
  if extended.expires_at <> now() + interval '2 days' then
    raise exception 'Read-only extension did not give two days from now: %', extended.expires_at;
  end if;
  reset role;
  perform set_config('request.jwt.claims', '{}', true);
  if private.organization_access(late_org_id) <> 'full' then
    raise exception 'Extension did not restore full access';
  end if;

  -- Stadium packages have no extension.
  perform private.activate_subscription(stadium_org_id, 'stadium_10', 'manual', null, null, now() - interval '29 days', now() + interval '12 hours');
  insert into public.tournaments (organization_id, name, season, status, created_by)
  values (stadium_org_id, 'Stadium cup', '2026', 'active', stadium_organizer);
  perform set_config('request.jwt.claims', jsonb_build_object('sub', stadium_organizer, 'role', 'authenticated', 'aal', 'aal1', 'is_anonymous', false)::text, true);
  set local role authenticated;
  select * into status from public.get_subscription_status(stadium_org_id);
  if status.extension_available then
    raise exception 'Stadium package offered the extension';
  end if;
  reset role;
  perform set_config('request.jwt.claims', '{}', true);

  -- A queued renewal keeps access, so the running plan is not extended.
  perform private.activate_subscription(renewed_org_id, 'amateur_7d', 'manual', null, null, now() - interval '6 days 12 hours', now() + interval '12 hours');
  perform private.activate_subscription(renewed_org_id, 'amateur_7d');
  insert into public.tournaments (organization_id, name, season, status, created_by)
  values (renewed_org_id, 'Renewed cup', '2026', 'active', renewed_organizer);
  if private.extendable_subscription(renewed_org_id) is not null then
    raise exception 'Extension offered although a renewal follows';
  end if;

end;
$$;
rollback;
