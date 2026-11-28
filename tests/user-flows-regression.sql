-- End-to-end user flows at the database level: onboarding, captain portal and
-- invite seats. Run with the Supabase SQL editor/connector as postgres.
-- All fixtures roll back. Invite and subscription edge cases are covered in
-- invite-subscription-regression.sql.
begin;
do $$
declare
  owner_id uuid := gen_random_uuid();
  captain_id uuid := gen_random_uuid();
  referee_id uuid := gen_random_uuid();
  org_id uuid;
  cup_id uuid;
  team_a uuid;
  team_b uuid;
  code_a text;
  code_b text;
  referee_seat public.invites%rowtype;
  rotated public.invites%rowtype;
  outcome jsonb;
  i integer;
begin
  insert into auth.users (id, email, raw_user_meta_data, is_anonymous)
  values (owner_id, owner_id::text || '@example.invalid', '{"full_name":"Flow Owner"}', false),
    (captain_id, null, '{}', true),
    (referee_id, null, '{}', true);
  if (select email from public.profiles where id = owner_id) is distinct from owner_id::text || '@example.invalid' then
    raise exception 'Signup did not create a profile with email';
  end if;

  -- Onboarding: the first organization makes the caller its active admin.
  perform set_config('request.jwt.claims', jsonb_build_object('sub', owner_id, 'role', 'authenticated', 'aal', 'aal1', 'is_anonymous', false)::text, true);
  set local role authenticated;
  org_id := public.create_organization('Flow Liga', 'flow-' || replace(owner_id::text, '-', ''));
  if not exists (
    select 1 from public.organization_members
    where organization_id = org_id and user_id = owner_id and role = 'admin' and status = 'active'
  ) then
    raise exception 'Onboarding did not create an active admin membership';
  end if;
  begin
    perform public.create_organization('Second Liga', 'second-' || replace(owner_id::text, '-', ''));
    raise exception 'Second organization was allowed';
  exception when others then
    if sqlerrm not like '%already_has_organization%' then raise; end if;
  end;

  reset role;
  perform private.activate_subscription(org_id, 'amateur_30d');
  set local role authenticated;

  -- Admin sets up a tournament with two teams.
  -- Same column set the app sends; `id` is not insertable by authenticated users.
  insert into public.tournaments (organization_id, name, season, status, created_by)
  values (org_id, 'Flow Cup', '2026', 'draft', owner_id)
  returning id into cup_id;
  update public.tournaments set roster_limit = 5 where id = cup_id;
  insert into public.teams (organization_id, tournament_id, name, short_name, group_name)
  values (org_id, cup_id, 'Alpha', 'ALP', 'A') returning id into team_a;
  insert into public.teams (organization_id, tournament_id, name, short_name, group_name)
  values (org_id, cup_id, 'Beta', 'BET', 'A') returning id into team_b;
  select code into code_a from public.invites where team_id = team_a;
  select code into code_b from public.invites where team_id = team_b;
  if code_a is null or code_b is null then raise exception 'Invite codes not created for new teams'; end if;

  select * into referee_seat from public.create_staff_invite(org_id, 'referee');

  -- Captain enters team A's code and manages only its roster.
  perform set_config('request.jwt.claims', jsonb_build_object('sub', captain_id, 'role', 'authenticated', 'aal', 'aal1', 'is_anonymous', true)::text, true);
  outcome := public.redeem_invite(code_a, 'Captain');
  if outcome ->> 'status' <> 'ok' then raise exception 'Captain code was not accepted: %', outcome; end if;
  if (select count(*) from public.get_captain_seats()) <> 1 then raise exception 'Captain team not visible'; end if;
  if exists (select 1 from public.invites where team_id = team_b) then raise exception 'Captain can read other invite codes'; end if;
  for i in 1..5 loop
    insert into public.players (organization_id, tournament_id, team_id, full_name, shirt_number)
    values (org_id, cup_id, team_a, 'Player ' || i, i);
  end loop;
  begin
    insert into public.players (organization_id, tournament_id, team_id, full_name, shirt_number)
    values (org_id, cup_id, team_a, 'Player 6', 6);
    raise exception 'Roster limit not enforced';
  exception when check_violation then null;
  end;
  begin
    insert into public.players (organization_id, tournament_id, team_id, full_name)
    values (org_id, cup_id, team_b, 'Intruder');
    raise exception 'Captain wrote to another team';
  exception when insufficient_privilege then null;
  end;

  -- The referee seat becomes an active membership.
  perform set_config('request.jwt.claims', jsonb_build_object('sub', referee_id, 'role', 'authenticated', 'aal', 'aal1', 'is_anonymous', true)::text, true);
  outcome := public.redeem_invite(referee_seat.code, 'Referee');
  if outcome ->> 'status' <> 'ok' then raise exception 'Referee code was not accepted: %', outcome; end if;
  if not exists (select 1 from public.organization_members where organization_id = org_id and user_id = referee_id and role = 'referee' and status = 'active') then
    raise exception 'Referee membership missing';
  end if;

  -- Regenerating a team's code detaches the captain and retires the old code.
  perform set_config('request.jwt.claims', jsonb_build_object('sub', owner_id, 'role', 'authenticated', 'aal', 'aal1', 'is_anonymous', false)::text, true);
  select * into rotated from public.regenerate_invite_code((select id from public.invites where team_id = team_a));
  if rotated.code = code_a or rotated.holder_user_id is not null then raise exception 'Invite code not rotated'; end if;
  perform set_config('request.jwt.claims', jsonb_build_object('sub', captain_id, 'role', 'authenticated', 'aal', 'aal1', 'is_anonymous', true)::text, true);
  if (select count(*) from public.get_captain_seats()) <> 0 then raise exception 'Captain still attached after reset'; end if;
  outcome := public.redeem_invite(code_a);
  if outcome ->> 'status' <> 'not_found' then raise exception 'Old invite code still valid: %', outcome; end if;

  reset role;
  perform set_config('request.jwt.claims', '{}', true);
end;
$$;
rollback;
select 'User flow regression passed; fixtures rolled back.' as result;
