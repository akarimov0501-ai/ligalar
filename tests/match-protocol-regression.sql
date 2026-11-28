-- Regression coverage for the tournament team lock and match protocol RPC.
begin;

do $$
declare
  admin_id uuid := gen_random_uuid();
  org_id uuid := gen_random_uuid();
  cup_id uuid := gen_random_uuid();
  home_id uuid;
  away_id uuid;
  fixture_match_id uuid;
  stored_match public.matches%rowtype;
begin
  insert into auth.users (id, email, raw_user_meta_data)
  values (admin_id, admin_id::text || '@example.invalid', '{}');

  insert into public.organizations (id, name, slug)
  values (org_id, 'Match protocol regression', 'match-protocol-' || org_id::text);

  insert into public.organization_members (organization_id, user_id, role, status)
  values (org_id, admin_id, 'admin', 'active');

  -- Writes need a running subscription (20261004135913_invite_codes_and_subscriptions).
  insert into public.subscriptions (organization_id, plan_code, starts_at, expires_at, team_limit, staff_invite_limit)
  values (org_id, 'amateur_30d', now() - interval '1 day', now() + interval '30 days', 64, 7);

  insert into public.tournaments (id, organization_id, name, season, status, created_by)
  values (cup_id, org_id, 'Protocol Cup', '2026', 'draft', admin_id);

  insert into public.teams (organization_id, tournament_id, name, short_name, group_name)
  values (org_id, cup_id, 'Home Team', 'HOME', 'A')
  returning id into home_id;

  insert into public.teams (organization_id, tournament_id, name, short_name, group_name)
  values (org_id, cup_id, 'Away Team', 'AWAY', 'A')
  returning id into away_id;

  insert into public.matches (
    organization_id, tournament_id, home_team_id, away_team_id,
    kickoff_at, status, home_score, away_score, round_number
  ) values (
    org_id, cup_id, home_id, away_id,
    now(), 'scheduled', 0, 0, 1
  ) returning id into fixture_match_id;

  update public.tournaments set status = 'active' where id = cup_id;

  begin
    insert into public.teams (organization_id, tournament_id, name, short_name, group_name)
    values (org_id, cup_id, 'Late Team', 'LATE', 'A');
    raise exception 'Late team registration was accepted';
  exception when check_violation then
    null;
  end;

  perform set_config(
    'request.jwt.claims',
    jsonb_build_object('sub', admin_id, 'role', 'authenticated', 'aal', 'aal1')::text,
    true
  );
  set local role authenticated;

  perform public.record_match_event(fixture_match_id, home_id, 'goal', 'Home Scorer', 12, 'Open play');
  select * into stored_match from public.matches where id = fixture_match_id;
  if stored_match.home_score <> 1 or stored_match.away_score <> 0 or stored_match.status <> 'live' then
    raise exception 'Goal event did not synchronize score/status';
  end if;

  perform public.record_match_event(fixture_match_id, away_id, 'yellow_card', 'Away Defender', 18, 'Late challenge');
  select * into stored_match from public.matches where id = fixture_match_id;
  if stored_match.home_score <> 1 or stored_match.away_score <> 0 then
    raise exception 'Card event unexpectedly changed score';
  end if;

  if (select count(*) from public.match_events where match_id = fixture_match_id) <> 2 then
    raise exception 'Expected two stored match events';
  end if;
end;
$$;

rollback;
select 'Match protocol and team lock regression passed.' as result;
