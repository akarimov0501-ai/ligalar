-- Crest URLs must point at the team's own object in the team-crests bucket; anonymous
-- users without a seat or membership are purged a week after their last sign-in.
-- Run with the Supabase SQL editor/connector as postgres. All fixtures roll back.
begin;
do $$
declare
  organizer uuid := gen_random_uuid();
  stale_guest uuid := gen_random_uuid();
  fresh_guest uuid := gen_random_uuid();
  seated_guest uuid := gen_random_uuid();
  org_id uuid;
  cup_id uuid;
  team_id uuid;
  other_team_id uuid;
  base text;
  removed integer;
begin
  insert into auth.users (id, email, raw_user_meta_data, is_anonymous)
  values (organizer, organizer::text || '@example.invalid', '{"full_name":"Organizer"}', false);

  perform set_config('request.jwt.claims', jsonb_build_object('sub', organizer, 'role', 'authenticated', 'aal', 'aal1', 'is_anonymous', false)::text, true);
  set local role authenticated;
  org_id := public.create_organization('Crest Liga', 'crest-' || replace(organizer::text, '-', ''));
  reset role;
  perform private.activate_subscription(org_id, 'amateur_7d');
  set local role authenticated;
  insert into public.tournaments (organization_id, name, season, status, created_by)
  values (org_id, 'Crest Cup', '2026', 'draft', organizer) returning id into cup_id;
  insert into public.teams (organization_id, tournament_id, name, short_name, group_name)
  values (org_id, cup_id, 'Crest FC', 'CRE', 'A guruhi') returning id into team_id;
  insert into public.teams (organization_id, tournament_id, name, short_name, group_name)
  values (org_id, cup_id, 'Other FC', 'OTH', 'A guruhi') returning id into other_team_id;

  -- The team's own upload (with or without the cache buster) is accepted.
  base := 'https://yourprojectref.supabase.co/storage/v1/object/public/team-crests/' || org_id || '/';
  update public.teams set crest_url = base || team_id || '.png?v=1791875009197' where id = team_id;
  update public.teams set crest_url = base || team_id || '.webp' where id = team_id;
  update public.teams set crest_url = null where id = team_id;

  -- Another host, another team's file, or an unknown extension is refused.
  begin
    update public.teams set crest_url = 'https://evil.example/x/team-crests/' || org_id || '/' || team_id || '.png' where id = team_id;
    raise exception 'Foreign host accepted as crest';
  exception when check_violation then
    if sqlerrm not like '%teams_crest_url_storage_check%' then raise; end if;
  end;
  begin
    update public.teams set crest_url = base || other_team_id || '.png' where id = team_id;
    raise exception 'Another team''s crest accepted';
  exception when check_violation then null;
  end;
  begin
    update public.teams set crest_url = base || team_id || '.svg' where id = team_id;
    raise exception 'SVG crest accepted';
  exception when check_violation then null;
  end;

  -- Anonymous cleanup: only stale accounts without a seat or membership go.
  reset role;
  insert into auth.users (id, is_anonymous, created_at, last_sign_in_at)
  values (stale_guest, true, now() - interval '10 days', now() - interval '10 days'),
         (fresh_guest, true, now() - interval '10 days', now() - interval '2 days'),
         (seated_guest, true, now() - interval '10 days', now() - interval '10 days');
  insert into public.invites (organization_id, tournament_id, kind, code, holder_user_id, claimed_at)
  values (org_id, cup_id, 'captain', private.new_invite_code(), seated_guest, now());

  removed := private.purge_orphan_anonymous_users();
  if removed < 1 or exists (select 1 from auth.users where id = stale_guest) then
    raise exception 'Stale anonymous user was not purged';
  end if;
  if not exists (select 1 from auth.users where id = fresh_guest) then raise exception 'Recently active guest purged'; end if;
  if not exists (select 1 from auth.users where id = seated_guest) then raise exception 'Guest with a seat purged'; end if;
  if not exists (select 1 from auth.users where id = organizer) then raise exception 'Organizer purged'; end if;

  begin
    set local role authenticated;
    perform private.purge_orphan_anonymous_users();
    raise exception 'Authenticated user ran the purge';
  exception when insufficient_privilege then null;
  end;
  reset role;
  if not exists (select 1 from cron.job where jobname = 'purge-orphan-anonymous-users') then
    raise exception 'Purge cron job is missing';
  end if;

  raise notice 'crest-url-anonymous-cleanup-regression: ok';
end;
$$;
rollback;
