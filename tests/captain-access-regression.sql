-- Regression coverage for captain read access and release_my_invite_seats.
-- Run as postgres after the captain_schedule_seat_release migration; all
-- fixtures roll back.
begin;

do $$
declare
  organizer_id uuid := gen_random_uuid();
  other_organizer_id uuid := gen_random_uuid();
  captain_id uuid := gen_random_uuid();
  google_captain_id uuid := gen_random_uuid();
  viewer_id uuid := gen_random_uuid();
  org_id uuid := gen_random_uuid();
  other_org_id uuid := gen_random_uuid();
  cup_id uuid := gen_random_uuid();
  other_cup_id uuid := gen_random_uuid();
  foreign_cup_id uuid := gen_random_uuid();
  home_id uuid;
  away_id uuid;
  fixture_match_id uuid;
  viewer_invite_id uuid;
  seen integer;
begin
  insert into auth.users (id, email, raw_user_meta_data)
  select id, id::text || '@example.invalid', '{}'
  from unnest(array[organizer_id, other_organizer_id, captain_id, google_captain_id, viewer_id]) as id;
  insert into public.organizations (id, name, slug) values
    (org_id, 'Captain access regression', 'captain-access-' || org_id::text),
    (other_org_id, 'Other league', 'captain-other-' || other_org_id::text);
  insert into public.organization_members (organization_id, user_id, role, status) values
    (org_id, organizer_id, 'admin', 'active'), (other_org_id, other_organizer_id, 'admin', 'active');
  insert into public.subscriptions (organization_id, plan_code, starts_at, expires_at, team_limit, staff_invite_limit) values
    (org_id, 'amateur_30d', now() - interval '1 day', now() + interval '30 days', 64, 7),
    (other_org_id, 'amateur_30d', now() - interval '1 day', now() + interval '30 days', 64, 7);
  insert into public.tournaments (id, organization_id, name, season, status, created_by) values
    (cup_id, org_id, 'Captain cup', '2026', 'draft', organizer_id),
    (other_cup_id, org_id, 'Other cup', '2026', 'draft', organizer_id),
    (foreign_cup_id, other_org_id, 'Foreign cup', '2026', 'draft', other_organizer_id);
  insert into public.teams (organization_id, tournament_id, name, short_name, group_name)
  values (org_id, cup_id, 'Home Team', 'HOME', 'A') returning id into home_id;
  insert into public.teams (organization_id, tournament_id, name, short_name, group_name)
  values (org_id, cup_id, 'Away Team', 'AWAY', 'A') returning id into away_id;
  insert into public.teams (organization_id, tournament_id, name, short_name, group_name) values
    (org_id, other_cup_id, 'Other Team', 'OTHER', 'A'),
    (other_org_id, foreign_cup_id, 'Foreign Team', 'FOREIGN', 'A');
  insert into public.players (organization_id, tournament_id, team_id, full_name, shirt_number) values
    (org_id, cup_id, home_id, 'Home Player', 10), (org_id, cup_id, away_id, 'Away Player', 10);
  insert into public.matches (organization_id, tournament_id, home_team_id, away_team_id, kickoff_at, status, home_score, away_score, round_number)
  values (org_id, cup_id, home_id, away_id, now(), 'live', 1, 0, 1) returning id into fixture_match_id;
  insert into public.match_events (organization_id, tournament_id, match_id, team_id, player_name, event_type, minute)
  values (org_id, cup_id, fixture_match_id, home_id, 'Home Player', 'goal', 5);

  -- Every team got a personal captain code (teams_create_captain_invite).
  update public.invites set holder_user_id = captain_id, claimed_at = now() where team_id = home_id;
  update public.invites set holder_user_id = google_captain_id, claimed_at = now() where team_id = away_id;
  insert into public.invites (organization_id, tournament_id, kind, role, code, holder_user_id, claimed_at)
  values (org_id, cup_id, 'viewer', 'viewer', private.new_invite_code(), viewer_id, now())
  returning id into viewer_invite_id;
  insert into public.organization_members (organization_id, user_id, role, status)
  values (org_id, viewer_id, 'viewer', 'active');

  -- A captain reads their own tournament, and nothing else.
  perform set_config('request.jwt.claims', jsonb_build_object('sub', captain_id, 'role', 'authenticated', 'aal', 'aal1', 'is_anonymous', true)::text, true);
  set local role authenticated;
  select count(*) into seen from public.tournaments;
  if seen <> 1 then raise exception 'Captain sees % tournaments, expected 1', seen; end if;
  select count(*) into seen from public.teams;
  if seen <> 2 then raise exception 'Captain sees % teams, expected 2', seen; end if;
  select count(*) into seen from public.matches;
  if seen <> 1 then raise exception 'Captain sees % matches, expected 1', seen; end if;
  select count(*) into seen from public.match_events;
  if seen <> 1 then raise exception 'Captain sees % match events, expected 1', seen; end if;
  select count(*) into seen from public.players;
  if seen <> 1 then raise exception 'Captain sees % players, expected only their own team', seen; end if;
  select count(*) into seen from public.organization_members;
  if seen <> 0 then raise exception 'Captain sees organization members'; end if;
  begin
    update public.matches set home_score = 5 where id = fixture_match_id;
    if found then raise exception 'Captain updated a match'; end if;
  exception when insufficient_privilege then null;
  end;

  -- Signing out of a code-only session hands the captain seat back.
  perform public.release_my_invite_seats();
  select count(*) into seen from public.tournaments;
  if seen <> 0 then raise exception 'Released captain still sees the tournament'; end if;
  reset role;
  if exists (select 1 from public.invites where team_id = home_id and holder_user_id is not null) then
    raise exception 'Captain seat was not released';
  end if;
  if not exists (select 1 from public.invites where team_id = home_id) then
    raise exception 'Team captain code was deleted';
  end if;

  -- A viewer seat is deleted, which frees it for the plan's limit.
  perform set_config('request.jwt.claims', jsonb_build_object('sub', viewer_id, 'role', 'authenticated', 'aal', 'aal1', 'is_anonymous', true)::text, true);
  set local role authenticated;
  perform public.release_my_invite_seats();
  reset role;
  if exists (select 1 from public.invites where id = viewer_invite_id)
    or exists (select 1 from public.organization_members where organization_id = org_id and user_id = viewer_id) then
    raise exception 'Viewer seat was not freed';
  end if;

  -- Google accounts keep their seats.
  perform set_config('request.jwt.claims', jsonb_build_object('sub', google_captain_id, 'role', 'authenticated', 'aal', 'aal1', 'is_anonymous', false)::text, true);
  set local role authenticated;
  perform public.release_my_invite_seats();
  reset role;
  if not exists (select 1 from public.invites where team_id = away_id and holder_user_id = google_captain_id) then
    raise exception 'Google captain seat was released';
  end if;
  perform set_config('request.jwt.claims', '{}', true);
end;
$$;

rollback;
select 'Captain access regression passed.' as result;
