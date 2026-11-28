-- Run with the Supabase SQL editor/connector as postgres after applying the
-- match_round_ranges migration. All fixtures roll back.
begin;
do $$
declare
  admin_id uuid := gen_random_uuid();
  org_id uuid := gen_random_uuid();
  cup_id uuid := gen_random_uuid();
  a1 uuid := gen_random_uuid();
  a2 uuid := gen_random_uuid();
  a3 uuid := gen_random_uuid();
  a4 uuid := gen_random_uuid();
  semi_match uuid;
  saved_round integer;
  semi public.bracket_nodes%rowtype;
begin
  insert into auth.users (id, email, raw_user_meta_data)
  values (admin_id, admin_id::text || '@example.invalid', '{}');
  insert into public.organizations (id, name, slug)
  values (org_id, 'Match round fixture', 'round-' || org_id::text);
  insert into public.organization_members (organization_id, user_id, role, status)
  values (org_id, admin_id, 'admin', 'active');
  insert into public.subscriptions (organization_id, plan_code, starts_at, expires_at, team_limit, staff_invite_limit)
  values (org_id, 'amateur_30d', now() - interval '1 day', now() + interval '30 days', 64, 7);
  insert into public.tournaments (id, organization_id, name, season, status, created_by)
  values (cup_id, org_id, 'Round cup', '2026', 'draft', admin_id);
  insert into public.teams (id, organization_id, tournament_id, name, short_name, group_name)
  values (a1, org_id, cup_id, 'A1 team', 'A1', 'A'), (a2, org_id, cup_id, 'A2 team', 'A2', 'A'),
    (a3, org_id, cup_id, 'A3 team', 'A3', 'A'), (a4, org_id, cup_id, 'A4 team', 'A4', 'A');
  update public.tournaments set status = 'active' where id = cup_id;

  perform set_config('request.jwt.claims', jsonb_build_object('sub',admin_id,'role','authenticated','aal','aal1')::text, true);
  set local role authenticated;

  -- Group rounds stay below the playoff range.
  begin
    insert into public.matches (organization_id, tournament_id, home_team_id, away_team_id, kickoff_at, status, home_score, away_score, round_number)
    values (org_id, cup_id, a1, a2, now(), 'scheduled', 0, 0, 92);
    raise exception 'Group match accepted playoff round 92';
  exception when check_violation then null;
  end;
  insert into public.matches (organization_id, tournament_id, home_team_id, away_team_id, kickoff_at, status, home_score, away_score, round_number)
  values (org_id, cup_id, a1, a2, now(), 'completed', 2, 1, 1),
    (org_id, cup_id, a3, a4, now(), 'completed', 1, 0, 1),
    (org_id, cup_id, a1, a3, now() + interval '1 hour', 'completed', 1, 1, 2),
    (org_id, cup_id, a2, a4, now() + interval '1 hour', 'completed', 0, 0, 2),
    (org_id, cup_id, a1, a4, now() + interval '2 hours', 'completed', 3, 0, 3),
    (org_id, cup_id, a2, a3, now() + interval '2 hours', 'completed', 2, 2, 3);

  perform public.create_tournament_bracket(cup_id, array[a1, a4, a2, a3]);
  select * into semi from public.bracket_nodes where tournament_id = cup_id and stage = 'semifinal' and slot_number = 1;

  -- A playoff match takes its stage's round whatever the client sends.
  insert into public.matches (organization_id, tournament_id, home_team_id, away_team_id, kickoff_at, status, home_score, away_score, round_number, bracket_node_id)
  values (org_id, cup_id, semi.home_team_id, semi.away_team_id, now() + interval '1 day', 'scheduled', 0, 0, 5, semi.id)
  returning id, round_number into semi_match, saved_round;
  if saved_round <> 92 then
    raise exception 'Semifinal saved with round %', saved_round;
  end if;

  -- Editing the playoff match cannot move it to a group round.
  update public.matches set round_number = 3 where id = semi_match;
  select round_number into saved_round from public.matches where id = semi_match;
  if saved_round <> 92 then
    raise exception 'Semifinal round changed to %', saved_round;
  end if;

  reset role;
  perform set_config('request.jwt.claims','{}',true);
end;
$$;
rollback;
