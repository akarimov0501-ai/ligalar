-- Run with the Supabase SQL editor/connector as postgres after applying the
-- tournament_start_stage migration. All fixtures roll back.
begin;
do $$
declare
  admin_id uuid := gen_random_uuid();
  org_id uuid := gen_random_uuid();
  cup_id uuid := gen_random_uuid();
  league_id uuid := gen_random_uuid();
  t1 uuid := gen_random_uuid();
  t2 uuid := gen_random_uuid();
  t3 uuid := gen_random_uuid();
  t4 uuid := gen_random_uuid();
  l1 uuid := gen_random_uuid();
  l2 uuid := gen_random_uuid();
  semi public.bracket_nodes%rowtype;
begin
  insert into auth.users (id, email, raw_user_meta_data)
  values (admin_id, admin_id::text || '@example.invalid', '{}');
  insert into public.organizations (id, name, slug)
  values (org_id, 'Start stage fixture', 'start-stage-' || org_id::text);
  insert into public.organization_members (organization_id, user_id, role, status)
  values (org_id, admin_id, 'admin', 'active');
  insert into public.subscriptions (organization_id, plan_code, starts_at, expires_at, team_limit, staff_invite_limit, tournament_limit)
  values (org_id, 'stadium_10', now() - interval '1 day', now() + interval '30 days', 64, 7, 10);
  insert into public.tournaments (id, organization_id, name, season, status, created_by)
  values (cup_id, org_id, 'Knockout cup', '2026', 'draft', admin_id),
    (league_id, org_id, 'Group league', '2026', 'draft', admin_id);
  if (select start_stage from public.tournaments where id = league_id) <> 'group' then
    raise exception 'New tournaments must start with the group stage by default';
  end if;
  insert into public.teams (id, organization_id, tournament_id, name, short_name, group_name)
  values (t1, org_id, cup_id, 'Cup one', 'C1', 'A'), (t2, org_id, cup_id, 'Cup two', 'C2', 'A'),
    (t3, org_id, cup_id, 'Cup three', 'C3', 'A'), (t4, org_id, cup_id, 'Cup four', 'C4', 'A'),
    (l1, org_id, league_id, 'League one', 'L1', 'A'), (l2, org_id, league_id, 'League two', 'L2', 'A');

  perform set_config('request.jwt.claims', jsonb_build_object('sub',admin_id,'role','authenticated','aal','aal1')::text, true);
  set local role authenticated;
  -- The admin picks the start stage while nothing is scheduled.
  update public.tournaments set start_stage = 'playoff' where id = cup_id;
  if (select start_stage from public.tournaments where id = cup_id) <> 'playoff' then
    raise exception 'Admin could not switch the tournament to a playoff start';
  end if;
  begin
    update public.tournaments set start_stage = 'knockout' where id = cup_id;
    raise exception 'Unknown start stage was accepted';
  exception when check_violation then null;
  end;

  -- A playoff-start tournament has no group matches.
  begin
    insert into public.matches (organization_id, tournament_id, home_team_id, away_team_id, kickoff_at, status, home_score, away_score, round_number)
    values (org_id, cup_id, t1, t2, now(), 'scheduled', 0, 0, 1);
    raise exception 'Group match accepted in a playoff-start tournament';
  exception when check_violation then
    if sqlerrm <> 'playoff_start_has_no_group_matches' then raise; end if;
  end;

  -- The bracket is drawn straight from the teams and its matches are scheduled as usual.
  perform public.create_tournament_bracket(cup_id, array[t1, t4, t2, t3]);
  select * into semi from public.bracket_nodes where tournament_id = cup_id and stage = 'semifinal' and slot_number = 1;
  insert into public.matches (organization_id, tournament_id, home_team_id, away_team_id, kickoff_at, status, home_score, away_score, round_number, bracket_node_id)
  values (org_id, cup_id, semi.home_team_id, semi.away_team_id, now() + interval '1 day', 'scheduled', 0, 0, 92, semi.id);

  -- With a bracket in place the start stage is locked.
  begin
    update public.tournaments set start_stage = 'group' where id = cup_id;
    raise exception 'Start stage changed after the bracket was created';
  exception when check_violation then
    if sqlerrm <> 'tournament_start_stage_locked' then raise; end if;
  end;

  -- A group-stage tournament keeps working as before and locks once matches exist.
  insert into public.matches (organization_id, tournament_id, home_team_id, away_team_id, kickoff_at, status, home_score, away_score, round_number)
  values (org_id, league_id, l1, l2, now(), 'scheduled', 0, 0, 1);
  begin
    update public.tournaments set start_stage = 'playoff' where id = league_id;
    raise exception 'Start stage changed after the schedule was drawn';
  exception when check_violation then
    if sqlerrm <> 'tournament_start_stage_locked' then raise; end if;
  end;
  reset role;
  perform set_config('request.jwt.claims','{}',true);
end;
$$;
rollback;
