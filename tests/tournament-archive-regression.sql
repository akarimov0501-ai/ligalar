-- Run with the Supabase SQL editor/connector as postgres after applying
-- 20260930090820_tournament_archive (retention shortened to 2 days in
-- amateur_sequential_tournaments). All fixtures roll back.
begin;
do $$
declare
  admin_id uuid := gen_random_uuid();
  org_id uuid := gen_random_uuid();
  cup_id uuid := gen_random_uuid();
  expected integer;
  semi_a public.bracket_nodes%rowtype;
  semi_b public.bracket_nodes%rowtype;
  final_node public.bracket_nodes%rowtype;
  final_match uuid;
  purged integer;
begin
  insert into auth.users (id, email, raw_user_meta_data)
  values (admin_id, admin_id::text || '@example.invalid', '{}');
  insert into public.organizations (id, name, slug)
  values (org_id, 'Archive regression fixture', 'archive-' || org_id::text);
  insert into public.organization_members (organization_id, user_id, role, status)
  values (org_id, admin_id, 'admin', 'active');
  -- Writes need a running subscription (20261004135913_invite_codes_and_subscriptions).
  insert into public.subscriptions (organization_id, plan_code, starts_at, expires_at, team_limit, staff_invite_limit)
  values (org_id, 'amateur_30d', now() - interval '1 day', now() + interval '30 days', 64, 7);
  insert into public.tournaments (id, organization_id, name, season, status, created_by)
  values (cup_id, org_id, 'Archive cup', '2026', 'draft', admin_id);
  for expected in 1..4 loop
    insert into public.teams (organization_id, tournament_id, name, short_name, group_name)
    values (org_id, cup_id, 'Team ' || expected, 'T' || expected, 'A');
  end loop;
  insert into public.players (organization_id, tournament_id, team_id, full_name, shirt_number)
  select org_id, cup_id, id, 'Player of ' || name, 10 from public.teams where tournament_id = cup_id;

  perform set_config('request.jwt.claims', jsonb_build_object('sub',admin_id,'role','authenticated','aal','aal1')::text, true);
  set local role authenticated;
  perform public.create_tournament_bracket(cup_id, array(select id from public.teams where tournament_id = cup_id order by name, id));
  reset role;
  perform set_config('request.jwt.claims','{}',true);

  select * into semi_a from public.bracket_nodes where tournament_id = cup_id and stage = 'semifinal' and slot_number = 1;
  select * into semi_b from public.bracket_nodes where tournament_id = cup_id and stage = 'semifinal' and slot_number = 2;
  select * into final_node from public.bracket_nodes where tournament_id = cup_id and stage = 'final';
  update public.tournaments set status = 'active' where id = cup_id;

  insert into public.matches (organization_id,tournament_id,bracket_node_id,home_team_id,away_team_id,kickoff_at,status,home_score,away_score,round_number)
  values (org_id,cup_id,semi_a.id,semi_a.home_team_id,semi_a.away_team_id,now(),'completed',1,0,92),
    (org_id,cup_id,semi_b.id,semi_b.home_team_id,semi_b.away_team_id,now() + interval '1 hour','completed',2,0,92);
  select * into final_node from public.bracket_nodes where id = final_node.id;
  insert into public.matches (organization_id,tournament_id,bracket_node_id,home_team_id,away_team_id,kickoff_at,status,home_score,away_score,round_number)
  values (org_id,cup_id,final_node.id,final_node.home_team_id,final_node.away_team_id,now() + interval '1 day','scheduled',0,0,93)
  returning id into final_match;
  insert into public.match_events (organization_id,tournament_id,match_id,team_id,player_name,event_type,minute)
  values (org_id,cup_id,final_match,final_node.home_team_id,'Scorer','goal',10);

  -- Only completed tournaments can be archived.
  perform set_config('request.jwt.claims', jsonb_build_object('sub',admin_id,'role','authenticated','aal','aal1')::text, true);
  set local role authenticated;
  begin
    perform public.archive_tournament(cup_id);
    raise exception 'Active tournament archived';
  exception when check_violation then null;
  end;
  reset role;
  perform set_config('request.jwt.claims','{}',true);

  update public.matches set status = 'completed', home_score = 1, away_score = 0 where id = final_match;
  update public.tournaments set status = 'completed' where id = cup_id;

  perform set_config('request.jwt.claims', jsonb_build_object('sub',admin_id,'role','authenticated','aal','aal1')::text, true);
  set local role authenticated;
  perform public.archive_tournament(cup_id);
  reset role;
  perform set_config('request.jwt.claims','{}',true);
  if (select archived_at from public.tournaments where id = cup_id) is null then raise exception 'Archive not recorded'; end if;

  -- Inside the retention window the completed tournament stays locked and is not purged.
  begin
    delete from public.teams where tournament_id = cup_id;
    raise exception 'Archived tournament unlocked before expiry';
  exception when check_violation then null;
  end;
  perform private.purge_expired_archived_tournaments();
  if not exists (select 1 from public.tournaments where id = cup_id) then raise exception 'Purged before expiry'; end if;

  -- After 2 days everything is deleted, despite RESTRICT foreign keys.
  update public.tournaments set archived_at = now() - interval '2 days 1 minute' where id = cup_id;
  select private.purge_expired_archived_tournaments() into purged;
  if purged < 1 then raise exception 'Nothing purged'; end if;
  if exists (select 1 from public.tournaments where id = cup_id)
    or exists (select 1 from public.teams where tournament_id = cup_id)
    or exists (select 1 from public.matches where tournament_id = cup_id)
    or exists (select 1 from public.bracket_nodes where tournament_id = cup_id)
    or exists (select 1 from public.players where tournament_id = cup_id)
    or exists (select 1 from public.match_events where tournament_id = cup_id)
    or exists (select 1 from public.invites where tournament_id = cup_id) then
    raise exception 'Purge left rows behind';
  end if;
end;
$$;
rollback;
