-- Run with the Supabase SQL editor/connector as postgres after applying
-- the delete_tournament and tournament_delete_policy migrations. All fixtures
-- roll back.
begin;
do $$
declare
  admin_id uuid := gen_random_uuid();
  referee_id uuid := gen_random_uuid();
  staff_id uuid := gen_random_uuid();
  org_id uuid := gen_random_uuid();
  cup_id uuid := gen_random_uuid();
  done_id uuid := gen_random_uuid();
  expected integer;
  semi_a public.bracket_nodes%rowtype;
  semi_match uuid;
begin
  insert into auth.users (id, email, raw_user_meta_data)
  values (admin_id, admin_id::text || '@example.invalid', '{}'),
    (referee_id, referee_id::text || '@example.invalid', '{}');
  insert into auth.users (id, email, raw_user_meta_data, is_anonymous)
  values (staff_id, null, '{}', true);
  insert into public.organizations (id, name, slug)
  values (org_id, 'Delete regression fixture', 'delete-' || org_id::text);
  insert into public.organization_members (organization_id, user_id, role, status)
  values (org_id, admin_id, 'admin', 'active'), (org_id, referee_id, 'referee', 'active'),
    (org_id, staff_id, 'admin', 'active');
  insert into public.subscriptions (organization_id, plan_code, starts_at, expires_at, team_limit, staff_invite_limit)
  values (org_id, 'amateur_30d', now() - interval '1 day', now() + interval '30 days', 64, 7);
  insert into public.tournaments (id, organization_id, name, season, status, created_by)
  values (cup_id, org_id, 'Delete cup', '2026', 'draft', admin_id),
    (done_id, org_id, 'Finished cup', '2026', 'draft', admin_id);
  -- Only one active tournament per organization: finish this one first.
  update public.tournaments set status = 'active' where id = done_id;
  update public.tournaments set status = 'completed' where id = done_id;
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

  update public.tournaments set status = 'active' where id = cup_id;
  select * into semi_a from public.bracket_nodes where tournament_id = cup_id and stage = 'semifinal' and slot_number = 1;
  insert into public.matches (organization_id,tournament_id,bracket_node_id,home_team_id,away_team_id,kickoff_at,status,home_score,away_score,round_number)
  values (org_id,cup_id,semi_a.id,semi_a.home_team_id,semi_a.away_team_id,now(),'completed',1,0,92)
  returning id into semi_match;
  insert into public.match_events (organization_id,tournament_id,match_id,team_id,player_name,event_type,minute)
  values (org_id,cup_id,semi_match,semi_a.home_team_id,'Scorer','goal',10);

  -- A referee may not delete the tournament.
  perform set_config('request.jwt.claims', jsonb_build_object('sub',referee_id,'role','authenticated','aal','aal1')::text, true);
  set local role authenticated;
  begin
    perform public.delete_tournament(cup_id);
    raise exception 'Referee deleted a tournament';
  exception when insufficient_privilege then null;
  end;
  reset role;
  perform set_config('request.jwt.claims','{}',true);

  -- A staff admin (an invite seat on an anonymous session) may not delete it,
  -- neither through the RPC nor with a direct DELETE.
  insert into public.invites (organization_id, kind, role, code, holder_user_id, claimed_at)
  values (org_id, 'staff', 'admin', private.new_invite_code(), staff_id, now());
  perform set_config('request.jwt.claims', jsonb_build_object('sub',staff_id,'role','authenticated','aal','aal1','is_anonymous',true)::text, true);
  set local role authenticated;
  begin
    perform public.delete_tournament(cup_id);
    raise exception 'Staff admin deleted a tournament';
  exception when insufficient_privilege then null;
  end;
  begin
    delete from public.tournaments where id = cup_id;
    raise exception 'Staff admin deleted a tournament directly';
  exception when insufficient_privilege then null;
  end;
  reset role;
  perform set_config('request.jwt.claims','{}',true);

  -- A completed tournament goes through the archive instead, also for a direct DELETE.
  perform set_config('request.jwt.claims', jsonb_build_object('sub',admin_id,'role','authenticated','aal','aal1')::text, true);
  set local role authenticated;
  begin
    perform public.delete_tournament(done_id);
    raise exception 'Completed tournament deleted';
  exception when check_violation then null;
  end;
  begin
    delete from public.tournaments where id = done_id;
    raise exception 'Completed tournament deleted directly';
  exception when insufficient_privilege then null;
  end;

  -- The organizer deletes an active tournament with matches, bracket and events.
  perform public.delete_tournament(cup_id);
  reset role;
  perform set_config('request.jwt.claims','{}',true);

  if exists (select 1 from public.tournaments where id = cup_id)
    or exists (select 1 from public.teams where tournament_id = cup_id)
    or exists (select 1 from public.matches where tournament_id = cup_id)
    or exists (select 1 from public.bracket_nodes where tournament_id = cup_id)
    or exists (select 1 from public.players where tournament_id = cup_id)
    or exists (select 1 from public.match_events where tournament_id = cup_id)
    or exists (select 1 from public.invites where tournament_id = cup_id)
    or exists (select 1 from public.tournament_codes where tournament_id = cup_id) then
    raise exception 'Delete left rows behind';
  end if;
  if not exists (select 1 from public.tournaments where id = done_id) then
    raise exception 'Other tournament was removed';
  end if;
end;
$$;
rollback;
