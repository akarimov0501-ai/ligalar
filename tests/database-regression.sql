-- Run with the Supabase SQL editor/connector as postgres. All fixtures roll back.
-- Fixtures use distinct kickoff times: a team may not play two matches at once
-- (validate_match_integrity, 20260930050635_tournament_integrity_merged).
begin;
do $$
declare
  admin_id uuid := gen_random_uuid();
  outsider_id uuid := gen_random_uuid();
  org_id uuid := gen_random_uuid();
  cup_id uuid := gen_random_uuid();
  invalid_tournament_id uuid := gen_random_uuid();
  semi_a public.bracket_nodes%rowtype;
  semi_b public.bracket_nodes%rowtype;
  final_node public.bracket_nodes%rowtype;
  match_a uuid;
  final_match uuid;
  ids uuid[];
  expected integer;
begin
  insert into auth.users (id, email, raw_user_meta_data)
  values (admin_id, admin_id::text || '@example.invalid', '{}'),
    (outsider_id, outsider_id::text || '@example.invalid', '{}');
  insert into public.organizations (id, name, slug)
  values (org_id, 'Rollback regression fixture', 'regression-' || org_id::text);
  insert into public.organization_members (organization_id, user_id, role, status)
  values (org_id, admin_id, 'admin', 'active');
  -- Writes need a running subscription (20261004135913_invite_codes_and_subscriptions).
  insert into public.subscriptions (organization_id, plan_code, starts_at, expires_at, team_limit, staff_invite_limit)
  values (org_id, 'amateur_30d', now() - interval '1 day', now() + interval '30 days', 64, 7);
  insert into public.tournaments (id, organization_id, name, season, status, created_by)
  values (cup_id, org_id, 'Regression cup', '2026', 'draft', admin_id),
    (invalid_tournament_id, org_id, 'Invalid cup', '2026', 'draft', admin_id);
  for expected in 1..4 loop
    insert into public.teams (organization_id, tournament_id, name, short_name, group_name)
    values (org_id, cup_id, 'Team ' || expected, 'T' || expected, 'A');
  end loop;
  perform set_config('request.jwt.claims', jsonb_build_object('sub',admin_id,'role','authenticated','aal','aal1')::text, true);
  set local role authenticated;
  select array_agg(id order by stage,slot_number) into ids from public.create_tournament_bracket(cup_id, array(select id from public.teams where tournament_id = cup_id order by name, id));
  if array_length(ids,1) <> 3 then raise exception '4-team bracket size'; end if;
  if (select array_agg(id order by stage,slot_number) from public.create_tournament_bracket(cup_id, array(select id from public.teams where tournament_id = cup_id order by name, id))) <> ids then
    raise exception 'Repeated creation changed bracket';
  end if;
  begin
    perform public.create_tournament_bracket(invalid_tournament_id, array[]::uuid[]);
    raise exception 'Invalid entrants accepted';
  exception when invalid_parameter_value then null;
  end;
  if exists (select 1 from public.bracket_nodes where tournament_id = invalid_tournament_id) then
    raise exception 'Invalid creation left partial rows';
  end if;
  select * into semi_a from public.bracket_nodes where id = any(ids) and stage='semifinal' and slot_number=1;
  select * into semi_b from public.bracket_nodes where id = any(ids) and stage='semifinal' and slot_number=2;
  select * into final_node from public.bracket_nodes where id = any(ids) and stage='final';
  insert into public.matches (organization_id,tournament_id,bracket_node_id,home_team_id,away_team_id,kickoff_at,status,home_score,away_score,round_number)
  values (org_id,cup_id,semi_a.id,semi_a.home_team_id,semi_a.away_team_id,now(),'scheduled',0,0,92)
  returning id into match_a;
  update public.matches set status='completed',home_score=2,away_score=0 where id=match_a;
  if (select home_team_id from public.bracket_nodes where id=final_node.id) <> semi_a.home_team_id then raise exception 'Winner not propagated'; end if;
  insert into public.matches (organization_id,tournament_id,bracket_node_id,home_team_id,away_team_id,kickoff_at,status,home_score,away_score,round_number)
  values (org_id,cup_id,semi_b.id,semi_b.home_team_id,semi_b.away_team_id,now() + interval '1 hour','completed',2,0,92);
  insert into public.matches (organization_id,tournament_id,bracket_node_id,home_team_id,away_team_id,kickoff_at,status,home_score,away_score,round_number)
  values (org_id,cup_id,final_node.id,semi_a.home_team_id,semi_b.home_team_id,now() + interval '1 day','scheduled',0,0,93)
  returning id into final_match;
  update public.matches set home_score=0,away_score=3,winner_team_id=null where id=match_a;
  if (select home_team_id from public.matches where id=final_match) <> semi_a.away_team_id then raise exception 'Scheduled fixture not synchronized'; end if;
  begin
    update public.matches set home_team_id=home_team_id where id=final_match;
    raise exception 'Direct participant updates permitted';
  exception when insufficient_privilege then null;
  end;
  update public.matches set status='live' where id=final_match;
  begin
    update public.matches set home_score=3,away_score=0,winner_team_id=null where id=match_a;
    raise exception 'Started downstream fixture could be rewritten';
  exception when check_violation then null;
  end;
  update public.matches set status='scheduled' where id=final_match;
  update public.matches set status='scheduled' where id=match_a;
  if exists (select 1 from public.matches where id=final_match) then raise exception 'Rollback kept scheduled downstream'; end if;
  if (select home_team_id from public.bracket_nodes where id=final_node.id) is not null then raise exception 'Rollback kept winner slot'; end if;
  if not private.can_write_team_crest(org_id::text || '/' || semi_a.home_team_id::text || '.png') then raise exception 'Admin crest access denied'; end if;
  if private.can_write_team_crest('invalid/file.png') then raise exception 'Invalid crest path accepted'; end if;
  perform set_config('request.jwt.claims', jsonb_build_object('sub',outsider_id,'role','authenticated','aal','aal1')::text, true);
  begin
    perform private.sync_bracket_fixture(final_node.id);
    raise exception 'Outsider synchronized fixture';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.create_tournament_bracket(cup_id, array[]::uuid[]);
    raise exception 'Outsider created bracket';
  exception when insufficient_privilege then null;
  end;
  if private.can_write_team_crest(org_id::text || '/' || semi_a.home_team_id::text || '.png') then raise exception 'Outsider crest access'; end if;
  reset role;
  insert into auth.mfa_factors (id,user_id,factor_type,status,created_at,updated_at,secret)
  values (gen_random_uuid(),admin_id,'totp','verified',now(),now(),'rollback-test-only');
  perform set_config('request.jwt.claims', jsonb_build_object('sub',admin_id,'role','authenticated','aal','aal1')::text, true);
  set local role authenticated;
  begin
    perform private.sync_bracket_fixture(final_node.id);
    raise exception 'Enrolled AAL1 session bypassed MFA';
  exception when insufficient_privilege then null;
  end;
  if private.can_write_team_crest(org_id::text || '/' || semi_a.home_team_id::text || '.png') then raise exception 'AAL1 crest bypass'; end if;
  perform set_config('request.jwt.claims', jsonb_build_object('sub',admin_id,'role','authenticated','aal','aal2')::text, true);
  perform private.sync_bracket_fixture(final_node.id);
  if not private.can_write_team_crest(org_id::text || '/' || semi_a.home_team_id::text || '.png') then raise exception 'AAL2 crest access denied'; end if;
  reset role;
  perform set_config('request.jwt.claims','{}',true);
  for expected in 8..16 by 8 loop
    cup_id := gen_random_uuid();
    insert into public.tournaments (id,organization_id,name,season,status,created_by)
    values (cup_id,org_id,'Cup ' || expected,'2026','draft',admin_id);
    insert into public.teams (organization_id,tournament_id,name,short_name,group_name)
    select org_id,cup_id,'Team ' || n,'T' || n,'A' from generate_series(1,expected) n;
    perform set_config('request.jwt.claims',jsonb_build_object('sub',admin_id,'role','authenticated','aal','aal2')::text,true);
    set local role authenticated;
    if (select count(*) from public.create_tournament_bracket(cup_id, array(select id from public.teams where tournament_id = cup_id order by name, id))) <> expected - 1 then raise exception 'Bracket size incorrect for % teams', expected; end if;
    reset role;
    perform set_config('request.jwt.claims','{}',true);
  end loop;
end;
$$;
rollback;
select 'All database regression assertions passed; fixtures rolled back.' as result;
