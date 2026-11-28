-- Run with the Supabase SQL editor/connector as postgres after applying the
-- bracket_reset migration. All fixtures roll back.
begin;
do $$
declare
  admin_id uuid := gen_random_uuid();
  outsider_id uuid := gen_random_uuid();
  org_id uuid := gen_random_uuid();
  other_org_id uuid := gen_random_uuid();
  cup_id uuid := gen_random_uuid();
  a1 uuid := gen_random_uuid();
  a2 uuid := gen_random_uuid();
  b1 uuid := gen_random_uuid();
  b2 uuid := gen_random_uuid();
  group_match uuid;
  semi_match uuid;
  semi public.bracket_nodes%rowtype;
begin
  insert into auth.users (id, email, raw_user_meta_data)
  values (admin_id, admin_id::text || '@example.invalid', '{}'),
    (outsider_id, outsider_id::text || '@example.invalid', '{}');
  insert into public.organizations (id, name, slug)
  values (org_id, 'Bracket reset fixture', 'reset-' || org_id::text),
    (other_org_id, 'Other league', 'reset-other-' || other_org_id::text);
  insert into public.organization_members (organization_id, user_id, role, status)
  values (org_id, admin_id, 'admin', 'active'), (other_org_id, outsider_id, 'admin', 'active');
  insert into public.subscriptions (organization_id, plan_code, starts_at, expires_at, team_limit, staff_invite_limit)
  values (org_id, 'amateur_30d', now() - interval '1 day', now() + interval '30 days', 64, 7);
  insert into public.tournaments (id, organization_id, name, season, status, created_by)
  values (cup_id, org_id, 'Reset cup', '2026', 'draft', admin_id);
  insert into public.teams (id, organization_id, tournament_id, name, short_name, group_name)
  values (a1, org_id, cup_id, 'A1 team', 'A1', 'A'), (a2, org_id, cup_id, 'A2 team', 'A2', 'A'),
    (b1, org_id, cup_id, 'B1 team', 'B1', 'B'), (b2, org_id, cup_id, 'B2 team', 'B2', 'B');
  update public.tournaments set status = 'active' where id = cup_id;
  insert into public.matches (organization_id, tournament_id, home_team_id, away_team_id, kickoff_at, status, home_score, away_score, round_number)
  values (org_id, cup_id, a1, a2, now(), 'completed', 2, 1, 1)
  returning id into group_match;

  perform set_config('request.jwt.claims', jsonb_build_object('sub',admin_id,'role','authenticated','aal','aal1')::text, true);
  set local role authenticated;
  perform public.create_tournament_bracket(cup_id, array[a1, b2, b1, a2]);
  select * into semi from public.bracket_nodes where tournament_id = cup_id and stage = 'semifinal' and slot_number = 1;
  insert into public.matches (organization_id, tournament_id, home_team_id, away_team_id, kickoff_at, status, home_score, away_score, round_number, bracket_node_id)
  values (org_id, cup_id, semi.home_team_id, semi.away_team_id, now() + interval '1 day', 'scheduled', 0, 0, 92, semi.id)
  returning id into semi_match;
  reset role;

  -- An admin of another league cannot touch this bracket.
  perform set_config('request.jwt.claims', jsonb_build_object('sub',outsider_id,'role','authenticated','aal','aal1')::text, true);
  set local role authenticated;
  begin
    perform public.reset_tournament_bracket(cup_id);
    raise exception 'Outsider reset the bracket';
  exception when insufficient_privilege then null;
  end;
  reset role;

  -- A scheduled playoff match does not block the reset; both it and the nodes go.
  perform set_config('request.jwt.claims', jsonb_build_object('sub',admin_id,'role','authenticated','aal','aal1')::text, true);
  set local role authenticated;
  perform public.reset_tournament_bracket(cup_id);
  if exists (select 1 from public.bracket_nodes where tournament_id = cup_id) then
    raise exception 'Bracket nodes survived the reset';
  end if;
  if exists (select 1 from public.matches where tournament_id = cup_id and bracket_node_id is not null) then
    raise exception 'Playoff matches survived the reset';
  end if;
  if not exists (select 1 from public.matches where id = group_match and status = 'completed') then
    raise exception 'Reset touched the group stage';
  end if;

  -- A new bracket can be created with other pairs.
  perform public.create_tournament_bracket(cup_id, array[a1, b1, b2, a2]);
  select * into semi from public.bracket_nodes where tournament_id = cup_id and stage = 'semifinal' and slot_number = 1;
  if semi.away_team_id <> b1 then
    raise exception 'Recreated bracket kept the old pairs';
  end if;
  insert into public.matches (organization_id, tournament_id, home_team_id, away_team_id, kickoff_at, status, home_score, away_score, round_number, bracket_node_id)
  values (org_id, cup_id, semi.home_team_id, semi.away_team_id, now() + interval '1 day', 'scheduled', 0, 0, 92, semi.id)
  returning id into semi_match;
  reset role;

  -- Once a playoff match is in play the bracket stays.
  update public.matches set status = 'live' where id = semi_match;
  perform set_config('request.jwt.claims', jsonb_build_object('sub',admin_id,'role','authenticated','aal','aal1')::text, true);
  set local role authenticated;
  begin
    perform public.reset_tournament_bracket(cup_id);
    raise exception 'Bracket reset while a playoff match is live';
  exception when check_violation then null;
  end;
  if (select count(*) from public.bracket_nodes where tournament_id = cup_id) <> 3 then
    raise exception 'Refused reset removed bracket nodes';
  end if;
  reset role;
  perform set_config('request.jwt.claims','{}',true);
end;
$$;
rollback;
