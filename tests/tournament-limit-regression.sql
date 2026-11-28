-- Run with the Supabase SQL editor/connector as postgres after applying the
-- tournament_limit, immediate_top_up and amateur_sequential_tournaments
-- migrations. All fixtures roll back.
begin;
do $$
declare
  admin_id uuid := gen_random_uuid();
  org_id uuid := gen_random_uuid();
  amateur_admin uuid := gen_random_uuid();
  amateur_org uuid := gen_random_uuid();
  package public.subscriptions%rowtype;
  amateur public.subscriptions%rowtype;
  top_up public.subscriptions%rowtype;
  renewal public.subscriptions%rowtype;
  first_id uuid;
  played_id uuid;
  home_id uuid;
  away_id uuid;
  status record;
begin
  insert into auth.users (id, email, raw_user_meta_data)
  values (admin_id, admin_id::text || '@example.invalid', '{}'),
    (amateur_admin, amateur_admin::text || '@example.invalid', '{}');
  insert into public.organizations (id, name, slug)
  values (org_id, 'Tournament limit fixture', 'limit-' || org_id::text),
    (amateur_org, 'Amateur limit fixture', 'limit-' || amateur_org::text);
  insert into public.organization_members (organization_id, user_id, role, status)
  values (org_id, admin_id, 'admin', 'active'), (amateur_org, amateur_admin, 'admin', 'active');

  -- Stadium packages count every tournament created; the subscription copies
  -- the plan's limit. A one-tournament package keeps the fixture short.
  package := private.activate_subscription(org_id, 'stadium_10', 'manual', null, null, now() - interval '1 day', now() + interval '20 days');
  if package.tournament_limit <> 10 then
    raise exception 'Subscription did not copy the plan tournament limit: %', package.tournament_limit;
  end if;
  update public.subscriptions set tournament_limit = 1 where id = package.id;

  -- A tournament written as postgres (SQL editor) is not charged.
  insert into public.tournaments (organization_id, name, season, status, created_by)
  values (org_id, 'Imported cup', '2025', 'draft', admin_id);

  perform set_config('request.jwt.claims', jsonb_build_object('sub', admin_id, 'role', 'authenticated', 'aal', 'aal1')::text, true);
  set local role authenticated;

  insert into public.tournaments (organization_id, name, season, status, created_by)
  values (org_id, 'First cup', '2026', 'draft', admin_id)
  returning id into first_id;

  select * into status from public.get_subscription_status(org_id);
  if status.plan_category <> 'stadium' or status.tournament_limit <> 1 or status.tournaments_used <> 1 then
    raise exception 'Status shows % % of %', status.plan_category, status.tournaments_used, status.tournament_limit;
  end if;

  -- The package is used up.
  begin
    insert into public.tournaments (organization_id, name, season, status, created_by)
    values (org_id, 'Second cup', '2026', 'draft', admin_id);
    raise exception 'Second tournament exceeded the package';
  exception when check_violation then
    if sqlerrm <> 'tournament_limit_reached' then raise; end if;
  end;

  -- Deleting a tournament without results gives the slot back.
  perform public.delete_tournament(first_id);
  select * into status from public.get_subscription_status(org_id);
  if status.tournaments_used <> 0 then
    raise exception 'Unplayed tournament kept its slot';
  end if;

  insert into public.tournaments (organization_id, name, season, status, created_by)
  values (org_id, 'Played cup', '2026', 'draft', admin_id)
  returning id into played_id;
  reset role;
  perform set_config('request.jwt.claims', '{}', true);

  insert into public.teams (organization_id, tournament_id, name, short_name, group_name)
  values (org_id, played_id, 'Home', 'HOM', 'A') returning id into home_id;
  insert into public.teams (organization_id, tournament_id, name, short_name, group_name)
  values (org_id, played_id, 'Away', 'AWY', 'A') returning id into away_id;
  insert into public.matches (organization_id, tournament_id, home_team_id, away_team_id, kickoff_at, status, home_score, away_score, round_number)
  values (org_id, played_id, home_id, away_id, now(), 'completed', 2, 1, 1);

  -- A tournament with a result keeps its slot after it is deleted.
  perform set_config('request.jwt.claims', jsonb_build_object('sub', admin_id, 'role', 'authenticated', 'aal', 'aal1')::text, true);
  set local role authenticated;
  perform public.delete_tournament(played_id);
  begin
    insert into public.tournaments (organization_id, name, season, status, created_by)
    values (org_id, 'Third cup', '2026', 'draft', admin_id);
    raise exception 'Deleting a played tournament refunded its slot';
  exception when check_violation then
    if sqlerrm <> 'tournament_limit_reached' then raise; end if;
  end;
  reset role;
  perform set_config('request.jwt.claims', '{}', true);

  if not exists (
    select 1 from private.tournament_charges
    where subscription_id = package.id and tournament_id is null
  ) then
    raise exception 'Charge of the deleted played tournament was lost';
  end if;

  -- Paying again with the package used up starts the new plan at once.
  top_up := private.activate_subscription(org_id, 'amateur_30d');
  if top_up.starts_at > now() then
    raise exception 'Top-up was queued although no tournament slot was left';
  end if;

  perform set_config('request.jwt.claims', jsonb_build_object('sub', admin_id, 'role', 'authenticated', 'aal', 'aal1')::text, true);
  set local role authenticated;
  insert into public.tournaments (organization_id, name, season, status, created_by)
  values (org_id, 'Top-up cup', '2026', 'draft', admin_id);
  select * into status from public.get_subscription_status(org_id);
  if status.plan_code <> 'amateur_30d' or status.tournament_limit <> 2 or status.tournaments_used <> 1 then
    raise exception 'Status after top-up: % % of %', status.plan_code, status.tournaments_used, status.tournament_limit;
  end if;
  reset role;
  perform set_config('request.jwt.claims', '{}', true);

  if (select count(*) from private.tournament_charges where subscription_id = top_up.id) <> 1
    or (select count(*) from private.tournament_charges where subscription_id = package.id) <> 1 then
    raise exception 'Top-up cup was charged to the wrong subscription';
  end if;

  -- Amateur plans are sold by days: one open tournament at a time, as many
  -- one after another as the period allows.
  amateur := private.activate_subscription(amateur_org, 'amateur_7d');
  perform set_config('request.jwt.claims', jsonb_build_object('sub', amateur_admin, 'role', 'authenticated', 'aal', 'aal1')::text, true);
  set local role authenticated;
  insert into public.tournaments (organization_id, name, season, status, created_by)
  values (amateur_org, 'Week one cup', '2026', 'draft', amateur_admin)
  returning id into first_id;
  begin
    insert into public.tournaments (organization_id, name, season, status, created_by)
    values (amateur_org, 'Parallel cup', '2026', 'draft', amateur_admin);
    raise exception 'Two tournaments open at once on the 7-day plan';
  exception when check_violation then
    if sqlerrm <> 'unfinished_tournament_limit' then raise; end if;
  end;

  -- Finishing the tournament frees the slot; the next one archives it.
  update public.tournaments set status = 'active' where id = first_id;
  update public.tournaments set status = 'completed' where id = first_id;
  select * into status from public.get_subscription_status(amateur_org);
  if status.plan_category <> 'amateur' or status.tournaments_used <> 0 then
    raise exception 'Completed tournament still holds the slot: %', status.tournaments_used;
  end if;
  insert into public.tournaments (organization_id, name, season, status, created_by)
  values (amateur_org, 'Week two cup', '2026', 'draft', amateur_admin);
  reset role;
  perform set_config('request.jwt.claims', '{}', true);

  if (select archived_at from public.tournaments where id = first_id) is null then
    raise exception 'The finished tournament was not archived';
  end if;

  -- A renewal queues behind the running amateur period even with a slot in use.
  renewal := private.activate_subscription(amateur_org, 'amateur_7d');
  if renewal.starts_at <> amateur.expires_at then
    raise exception 'Amateur renewal did not queue: % vs %', renewal.starts_at, amateur.expires_at;
  end if;

  -- Archives are purged after 2 days.
  update public.tournaments set archived_at = now() - interval '2 days 1 minute' where id = first_id;
  perform private.purge_expired_archived_tournaments();
  if exists (select 1 from public.tournaments where id = first_id) then
    raise exception 'Archive older than 2 days was not purged';
  end if;
end;
$$;
rollback;
