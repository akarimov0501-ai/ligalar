-- Shared tournament codes: one captain code (each captain creates and manages
-- their own team) and one viewer code (read-only, limited by the plan's extra
-- seats). Run with the Supabase SQL editor/connector as postgres. All fixtures
-- roll back.
begin;
do $$
declare
  organizer uuid := gen_random_uuid();
  captain_a uuid := gen_random_uuid();
  captain_b uuid := gen_random_uuid();
  viewer_a uuid := gen_random_uuid();
  viewer_extra uuid[] := array[gen_random_uuid(), gen_random_uuid(), gen_random_uuid(), gen_random_uuid(), gen_random_uuid(), gen_random_uuid(), gen_random_uuid()];
  org_id uuid;
  cup_id uuid;
  captain_code text;
  viewer_code text;
  old_viewer_code text;
  outcome jsonb;
  seat_id uuid;
  team_id uuid;
  i integer;
begin
  insert into auth.users (id, email, raw_user_meta_data, is_anonymous)
  values (organizer, organizer::text || '@example.invalid', '{"full_name":"Organizer"}', false),
         (captain_a, null, '{}', true), (captain_b, null, '{}', true), (viewer_a, null, '{}', true);
  insert into auth.users (id, is_anonymous) select unnest(viewer_extra), true;

  perform set_config('request.jwt.claims', jsonb_build_object('sub', organizer, 'role', 'authenticated', 'aal', 'aal1', 'is_anonymous', false)::text, true);
  set local role authenticated;
  org_id := public.create_organization('Codes Liga', 'codes-' || replace(organizer::text, '-', ''));
  reset role;
  perform private.activate_subscription(org_id, 'amateur_7d');
  set local role authenticated;

  insert into public.tournaments (organization_id, name, season, status, created_by)
  values (org_id, 'Codes Cup', '2026', 'draft', organizer)
  returning id into cup_id;

  -- Both codes exist right after creation and only the organizer sees them.
  select code into captain_code from public.tournament_codes where tournament_id = cup_id and kind = 'captain';
  select code into viewer_code from public.tournament_codes where tournament_id = cup_id and kind = 'viewer';
  if captain_code is null or viewer_code is null then raise exception 'Tournament codes missing'; end if;

  -- Captains: each gets their own seat and creates their own team.
  perform set_config('request.jwt.claims', jsonb_build_object('sub', captain_a, 'role', 'authenticated', 'aal', 'aal1', 'is_anonymous', true)::text, true);
  if exists (select 1 from public.tournament_codes) then raise exception 'Captain sees tournament codes'; end if;
  outcome := public.redeem_invite(captain_code, 'Sardor A');
  if outcome ->> 'status' <> 'ok' or outcome ->> 'kind' <> 'captain' then raise exception 'Captain code: %', outcome; end if;
  seat_id := (select invite_id from public.get_captain_seats() limit 1);
  team_id := public.save_captain_team(seat_id, 'Lions', 'LIO');
  -- Entering the shared code again returns the same seat.
  outcome := public.redeem_invite(captain_code, 'Sardor A');
  if (outcome ->> 'team_id')::uuid is distinct from team_id then raise exception 'Re-entry created a new seat: %', outcome; end if;
  insert into public.players (organization_id, tournament_id, team_id, full_name) values (org_id, cup_id, team_id, 'Player One');
  begin
    update public.tournaments set name = 'Hacked' where id = cup_id;
    if found then raise exception 'Captain edited the tournament'; end if;
  end;

  perform set_config('request.jwt.claims', jsonb_build_object('sub', captain_b, 'role', 'authenticated', 'aal', 'aal1', 'is_anonymous', true)::text, true);
  outcome := public.redeem_invite(captain_code, 'Sardor B');
  if outcome ->> 'status' <> 'ok' then raise exception 'Second captain: %', outcome; end if;
  perform public.save_captain_team((select invite_id from public.get_captain_seats() limit 1), 'Tigers', 'TIG');
  if (select count(*) from public.get_captain_seats()) <> 1 then raise exception 'Captain B sees other seats'; end if;
  begin
    insert into public.players (organization_id, tournament_id, team_id, full_name) values (org_id, cup_id, team_id, 'Intruder');
    raise exception 'Captain B wrote to team A';
  exception when insufficient_privilege then null;
  end;

  -- Viewers: read-only membership.
  perform set_config('request.jwt.claims', jsonb_build_object('sub', viewer_a, 'role', 'authenticated', 'aal', 'aal1', 'is_anonymous', true)::text, true);
  outcome := public.redeem_invite(viewer_code, 'Kuzatuvchi');
  if outcome ->> 'status' <> 'ok' or outcome ->> 'kind' <> 'viewer' then raise exception 'Viewer code: %', outcome; end if;
  if (select role from public.organization_members where user_id = viewer_a) <> 'viewer' then raise exception 'Viewer role missing'; end if;
  if (select count(*) from public.teams where tournament_id = cup_id) <> 2 then raise exception 'Viewer cannot read teams'; end if;
  update public.teams set name = 'Hacked' where tournament_id = cup_id;
  if found then raise exception 'Viewer edited a team'; end if;
  begin
    insert into public.teams (organization_id, tournament_id, name, short_name, group_name) values (org_id, cup_id, 'V', 'V', 'A guruhi');
    raise exception 'Viewer inserted a team';
  exception when insufficient_privilege then null;
  end;
  if exists (select 1 from public.tournament_codes) then raise exception 'Viewer sees tournament codes'; end if;

  -- The plan's 7 extra seats: viewer_a plus six more fit, the eighth does not.
  for i in 1..7 loop
    perform set_config('request.jwt.claims', jsonb_build_object('sub', viewer_extra[i], 'role', 'authenticated', 'aal', 'aal1', 'is_anonymous', true)::text, true);
    outcome := public.redeem_invite(viewer_code, 'Viewer ' || i);
    if i < 7 and outcome ->> 'status' <> 'ok' then raise exception 'Viewer % rejected: %', i, outcome; end if;
    if i = 7 and outcome ->> 'status' <> 'viewer_limit_reached' then raise exception 'Viewer limit not enforced: %', outcome; end if;
  end loop;

  -- A refused code does not cost a captain their seat.
  perform set_config('request.jwt.claims', jsonb_build_object('sub', captain_b, 'role', 'authenticated', 'aal', 'aal1', 'is_anonymous', true)::text, true);
  if public.redeem_invite(viewer_code) ->> 'status' <> 'viewer_limit_reached' then raise exception 'Full viewer code accepted'; end if;
  if (select count(*) from public.get_captain_seats()) <> 1 then raise exception 'Refused viewer code released the captain seat'; end if;
  -- An existing viewer re-entering the full code keeps their seat.
  perform set_config('request.jwt.claims', jsonb_build_object('sub', viewer_extra[1], 'role', 'authenticated', 'aal', 'aal1', 'is_anonymous', true)::text, true);
  if public.redeem_invite(viewer_code) ->> 'status' <> 'ok' then raise exception 'Existing viewer refused'; end if;

  -- The organizer frees a seat: the membership goes with it.
  perform set_config('request.jwt.claims', jsonb_build_object('sub', organizer, 'role', 'authenticated', 'aal', 'aal1', 'is_anonymous', false)::text, true);
  perform public.delete_invite((select id from public.invites where kind = 'viewer' and holder_user_id = viewer_a));
  if exists (select 1 from public.organization_members where user_id = viewer_a) then raise exception 'Viewer membership survived seat deletion'; end if;

  -- A regenerated code stops working; existing seats stay.
  old_viewer_code := viewer_code;
  viewer_code := (public.regenerate_tournament_code(cup_id, 'viewer')).code;
  if viewer_code = old_viewer_code then raise exception 'Code not regenerated'; end if;
  perform set_config('request.jwt.claims', jsonb_build_object('sub', viewer_a, 'role', 'authenticated', 'aal', 'aal1', 'is_anonymous', true)::text, true);
  if public.redeem_invite(old_viewer_code) ->> 'status' <> 'not_found' then raise exception 'Old viewer code still works'; end if;
  if public.redeem_invite(viewer_code) ->> 'status' <> 'ok' then raise exception 'New viewer code rejected'; end if;

  -- Once the tournament starts, the captain code no longer creates seats.
  perform set_config('request.jwt.claims', jsonb_build_object('sub', organizer, 'role', 'authenticated', 'aal', 'aal1', 'is_anonymous', false)::text, true);
  update public.tournaments set status = 'active' where id = cup_id;
  perform set_config('request.jwt.claims', jsonb_build_object('sub', viewer_extra[7], 'role', 'authenticated', 'aal', 'aal1', 'is_anonymous', true)::text, true);
  if public.redeem_invite(captain_code) ->> 'status' <> 'registration_closed' then raise exception 'Captain code open after start'; end if;

  -- Read-only window: new seats are refused with the subscription message.
  reset role;
  update public.subscriptions set starts_at = now() - interval '10 days', expires_at = now() - interval '1 day' where organization_id = org_id;
  set local role authenticated;
  if public.redeem_invite(viewer_code) ->> 'status' <> 'subscription_inactive' then raise exception 'Read-only window gave a new viewer seat'; end if;

  -- Purging the tournament (a job, no user) ends viewer memberships.
  reset role;
  perform set_config('request.jwt.claims', '{}', true);
  delete from public.tournaments where id = cup_id;
  if exists (select 1 from public.organization_members where organization_id = org_id and role = 'viewer') then
    raise exception 'Viewer memberships survived the tournament';
  end if;
end;
$$;
rollback;
