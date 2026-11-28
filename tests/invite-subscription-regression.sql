-- Access model v2: invite codes, staff seats, captain-entered teams and
-- subscription gating. Run with the Supabase SQL editor/connector as postgres.
-- All fixtures roll back.
begin;
do $$
declare
  organizer uuid := gen_random_uuid();
  google_helper uuid := gen_random_uuid();
  anon_referee uuid := gen_random_uuid();
  anon_referee_2 uuid := gen_random_uuid();
  anon_captain uuid := gen_random_uuid();
  anon_admin uuid := gen_random_uuid();
  anon_open_captain uuid := gen_random_uuid();
  anon_guesser uuid := gen_random_uuid();
  org_id uuid;
  cup_id uuid;
  open_cup_id uuid;
  new_team_id uuid;
  first_team_id uuid;
  second_team_id uuid;
  open_team_id uuid;
  referee_seat public.invites%rowtype;
  admin_seat public.invites%rowtype;
  helper_seat public.invites%rowtype;
  regenerated public.invites%rowtype;
  first_captain_code text;
  open_slot public.invites%rowtype;
  outcome jsonb;
  status_row record;
  i integer;
begin
  insert into auth.users (id, email, raw_user_meta_data, is_anonymous)
  values
    (organizer, organizer::text || '@example.invalid', '{"full_name":"Organizer"}', false),
    (google_helper, google_helper::text || '@example.invalid', '{"full_name":"Google Helper"}', false),
    -- A client-controlled metadata e-mail must not reach profiles.
    (anon_referee, null, jsonb_build_object('email', organizer::text || '@example.invalid'), true),
    (anon_referee_2, null, '{}', true),
    (anon_captain, null, '{}', true),
    (anon_admin, null, '{}', true),
    (anon_open_captain, null, '{}', true),
    (anon_guesser, null, '{}', true);

  if (select email from public.profiles where id = anon_referee) is not null then
    raise exception 'Metadata e-mail was copied into an anonymous profile';
  end if;

  -- Anonymous sessions cannot create organizations.
  perform set_config('request.jwt.claims', jsonb_build_object('sub', anon_referee, 'role', 'authenticated', 'aal', 'aal1', 'is_anonymous', true)::text, true);
  set local role authenticated;
  begin
    perform public.create_organization('Anon Liga', 'anon-' || replace(anon_referee::text, '-', ''));
    raise exception 'Anonymous user created an organization';
  exception when others then
    if sqlerrm not like '%organization_requires_google_account%' then raise; end if;
  end;

  -- The organizer needs a subscription before tournaments or invites.
  perform set_config('request.jwt.claims', jsonb_build_object('sub', organizer, 'role', 'authenticated', 'aal', 'aal1', 'is_anonymous', false)::text, true);
  org_id := public.create_organization('Invite Liga', 'invite-' || replace(organizer::text, '-', ''));
  begin
    insert into public.tournaments (organization_id, name, season, status, created_by)
    values (org_id, 'No Plan Cup', '2026', 'draft', organizer);
    raise exception 'Tournament created without a subscription';
  exception when others then
    if sqlerrm not like '%subscription_required%' then raise; end if;
  end;
  begin
    perform public.create_staff_invite(org_id, 'referee');
    raise exception 'Staff invite created without a subscription';
  exception when others then
    if sqlerrm not like '%subscription_required%' then raise; end if;
  end;
  select * into status_row from public.get_subscription_status(org_id);
  if status_row.access <> 'none' or status_row.plan_code is not null then
    raise exception 'Unpaid organization reported %', status_row.access;
  end if;

  reset role;
  perform private.activate_subscription(org_id, 'amateur_7d');
  -- This test creates two tournaments; tournament-limit-regression covers the limit.
  update public.subscriptions set tournament_limit = 2 where organization_id = org_id;
  if private.organization_access(org_id) <> 'full' then
    raise exception 'Activated subscription does not give full access';
  end if;

  perform set_config('request.jwt.claims', jsonb_build_object('sub', organizer, 'role', 'authenticated', 'aal', 'aal1', 'is_anonymous', false)::text, true);
  set local role authenticated;
  select * into status_row from public.get_subscription_status(org_id);
  if status_row.access <> 'full' or status_row.team_limit <> 8 or status_row.staff_invite_limit <> 7 then
    raise exception 'Subscription status is wrong: % % %', status_row.access, status_row.team_limit, status_row.staff_invite_limit;
  end if;

  insert into public.tournaments (organization_id, name, season, status, created_by)
  values (org_id, 'Invite Cup', '2026', 'draft', organizer)
  returning id into cup_id;

  -- 8 teams (the plan limit) each get a captain code; a 9th team is refused.
  for i in 1..8 loop
    insert into public.teams (organization_id, tournament_id, name, short_name, group_name)
    values (org_id, cup_id, 'Team ' || i, 'T' || i, 'A')
    returning id into new_team_id;
    if i = 1 then first_team_id := new_team_id; end if;
    if i = 2 then second_team_id := new_team_id; end if;
  end loop;
  if (
    select count(*) from public.invites
    where tournament_id = cup_id and kind = 'captain' and team_id is not null and code ~ '^[A-HJKMNP-Z2-9]{10}$'
  ) <> 8 then
    raise exception 'Teams did not get captain invite codes';
  end if;
  begin
    insert into public.teams (organization_id, tournament_id, name, short_name, group_name)
    values (org_id, cup_id, 'Team 9', 'T9', 'A');
    raise exception 'Ninth team exceeded the plan limit';
  exception when others then
    if sqlerrm not like '%team_limit_reached%' then raise; end if;
  end;

  -- SVG crests are refused; PNG paths are accepted for admins.
  if private.can_write_team_crest(org_id::text || '/' || first_team_id::text || '.svg') then
    raise exception 'SVG crest path was accepted';
  end if;
  if not private.can_write_team_crest(org_id::text || '/' || first_team_id::text || '.png') then
    raise exception 'Admin cannot upload a PNG crest';
  end if;

  -- 7 staff seats; the 8th is refused.
  select * into referee_seat from public.create_staff_invite(org_id, 'referee');
  select * into admin_seat from public.create_staff_invite(org_id, 'admin');
  select * into helper_seat from public.create_staff_invite(org_id, 'admin');
  for i in 4..7 loop
    perform public.create_staff_invite(org_id, 'referee');
  end loop;
  begin
    perform public.create_staff_invite(org_id, 'referee');
    raise exception 'Eighth staff seat exceeded the plan limit';
  exception when others then
    if sqlerrm not like '%staff_invite_limit_reached%' then raise; end if;
  end;
  begin
    perform public.create_staff_invite(org_id, 'captain');
    raise exception 'Captain role was accepted for a staff seat';
  exception when others then
    if sqlerrm not like '%invalid_staff_role%' and sqlerrm not like '%staff_invite_limit_reached%' then raise; end if;
  end;

  -- Members are no longer inserted directly (only through invites).
  begin
    insert into public.organization_members (organization_id, user_id, role, status)
    values (org_id, google_helper, 'admin', 'active');
    raise exception 'Admin inserted a membership directly';
  exception when insufficient_privilege then
    null;
  end;

  -- An anonymous session redeems the referee code (format-insensitive) and sets a name.
  perform set_config('request.jwt.claims', jsonb_build_object('sub', anon_referee, 'role', 'authenticated', 'aal', 'aal1', 'is_anonymous', true)::text, true);
  outcome := public.redeem_invite(lower(substr(referee_seat.code, 1, 5) || ' - ' || substr(referee_seat.code, 6)), '  Hakam Ali  ');
  if outcome ->> 'status' <> 'ok' or outcome ->> 'kind' <> 'staff' or outcome ->> 'role' <> 'referee' then
    raise exception 'Referee code was not redeemed: %', outcome;
  end if;
  outcome := public.redeem_invite(referee_seat.code);
  if outcome ->> 'status' <> 'ok' then
    raise exception 'Redeeming the same code twice failed: %', outcome;
  end if;
  begin
    insert into public.tournaments (organization_id, name, season, status, created_by)
    values (org_id, 'Referee Cup', '2026', 'draft', anon_referee);
    raise exception 'Referee created a tournament';
  exception when others then
    if sqlerrm not like '%tournament_creation_requires_organizer%' and sqlerrm not like '%row-level security%' then raise; end if;
  end;

  reset role;
  if not exists (
    select 1 from public.organization_members
    where organization_id = org_id and user_id = anon_referee and role = 'referee' and status = 'active'
  ) then
    raise exception 'Redeemed referee has no membership';
  end if;
  if (select full_name from public.profiles where id = anon_referee) <> 'Hakam Ali' then
    raise exception 'Display name was not saved';
  end if;

  -- The same code on another device moves the seat.
  perform set_config('request.jwt.claims', jsonb_build_object('sub', anon_referee_2, 'role', 'authenticated', 'aal', 'aal1', 'is_anonymous', true)::text, true);
  set local role authenticated;
  outcome := public.redeem_invite(referee_seat.code);
  if outcome ->> 'status' <> 'ok' then
    raise exception 'Seat transfer failed: %', outcome;
  end if;
  reset role;
  if exists (select 1 from public.organization_members where organization_id = org_id and user_id = anon_referee)
    or not exists (select 1 from public.organization_members where organization_id = org_id and user_id = anon_referee_2) then
    raise exception 'Seat transfer left the wrong membership';
  end if;

  -- Wrong codes are counted; the 11th attempt within 15 minutes is refused.
  perform set_config('request.jwt.claims', jsonb_build_object('sub', anon_guesser, 'role', 'authenticated', 'aal', 'aal1', 'is_anonymous', true)::text, true);
  set local role authenticated;
  for i in 1..10 loop
    outcome := public.redeem_invite('ZZZZZ-ZZZZ' || i::text);
    if outcome ->> 'status' <> 'not_found' then
      raise exception 'Unknown code returned %', outcome;
    end if;
  end loop;
  outcome := public.redeem_invite(admin_seat.code);
  if outcome ->> 'status' <> 'rate_limited' then
    raise exception 'Attempt limit not enforced: %', outcome;
  end if;

  -- Captain of team 1 manages only that roster.
  reset role;
  select code into first_captain_code from public.invites where team_id = first_team_id;
  perform set_config('request.jwt.claims', jsonb_build_object('sub', anon_captain, 'role', 'authenticated', 'aal', 'aal1', 'is_anonymous', true)::text, true);
  set local role authenticated;
  outcome := public.redeem_invite(first_captain_code, 'Sardor');
  if outcome ->> 'status' <> 'ok' or outcome ->> 'kind' <> 'captain' or (outcome ->> 'team_id')::uuid <> first_team_id then
    raise exception 'Captain code was not redeemed: %', outcome;
  end if;
  insert into public.players (organization_id, tournament_id, team_id, full_name)
  values (org_id, cup_id, first_team_id, 'Player One');
  begin
    insert into public.players (organization_id, tournament_id, team_id, full_name)
    values (org_id, cup_id, second_team_id, 'Intruder');
    raise exception 'Captain wrote to another team';
  exception when insufficient_privilege then
    null;
  end;
  if (select count(*) from public.get_captain_seats()) <> 1 then
    raise exception 'Captain portal did not list the seat';
  end if;
  -- Captains manage their team in every tournament (renaming only while it is a draft).
  begin
    perform public.save_captain_team((select invite_id from public.get_captain_seats() limit 1), 'Renamed', 'RN');
  exception when others then
    if sqlerrm not like '%teams_can_only_be_added_while_tournament_is_draft%' then raise; end if;
  end;

  -- The organizer cannot take a captain code.
  perform set_config('request.jwt.claims', jsonb_build_object('sub', organizer, 'role', 'authenticated', 'aal', 'aal1', 'is_anonymous', false)::text, true);
  outcome := public.redeem_invite(first_captain_code);
  if outcome ->> 'status' <> 'member_cannot_be_captain' then
    raise exception 'Organizer redeemed a captain code: %', outcome;
  end if;

  -- An anonymous admin helper manages data but cannot create tournaments.
  perform set_config('request.jwt.claims', jsonb_build_object('sub', anon_admin, 'role', 'authenticated', 'aal', 'aal1', 'is_anonymous', true)::text, true);
  outcome := public.redeem_invite(admin_seat.code);
  if outcome ->> 'status' <> 'ok' then
    raise exception 'Admin seat was not redeemed: %', outcome;
  end if;
  update public.teams set short_name = 'T2X' where id = second_team_id;
  begin
    insert into public.tournaments (organization_id, name, season, status, created_by)
    values (org_id, 'Helper Cup', '2026', 'draft', anon_admin);
    raise exception 'Anonymous admin created a tournament';
  exception when others then
    if sqlerrm not like '%tournament_creation_requires_organizer%' then raise; end if;
  end;

  -- A Google account on a staff seat is still not the organizer.
  perform set_config('request.jwt.claims', jsonb_build_object('sub', google_helper, 'role', 'authenticated', 'aal', 'aal1', 'is_anonymous', false)::text, true);
  outcome := public.redeem_invite(helper_seat.code);
  if outcome ->> 'status' <> 'ok' then
    raise exception 'Google helper seat was not redeemed: %', outcome;
  end if;
  begin
    insert into public.tournaments (organization_id, name, season, status, created_by)
    values (org_id, 'Google Helper Cup', '2026', 'draft', google_helper);
    raise exception 'Staff seat holder created a tournament';
  exception when others then
    if sqlerrm not like '%tournament_creation_requires_organizer%' then raise; end if;
  end;

  -- Captains enter their own teams in a captain-mode tournament.
  perform set_config('request.jwt.claims', jsonb_build_object('sub', organizer, 'role', 'authenticated', 'aal', 'aal1', 'is_anonymous', false)::text, true);
  insert into public.tournaments (organization_id, name, season, status, created_by, team_entry_mode)
  values (org_id, 'Open Cup', '2026', 'draft', organizer, 'captain')
  returning id into open_cup_id;
  perform public.create_captain_invites(open_cup_id, 2);
  begin
    perform public.create_captain_invites(open_cup_id, 7);
    raise exception 'Captain slots exceeded the team limit';
  exception when others then
    if sqlerrm not like '%team_limit_reached%' then raise; end if;
  end;
  begin
    perform public.create_captain_invites(cup_id, 1);
    raise exception 'Captain slots created in an organizer-mode tournament';
  exception when others then
    if sqlerrm not like '%team_entry_by_organizer%' then raise; end if;
  end;

  reset role;
  select * into open_slot from public.invites where tournament_id = open_cup_id and team_id is null order by created_at limit 1;
  perform set_config('request.jwt.claims', jsonb_build_object('sub', anon_open_captain, 'role', 'authenticated', 'aal', 'aal1', 'is_anonymous', true)::text, true);
  set local role authenticated;
  outcome := public.redeem_invite(open_slot.code);
  if outcome ->> 'status' <> 'ok' or outcome ->> 'team_id' is not null then
    raise exception 'Open captain slot was not redeemed: %', outcome;
  end if;
  open_team_id := public.save_captain_team(open_slot.id, '  Lions  ', 'lio');
  if open_team_id is null then
    raise exception 'Captain team was not created';
  end if;
  perform public.save_captain_team(open_slot.id, 'Lions FC', 'LFC');
  if not private.can_write_team_crest(org_id::text || '/' || open_team_id::text || '.webp') then
    raise exception 'Captain cannot upload their own crest';
  end if;
  begin
    perform public.save_captain_team(open_slot.id, 'Lions FC', 'LFC', 'https://evil.example/x.png');
    raise exception 'Foreign crest URL was accepted';
  exception when others then
    if sqlerrm not like '%invalid_team_crest%' then raise; end if;
  end;

  reset role;
  if (select team_id from public.invites where id = open_slot.id) is distinct from open_team_id then
    raise exception 'Captain invite was not bound to the new team';
  end if;
  if (select count(*) from public.invites where tournament_id = open_cup_id) <> 2 then
    raise exception 'A second invite was issued for a captain-entered team';
  end if;
  if (select name || '/' || short_name from public.teams where id = open_team_id) <> 'Lions FC/LFC' then
    raise exception 'Captain could not rename their team';
  end if;

  perform set_config('request.jwt.claims', jsonb_build_object('sub', organizer, 'role', 'authenticated', 'aal', 'aal1', 'is_anonymous', false)::text, true);
  set local role authenticated;
  begin
    update public.tournaments set team_entry_mode = 'organizer' where id = open_cup_id;
    raise exception 'Team entry mode changed after captains joined';
  exception when others then
    if sqlerrm not like '%team_entry_mode_locked%' then raise; end if;
  end;

  -- Regenerating a code detaches the holder; team invites cannot be deleted.
  select * into regenerated from public.regenerate_invite_code(referee_seat.id);
  if regenerated.code = referee_seat.code or regenerated.holder_user_id is not null then
    raise exception 'Regenerated invite kept the old code or holder';
  end if;
  begin
    perform public.delete_invite((select id from public.invites where team_id = first_team_id));
    raise exception 'Team captain invite was deleted';
  exception when others then
    if sqlerrm not like '%team_invite_cannot_be_deleted%' then raise; end if;
  end;
  perform public.update_staff_invite_role(helper_seat.id, 'referee');
  perform public.delete_invite(admin_seat.id);

  reset role;
  if exists (select 1 from public.organization_members where organization_id = org_id and user_id = anon_referee_2) then
    raise exception 'Regenerating a seat kept the old holder membership';
  end if;
  if exists (select 1 from public.organization_members where organization_id = org_id and user_id = anon_admin) then
    raise exception 'Deleting a seat kept the holder membership';
  end if;
  if (select role from public.organization_members where organization_id = org_id and user_id = google_helper) <> 'referee' then
    raise exception 'Seat role change did not reach the membership';
  end if;

  -- Expired: 2 days read-only (codes still work for viewing), then closed.
  update public.subscriptions
     set starts_at = now() - interval '10 days', expires_at = now() - interval '1 day'
   where organization_id = org_id;
  perform set_config('request.jwt.claims', jsonb_build_object('sub', organizer, 'role', 'authenticated', 'aal', 'aal1', 'is_anonymous', false)::text, true);
  set local role authenticated;
  select * into status_row from public.get_subscription_status(org_id);
  if status_row.access <> 'read_only' or status_row.read_only_until <= now() then
    raise exception 'Expired subscription is not read-only: %', status_row.access;
  end if;
  begin
    update public.teams set short_name = 'RO' where id = second_team_id;
    raise exception 'Read-only organization accepted a write';
  exception when others then
    if sqlerrm not like '%subscription_required%' then raise; end if;
  end;
  perform set_config('request.jwt.claims', jsonb_build_object('sub', anon_referee, 'role', 'authenticated', 'aal', 'aal1', 'is_anonymous', true)::text, true);
  outcome := public.redeem_invite(regenerated.code);
  if outcome ->> 'status' <> 'ok' then
    raise exception 'Code did not work during the read-only window: %', outcome;
  end if;
  perform set_config('request.jwt.claims', jsonb_build_object('sub', anon_captain, 'role', 'authenticated', 'aal', 'aal1', 'is_anonymous', true)::text, true);
  begin
    insert into public.players (organization_id, tournament_id, team_id, full_name)
    values (org_id, cup_id, first_team_id, 'Late Player');
    raise exception 'Captain wrote during the read-only window';
  exception when others then
    if sqlerrm not like '%subscription_required%' then raise; end if;
  end;

  reset role;
  update public.subscriptions set expires_at = now() - interval '3 days' where organization_id = org_id;
  perform set_config('request.jwt.claims', jsonb_build_object('sub', anon_referee_2, 'role', 'authenticated', 'aal', 'aal1', 'is_anonymous', true)::text, true);
  set local role authenticated;
  outcome := public.redeem_invite(regenerated.code);
  if outcome ->> 'status' <> 'subscription_inactive' then
    raise exception 'Closed organization accepted a code: %', outcome;
  end if;

  reset role;
  if to_regclass('public.team_captain_invites') is not null
    or exists (
      select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public'
        and p.proname in ('add_organization_member', 'update_organization_member', 'remove_organization_member',
                          'find_organization_member_by_email', 'claim_captain_invite', 'reset_captain_invite', 'get_captain_teams')
    ) then
    raise exception 'Legacy member or captain RPCs still exist';
  end if;
end $$;
rollback;
