-- Archiving a tournament releases its viewer seats and stops its shared codes; active team
-- names and short names are unique regardless of case. Run with the Supabase SQL
-- editor/connector as postgres. All fixtures roll back.
begin;
do $$
declare
  organizer uuid := gen_random_uuid();
  viewer uuid := gen_random_uuid();
  late_viewer uuid := gen_random_uuid();
  org_id uuid;
  cup_id uuid;
  next_cup_id uuid;
  viewer_code text;
  outcome jsonb;
  team_id uuid;
begin
  insert into auth.users (id, email, raw_user_meta_data, is_anonymous)
  values (organizer, organizer::text || '@example.invalid', '{"full_name":"Organizer"}', false),
         (viewer, null, '{}', true), (late_viewer, null, '{}', true);

  perform set_config('request.jwt.claims', jsonb_build_object('sub', organizer, 'role', 'authenticated', 'aal', 'aal1', 'is_anonymous', false)::text, true);
  set local role authenticated;
  org_id := public.create_organization('Archive Codes Liga', 'archive-codes-' || replace(organizer::text, '-', ''));
  reset role;
  perform private.activate_subscription(org_id, 'amateur_30d');
  set local role authenticated;

  insert into public.tournaments (organization_id, name, season, status, created_by)
  values (org_id, 'Old Cup', '2026', 'draft', organizer)
  returning id into cup_id;
  select code into viewer_code from public.tournament_codes where tournament_id = cup_id and kind = 'viewer';

  -- Team names: a case or space variant of an active team is refused; archiving frees it.
  insert into public.teams (organization_id, tournament_id, name, short_name, group_name)
  values (org_id, cup_id, 'Chilonzor FC', 'CHI', 'A guruhi') returning id into team_id;
  begin
    insert into public.teams (organization_id, tournament_id, name, short_name, group_name) values (org_id, cup_id, ' chilonzor fc ', 'CH2', 'A guruhi');
    raise exception 'Case variant of an active team name accepted';
  exception when unique_violation then
    if sqlerrm not like '%teams_active_name_ci_key%' then raise; end if;
  end;
  begin
    insert into public.teams (organization_id, tournament_id, name, short_name, group_name) values (org_id, cup_id, 'Other FC', 'chi', 'A guruhi');
    raise exception 'Case variant of an active short name accepted';
  exception when unique_violation then
    if sqlerrm not like '%teams_active_short_name_ci_key%' then raise; end if;
  end;
  update public.teams set is_active = false where id = team_id;
  insert into public.teams (organization_id, tournament_id, name, short_name, group_name) values (org_id, cup_id, 'chilonzor fc', 'chi', 'A guruhi');

  -- A viewer enters with the shared code and becomes a viewer member.
  perform set_config('request.jwt.claims', jsonb_build_object('sub', viewer, 'role', 'authenticated', 'aal', 'aal1', 'is_anonymous', true)::text, true);
  outcome := public.redeem_invite(viewer_code, 'Kuzatuvchi');
  if outcome ->> 'status' <> 'ok' then raise exception 'Viewer code before archive: %', outcome; end if;

  -- Archiving releases the viewer seat and ends the membership.
  reset role;
  update public.tournaments set status = 'active' where id = cup_id;
  update public.tournaments set archived_at = now() where id = cup_id;
  if exists (select 1 from public.invites where tournament_id = cup_id and kind = 'viewer') then
    raise exception 'Viewer seat of an archived tournament kept';
  end if;
  if exists (select 1 from public.organization_members where organization_id = org_id and user_id = viewer) then
    raise exception 'Viewer membership kept after archive';
  end if;

  -- The archived tournament's shared code no longer lets anyone in.
  set local role authenticated;
  perform set_config('request.jwt.claims', jsonb_build_object('sub', late_viewer, 'role', 'authenticated', 'aal', 'aal1', 'is_anonymous', true)::text, true);
  outcome := public.redeem_invite(viewer_code, 'Kech qolgan');
  if outcome ->> 'status' <> 'tournament_archived' then raise exception 'Archived viewer code: %', outcome; end if;
  if exists (select 1 from public.organization_members where organization_id = org_id and user_id = late_viewer) then
    raise exception 'Archived code created a membership';
  end if;

  -- The next tournament's code works as before.
  perform set_config('request.jwt.claims', jsonb_build_object('sub', organizer, 'role', 'authenticated', 'aal', 'aal1', 'is_anonymous', false)::text, true);
  insert into public.tournaments (organization_id, name, season, status, created_by)
  values (org_id, 'Next Cup', '2026', 'draft', organizer)
  returning id into next_cup_id;
  select code into viewer_code from public.tournament_codes where tournament_id = next_cup_id and kind = 'viewer';
  perform set_config('request.jwt.claims', jsonb_build_object('sub', late_viewer, 'role', 'authenticated', 'aal', 'aal1', 'is_anonymous', true)::text, true);
  outcome := public.redeem_invite(viewer_code, 'Kech qolgan');
  if outcome ->> 'status' <> 'ok' then raise exception 'Next tournament viewer code: %', outcome; end if;

  reset role;
  raise notice 'archived-tournament-codes-regression: ok';
end;
$$;
rollback;
