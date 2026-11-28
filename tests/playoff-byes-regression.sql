-- Run with the Supabase SQL editor/connector as postgres after applying the
-- playoff_byes_group_lock migration. All fixtures roll back.
begin;
do $$
declare
  admin_id uuid := gen_random_uuid();
  org_id uuid := gen_random_uuid();
  cup_id uuid := gen_random_uuid();
  league_id uuid := gen_random_uuid();
  t uuid[];
  l uuid[];
  semi public.bracket_nodes%rowtype;
  quarter public.bracket_nodes%rowtype;
  group_match uuid;
  played integer;
begin
  insert into auth.users (id, email, raw_user_meta_data)
  values (admin_id, admin_id::text || '@example.invalid', '{}');
  insert into public.organizations (id, name, slug)
  values (org_id, 'Playoff byes fixture', 'byes-' || org_id::text);
  insert into public.organization_members (organization_id, user_id, role, status)
  values (org_id, admin_id, 'admin', 'active');
  insert into public.subscriptions (organization_id, plan_code, starts_at, expires_at, team_limit, staff_invite_limit, tournament_limit)
  values (org_id, 'stadium_10', now() - interval '1 day', now() + interval '30 days', 64, 7, 10);
  insert into public.tournaments (id, organization_id, name, season, status, created_by, start_stage, start_date, end_date)
  values (cup_id, org_id, 'Cup of six', '2026', 'draft', admin_id, 'playoff', current_date, current_date + 30),
    (league_id, org_id, 'League of four', '2026', 'draft', admin_id, 'group', current_date, current_date + 30);
  insert into public.teams (organization_id, tournament_id, name, short_name, group_name)
  select org_id, cup_id, 'Cup ' || i, 'C' || i, 'A' from generate_series(1, 6) i;
  insert into public.teams (organization_id, tournament_id, name, short_name, group_name)
  select org_id, league_id, 'League ' || i, 'L' || i, 'A' from generate_series(1, 4) i;
  select array_agg(id order by name) into t from public.teams where tournament_id = cup_id;
  select array_agg(id order by name) into l from public.teams where tournament_id = league_id;

  perform set_config('request.jwt.claims', jsonb_build_object('sub', admin_id, 'role', 'authenticated', 'aal', 'aal1')::text, true);
  set local role authenticated;

  -- Too many byes (a 4-team bracket would hold them) and an empty pair are refused.
  begin
    perform public.create_tournament_bracket(cup_id, array[t[1], null, t[2], null, t[3], null, t[4], null]);
    raise exception 'Half-empty bracket accepted';
  exception when invalid_parameter_value then
    if sqlerrm <> 'bracket_too_many_byes' then raise; end if;
  end;
  begin
    perform public.create_tournament_bracket(cup_id, array[t[1], t[2], null, null, t[3], t[4], t[5], t[6]]);
    raise exception 'Empty pair accepted';
  exception when invalid_parameter_value then
    if sqlerrm <> 'bracket_pair_without_teams' then raise; end if;
  end;
  begin
    perform public.create_tournament_bracket(cup_id, array[t[1], null]);
    raise exception 'Final with a bye accepted';
  exception when invalid_parameter_value then
    if sqlerrm <> 'bracket_too_many_byes' then raise; end if;
  end;

  -- Six teams in an 8-team bracket: two byes (one written on the home side) go straight to the semifinals.
  perform public.create_tournament_bracket(cup_id, array[t[1], null, t[2], t[3], null, t[4], t[5], t[6]]);
  select * into quarter from public.bracket_nodes where tournament_id = cup_id and stage = 'quarterfinal' and slot_number = 3;
  if quarter.home_team_id <> t[4] or quarter.away_team_id is not null then
    raise exception 'Bye team not moved to the home side';
  end if;
  select * into semi from public.bracket_nodes where tournament_id = cup_id and stage = 'semifinal' and slot_number = 1;
  if semi.home_team_id <> t[1] or semi.away_team_id is not null then
    raise exception 'Bye winner did not reach semifinal 1: %', semi;
  end if;
  select * into semi from public.bracket_nodes where tournament_id = cup_id and stage = 'semifinal' and slot_number = 2;
  if semi.home_team_id <> t[4] or semi.away_team_id is not null then
    raise exception 'Bye winner did not reach semifinal 2: %', semi;
  end if;
  reset role;
  perform set_config('request.jwt.claims', '{}', true);

  -- The bye pair cannot get a match; a played quarterfinal fills the other semifinal side.
  select * into quarter from public.bracket_nodes where tournament_id = cup_id and stage = 'quarterfinal' and slot_number = 1;
  begin
    insert into public.matches (organization_id, tournament_id, home_team_id, away_team_id, kickoff_at, status, home_score, away_score, round_number, bracket_node_id)
    values (org_id, cup_id, t[1], t[2], now() + interval '1 day', 'scheduled', 0, 0, 91, quarter.id);
    raise exception 'Match accepted on a bye pair';
  exception when others then
    if sqlerrm not like '%match_teams_must_match_bracket_node%' then raise; end if;
  end;
  select * into quarter from public.bracket_nodes where tournament_id = cup_id and stage = 'quarterfinal' and slot_number = 2;
  insert into public.matches (organization_id, tournament_id, home_team_id, away_team_id, kickoff_at, status, home_score, away_score, round_number, bracket_node_id)
  values (org_id, cup_id, t[2], t[3], now() + interval '1 day', 'scheduled', 0, 0, 91, quarter.id);
  update public.matches set status = 'completed', home_score = 0, away_score = 2 where bracket_node_id = quarter.id;
  select * into semi from public.bracket_nodes where tournament_id = cup_id and stage = 'semifinal' and slot_number = 1;
  if semi.home_team_id <> t[1] or semi.away_team_id <> t[3] then
    raise exception 'Quarterfinal winner did not join the bye team: %', semi;
  end if;

  -- Group lock: once the bracket exists, group results and new group matches are refused.
  update public.tournaments set status = 'active' where id = league_id;
  insert into public.matches (organization_id, tournament_id, home_team_id, away_team_id, kickoff_at, status, home_score, away_score, round_number)
  values (org_id, league_id, l[1], l[2], now() + interval '1 day', 'completed', 2, 0, 1),
    (org_id, league_id, l[3], l[4], now() + interval '1 day 1 hour', 'completed', 1, 0, 1);
  select id into group_match from public.matches where tournament_id = league_id and home_team_id = l[1];
  perform set_config('request.jwt.claims', jsonb_build_object('sub', admin_id, 'role', 'authenticated', 'aal', 'aal1')::text, true);
  set local role authenticated;
  perform public.create_tournament_bracket(league_id, array[l[1], l[4], l[3], l[2]]);
  begin
    update public.matches set home_score = 0, away_score = 5 where id = group_match;
    raise exception 'Group result changed after the bracket';
  exception when check_violation then
    if sqlerrm <> 'group_stage_locked_by_playoff' then raise; end if;
  end;
  begin
    update public.matches set status = 'scheduled' where id = group_match;
    raise exception 'Group match reopened after the bracket';
  exception when check_violation then
    if sqlerrm <> 'group_stage_locked_by_playoff' then raise; end if;
  end;
  -- Moving the kickoff stays allowed.
  update public.matches set kickoff_at = kickoff_at + interval '30 minutes' where id = group_match;
  get diagnostics played = row_count;
  if played <> 1 then raise exception 'Kickoff change after the bracket was refused'; end if;
  -- After a reset the group result can be corrected and the bracket built again.
  perform public.reset_tournament_bracket(league_id);
  update public.matches set home_score = 0, away_score = 5 where id = group_match;
  perform public.create_tournament_bracket(league_id, array[l[2], l[3], l[4], l[1]]);
  reset role;
  perform set_config('request.jwt.claims', '{}', true);
end;
$$;
rollback;
select 'Playoff byes regression assertions passed; fixtures rolled back.' as result;
