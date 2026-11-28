-- Two low-severity audit findings (docs/audit-2026-10-13.md #5, #14).
--
-- 1. teams.crest_url accepted any URL: save_captain_team only looked for
--    "/team-crests/<org>/<team>." anywhere in it, and organizers write the column
--    directly. A crest must now be this team's object in the public team-crests bucket
--    of a Supabase project (what uploadTeamCrest stores, with its ?v= cache buster).
--    A custom Supabase domain would need this check widened.
alter table public.teams
  add constraint teams_crest_url_storage_check check (
    crest_url is null
    or crest_url ~ (
      '^https://[a-z0-9]+\.supabase\.co/storage/v1/object/public/team-crests/'
      || organization_id::text || '/' || id::text
      || '\.(png|jpg|webp)(\?v=[0-9]+)?$'
    )
  );

-- 2. Every first code attempt signs the browser in anonymously, so mistyped codes left
--    anonymous users without a seat or membership behind for good. They are deleted a
--    week after their last sign-in (profiles cascade; payment and promo rows only keep
--    a null author, and anonymous users never create those).
create or replace function private.purge_orphan_anonymous_users()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  removed integer;
begin
  delete from auth.users as account
  where account.is_anonymous
    and coalesce(account.last_sign_in_at, account.created_at) < now() - interval '7 days'
    and not exists (select 1 from public.invites where holder_user_id = account.id)
    and not exists (select 1 from public.organization_members where user_id = account.id);
  get diagnostics removed = row_count;
  return removed;
end;
$$;

revoke all on function private.purge_orphan_anonymous_users() from public, anon, authenticated;

select cron.schedule(
  'purge-orphan-anonymous-users',
  '41 3 * * *',
  'select private.purge_orphan_anonymous_users();'
);
