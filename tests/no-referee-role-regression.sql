-- No membership or staff seat can take the unused referee role. Run with the Supabase SQL
-- editor/connector as postgres. All fixtures roll back.
begin;
do $$
declare
  organizer uuid := gen_random_uuid();
  referee uuid := gen_random_uuid();
  org_id uuid;
begin
  insert into auth.users (id, email, raw_user_meta_data, is_anonymous)
  values (organizer, organizer::text || '@example.invalid', '{"full_name":"Organizer"}', false),
         (referee, null, '{}', true);

  perform set_config('request.jwt.claims', jsonb_build_object('sub', organizer, 'role', 'authenticated', 'aal', 'aal1', 'is_anonymous', false)::text, true);
  set local role authenticated;
  org_id := public.create_organization('No Referee Liga', 'no-referee-' || replace(organizer::text, '-', ''));
  reset role;

  begin
    insert into public.organization_members (organization_id, user_id, role, status)
    values (org_id, referee, 'referee', 'active');
    raise exception 'a referee membership was accepted';
  exception when check_violation then null;
  end;

  begin
    insert into public.invites (organization_id, kind, role, code)
    values (org_id, 'staff', 'referee', private.new_invite_code());
    raise exception 'a referee seat was accepted';
  exception when check_violation then null;
  end;

  -- Admin seats and members still work.
  insert into public.invites (organization_id, kind, role, code)
  values (org_id, 'staff', 'admin', private.new_invite_code());

  raise notice 'no-referee-role regression passed';
end;
$$;
rollback;
