-- Run with the Supabase SQL editor/connector as postgres after applying the
-- playoff_seeding migration. All fixtures roll back.
begin;
do $$
declare
  admin_id uuid := gen_random_uuid();
  org_id uuid := gen_random_uuid();
  cup_id uuid := gen_random_uuid();
  final_cup_id uuid := gen_random_uuid();
  a1 uuid := gen_random_uuid();
  a2 uuid := gen_random_uuid();
  a3 uuid := gen_random_uuid();
  b1 uuid := gen_random_uuid();
  b2 uuid := gen_random_uuid();
  b3 uuid := gen_random_uuid();
  f1 uuid := gen_random_uuid();
  f2 uuid := gen_random_uuid();
  group_match uuid;
  ids uuid[];
  semi_1 public.bracket_nodes%rowtype;
  semi_2 public.bracket_nodes%rowtype;
  final_node public.bracket_nodes%rowtype;
begin
  insert into auth.users (id, email, raw_user_meta_data)
  values (admin_id, admin_id::text || '@example.invalid', '{}');
  insert into public.organizations (id, name, slug)
  values (org_id, 'Playoff seeding fixture', 'seeding-' || org_id::text);
  insert into public.organization_members (organization_id, user_id, role, status)
  values (org_id, admin_id, 'admin', 'active');
  insert into public.subscriptions (organization_id, plan_code, starts_at, expires_at, team_limit, staff_invite_limit)
  values (org_id, 'amateur_30d', now() - interval '1 day', now() + interval '30 days', 64, 7);
  insert into public.tournaments (id, organization_id, name, season, status, created_by)
  values (cup_id, org_id, 'Group cup', '2026', 'draft', admin_id),
    (final_cup_id, org_id, 'Final only cup', '2026', 'draft', admin_id);
  -- Alphabetical order (the old pairing) would give A1-A2 and A3-B1.
  insert into public.teams (id, organization_id, tournament_id, name, short_name, group_name)
  values (a1, org_id, cup_id, 'A1 team', 'A1', 'A'), (a2, org_id, cup_id, 'A2 team', 'A2', 'A'),
    (a3, org_id, cup_id, 'A3 team', 'A3', 'A'), (b1, org_id, cup_id, 'B1 team', 'B1', 'B'),
    (b2, org_id, cup_id, 'B2 team', 'B2', 'B'), (b3, org_id, cup_id, 'B3 team', 'B3', 'B'),
    (f1, org_id, final_cup_id, 'F1 team', 'F1', 'A'), (f2, org_id, final_cup_id, 'F2 team', 'F2', 'A');
  update public.tournaments set status = 'active' where id = cup_id;
  insert into public.matches (organization_id, tournament_id, home_team_id, away_team_id, kickoff_at, status, home_score, away_score, round_number)
  values (org_id, cup_id, a1, a2, now(), 'scheduled', 0, 0, 1)
  returning id into group_match;
  -- A cancelled group match does not hold the playoff back.
  insert into public.matches (organization_id, tournament_id, home_team_id, away_team_id, kickoff_at, status, home_score, away_score, round_number)
  values (org_id, cup_id, b1, b2, now() + interval '1 hour', 'cancelled', 0, 0, 1);
  update public.teams set is_active = false where id = b3;

  perform set_config('request.jwt.claims', jsonb_build_object('sub',admin_id,'role','authenticated','aal','aal1')::text, true);
  set local role authenticated;
  begin
    perform public.create_tournament_bracket(cup_id, array[a1, b2, b1, a2, a3, b3]);
    raise exception 'Six entrants accepted';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.create_tournament_bracket(cup_id, array[a1, a1, b1, a2]);
    raise exception 'Duplicate entrant accepted';
  exception when invalid_parameter_value then null;
  end;
  -- A null entrant is a bye, but a bracket at most half full is refused.
  begin
    perform public.create_tournament_bracket(cup_id, array[a1, b2, null, null]);
    raise exception 'Half-empty bracket accepted';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.create_tournament_bracket(cup_id, array[a1, f1, b1, a2]);
    raise exception 'Team from another tournament accepted';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.create_tournament_bracket(cup_id, array[a1, b3, b1, a2]);
    raise exception 'Archived team accepted';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.create_tournament_bracket(cup_id, array[a1, b2, b1, a2]);
    raise exception 'Bracket created before the group stage finished';
  exception when check_violation then null;
  end;
  if exists (select 1 from public.bracket_nodes where tournament_id = cup_id) then
    raise exception 'Rejected creation left bracket rows';
  end if;
  reset role;
  perform set_config('request.jwt.claims','{}',true);

  update public.matches set status = 'completed', home_score = 2, away_score = 1 where id = group_match;

  perform set_config('request.jwt.claims', jsonb_build_object('sub',admin_id,'role','authenticated','aal','aal1')::text, true);
  set local role authenticated;
  select array_agg(id order by stage, slot_number) into ids from public.create_tournament_bracket(cup_id, array[a1, b2, b1, a2]);
  if cardinality(ids) <> 3 then raise exception 'Four entrants should create 3 nodes'; end if;
  select * into semi_1 from public.bracket_nodes where tournament_id = cup_id and stage = 'semifinal' and slot_number = 1;
  select * into semi_2 from public.bracket_nodes where tournament_id = cup_id and stage = 'semifinal' and slot_number = 2;
  select * into final_node from public.bracket_nodes where tournament_id = cup_id and stage = 'final';
  if semi_1.home_team_id <> a1 or semi_1.away_team_id <> b2 or semi_2.home_team_id <> b1 or semi_2.away_team_id <> a2 then
    raise exception 'Entrant order not kept';
  end if;
  if semi_1.next_node_id <> final_node.id or semi_1.next_slot <> 'home' or semi_2.next_node_id <> final_node.id or semi_2.next_slot <> 'away' then
    raise exception 'Semifinals not linked to the final';
  end if;
  if final_node.home_team_id is not null or final_node.away_team_id is not null then
    raise exception 'Final filled before the semifinals';
  end if;
  if (select array_agg(id order by stage, slot_number) from public.create_tournament_bracket(cup_id, array[a3, a2, b1, b2])) <> ids then
    raise exception 'Repeated creation changed the bracket';
  end if;

  -- Two entrants: the final only.
  select array_agg(id) into ids from public.create_tournament_bracket(final_cup_id, array[f2, f1]);
  select * into final_node from public.bracket_nodes where tournament_id = final_cup_id;
  if cardinality(ids) <> 1 or final_node.stage <> 'final' or final_node.home_team_id <> f2 or final_node.away_team_id <> f1 or final_node.next_node_id is not null then
    raise exception 'Two entrants should create a single final';
  end if;
  reset role;
  perform set_config('request.jwt.claims','{}',true);
end;
$$;
rollback;
select 'Playoff seeding regression assertions passed; fixtures rolled back.' as result;
