-- Regression coverage for delete_match_event and the completed-tournament lock
-- on match_events. Run as postgres after the match_event_delete migration;
-- all fixtures roll back.
begin;

do $$
declare
  admin_id uuid := gen_random_uuid();
  stranger_id uuid := gen_random_uuid();
  org_id uuid := gen_random_uuid();
  cup_id uuid := gen_random_uuid();
  home_id uuid;
  away_id uuid;
  fixture_match_id uuid;
  home_goal public.match_events%rowtype;
  away_goal public.match_events%rowtype;
  card public.match_events%rowtype;
  stored_match public.matches%rowtype;
begin
  insert into auth.users (id, email, raw_user_meta_data)
  values (admin_id, admin_id::text || '@example.invalid', '{}'),
    (stranger_id, stranger_id::text || '@example.invalid', '{}');
  insert into public.organizations (id, name, slug)
  values (org_id, 'Event delete regression', 'event-delete-' || org_id::text);
  insert into public.organization_members (organization_id, user_id, role, status)
  values (org_id, admin_id, 'admin', 'active');
  insert into public.subscriptions (organization_id, plan_code, starts_at, expires_at, team_limit, staff_invite_limit)
  values (org_id, 'amateur_30d', now() - interval '1 day', now() + interval '30 days', 64, 7);
  insert into public.tournaments (id, organization_id, name, season, status, created_by)
  values (cup_id, org_id, 'Event delete cup', '2026', 'draft', admin_id);
  insert into public.teams (organization_id, tournament_id, name, short_name, group_name)
  values (org_id, cup_id, 'Home Team', 'HOME', 'A') returning id into home_id;
  insert into public.teams (organization_id, tournament_id, name, short_name, group_name)
  values (org_id, cup_id, 'Away Team', 'AWAY', 'A') returning id into away_id;
  insert into public.matches (organization_id, tournament_id, home_team_id, away_team_id, kickoff_at, status, home_score, away_score, round_number)
  values (org_id, cup_id, home_id, away_id, now(), 'scheduled', 0, 0, 1) returning id into fixture_match_id;
  update public.tournaments set status = 'active' where id = cup_id;

  perform set_config('request.jwt.claims', jsonb_build_object('sub', admin_id, 'role', 'authenticated', 'aal', 'aal1')::text, true);
  set local role authenticated;

  home_goal := public.record_match_event(fixture_match_id, home_id, 'goal', 'Wrong Scorer', 10, null);
  away_goal := public.record_match_event(fixture_match_id, away_id, 'goal', 'Away Scorer', 20, null);
  card := public.record_match_event(fixture_match_id, away_id, 'yellow_card', 'Away Defender', 30, null);

  -- Removing a goal from an open match lowers the score again.
  perform public.delete_match_event(home_goal.id);
  select * into stored_match from public.matches where id = fixture_match_id;
  if stored_match.home_score <> 0 or stored_match.away_score <> 1 or stored_match.status <> 'live' then
    raise exception 'Deleting a goal did not lower the score: % : % (%)', stored_match.home_score, stored_match.away_score, stored_match.status;
  end if;

  -- Removing a card leaves the score alone.
  perform public.delete_match_event(card.id);
  select * into stored_match from public.matches where id = fixture_match_id;
  if stored_match.home_score <> 0 or stored_match.away_score <> 1 then
    raise exception 'Deleting a card changed the score';
  end if;

  begin
    perform public.delete_match_event(card.id);
    raise exception 'A deleted event was deleted again';
  exception when no_data_found then null;
  end;
  reset role;

  -- Someone outside the organization cannot remove events.
  perform set_config('request.jwt.claims', jsonb_build_object('sub', stranger_id, 'role', 'authenticated', 'aal', 'aal1')::text, true);
  set local role authenticated;
  begin
    perform public.delete_match_event(away_goal.id);
    raise exception 'A stranger deleted a match event';
  exception when insufficient_privilege then null;
  end;
  reset role;
  perform set_config('request.jwt.claims', '{}', true);
end;
$$;

do $$
declare
  admin_id uuid := gen_random_uuid();
  org_id uuid := gen_random_uuid();
  cup_id uuid := gen_random_uuid();
  home_id uuid;
  away_id uuid;
  fixture_match_id uuid;
  away_goal public.match_events%rowtype;
  spare_goal public.match_events%rowtype;
  stored_match public.matches%rowtype;
begin
  insert into auth.users (id, email, raw_user_meta_data)
  values (admin_id, admin_id::text || '@example.invalid', '{}');
  insert into public.organizations (id, name, slug)
  values (org_id, 'Event delete lock regression', 'event-lock-' || org_id::text);
  insert into public.organization_members (organization_id, user_id, role, status)
  values (org_id, admin_id, 'admin', 'active');
  insert into public.subscriptions (organization_id, plan_code, starts_at, expires_at, team_limit, staff_invite_limit)
  values (org_id, 'amateur_30d', now() - interval '1 day', now() + interval '30 days', 64, 7);
  insert into public.tournaments (id, organization_id, name, season, status, created_by)
  values (cup_id, org_id, 'Event lock cup', '2026', 'draft', admin_id);
  insert into public.teams (organization_id, tournament_id, name, short_name, group_name)
  values (org_id, cup_id, 'Home Team', 'HOME', 'A') returning id into home_id;
  insert into public.teams (organization_id, tournament_id, name, short_name, group_name)
  values (org_id, cup_id, 'Away Team', 'AWAY', 'A') returning id into away_id;
  insert into public.matches (organization_id, tournament_id, home_team_id, away_team_id, kickoff_at, status, home_score, away_score, round_number)
  values (org_id, cup_id, home_id, away_id, now(), 'scheduled', 0, 0, 1) returning id into fixture_match_id;
  update public.tournaments set status = 'active' where id = cup_id;

  perform set_config('request.jwt.claims', jsonb_build_object('sub', admin_id, 'role', 'authenticated', 'aal', 'aal1')::text, true);
  set local role authenticated;
  away_goal := public.record_match_event(fixture_match_id, away_id, 'goal', 'Away Scorer', 20, null);
  spare_goal := public.record_match_event(fixture_match_id, home_id, 'goal', 'Home Scorer', 40, null);

  -- The organizer enters the final result, then fixes the protocol.
  update public.matches set home_score = 2, away_score = 1, status = 'completed', minute = null where id = fixture_match_id;
  perform public.delete_match_event(away_goal.id);
  select * into stored_match from public.matches where id = fixture_match_id;
  if stored_match.home_score <> 2 or stored_match.away_score <> 1 or stored_match.status <> 'completed' then
    raise exception 'Deleting an event changed a completed result';
  end if;
  reset role;

  -- After the tournament is completed its protocol is locked, also for direct writes.
  update public.tournaments set status = 'completed' where id = cup_id;
  perform set_config('request.jwt.claims', jsonb_build_object('sub', admin_id, 'role', 'authenticated', 'aal', 'aal1')::text, true);
  set local role authenticated;
  begin
    perform public.delete_match_event(spare_goal.id);
    raise exception 'An event of a completed tournament was deleted';
  exception when check_violation then null;
  end;
  begin
    insert into public.match_events (organization_id, tournament_id, match_id, team_id, player_name, event_type, minute)
    values (org_id, cup_id, fixture_match_id, home_id, 'Late Scorer', 'goal', 90);
    raise exception 'An event was added to a completed tournament';
  exception when check_violation then null;
  end;
  reset role;
  perform set_config('request.jwt.claims', '{}', true);
end;
$$;

rollback;
select 'Match event delete regression passed.' as result;
