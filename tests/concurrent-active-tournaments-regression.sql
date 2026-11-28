-- A plan's open tournaments can all be active at once: amateur_30d runs 2, a third is
-- refused; amateur_7d runs 1; a stadium package runs several. Run with the Supabase SQL
-- editor/connector as postgres. All fixtures roll back.
begin;
do $$
declare
  organizer uuid := gen_random_uuid();
  org_id uuid;
  first_id uuid;
  second_id uuid;
begin
  insert into auth.users (id, email, raw_user_meta_data, is_anonymous)
  values (organizer, organizer::text || '@example.invalid', '{"full_name":"Organizer"}', false);

  perform set_config('request.jwt.claims', jsonb_build_object('sub', organizer, 'role', 'authenticated', 'aal', 'aal1', 'is_anonymous', false)::text, true);
  set local role authenticated;
  org_id := public.create_organization('Concurrent Liga', 'concurrent-' || replace(organizer::text, '-', ''));
  reset role;
  perform private.activate_subscription(org_id, 'amateur_30d');
  set local role authenticated;

  insert into public.tournaments (organization_id, name, season, status, created_by)
  values (org_id, 'Cup One', '2026', 'active', organizer) returning id into first_id;
  insert into public.tournaments (organization_id, name, season, status, created_by)
  values (org_id, 'Cup Two', '2026', 'draft', organizer) returning id into second_id;
  update public.tournaments set status = 'active' where id = second_id;

  if (select count(*) from public.tournaments where organization_id = org_id and status = 'active') <> 2 then
    raise exception 'amateur_30d should run 2 active tournaments';
  end if;

  begin
    insert into public.tournaments (organization_id, name, season, status, created_by)
    values (org_id, 'Cup Three', '2026', 'active', organizer);
    raise exception 'a third open tournament was accepted on amateur_30d';
  exception when check_violation then
    if sqlerrm <> 'unfinished_tournament_limit' then raise; end if;
  end;
  reset role;

  -- A stadium package counts tournaments created, not open ones.
  update public.subscriptions set revoked_at = now() where organization_id = org_id;
  perform private.activate_subscription(org_id, 'stadium_10', 'manual', null, null, now(), now() + interval '365 days');
  set local role authenticated;
  insert into public.tournaments (organization_id, name, season, status, created_by)
  values (org_id, 'Stadium A', '2026', 'active', organizer), (org_id, 'Stadium B', '2026', 'active', organizer);
  if (select count(*) from public.tournaments where organization_id = org_id and status = 'active') <> 4 then
    raise exception 'a stadium package should run several active tournaments';
  end if;
  reset role;

  raise notice 'concurrent-active-tournaments regression passed';
end;
$$;
rollback;
