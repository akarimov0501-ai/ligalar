-- Public downloads, scoped admin writes; no anonymous object listing.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('team-crests', 'team-crests', true, 2097152,
  array['image/png', 'image/jpeg', 'image/webp', 'image/svg+xml'])
on conflict (id) do nothing;

create or replace function private.can_write_team_crest(object_name text)
returns boolean
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  organization_part uuid;
  team_part uuid;
begin
  if not private.mfa_access_allowed() or object_name is null
    or object_name !~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.(png|jpg|webp|svg)$' then
    return false;
  end if;
  begin
    organization_part := split_part(object_name, '/', 1)::uuid;
    team_part := split_part(split_part(object_name, '/', 2), '.', 1)::uuid;
  exception when invalid_text_representation then
    return false;
  end;
  return public.has_organization_role(organization_part, array['admin']::public.app_role[])
    and exists (select 1 from public.teams where id = team_part and organization_id = organization_part);
end;
$$;
revoke all on function private.can_write_team_crest(text) from public, anon, authenticated, service_role;
grant execute on function private.can_write_team_crest(text) to authenticated;

create policy team_crests_select_admin on storage.objects for select to authenticated
using (bucket_id = 'team-crests' and private.can_write_team_crest(name));
create policy team_crests_insert_admin on storage.objects for insert to authenticated
with check (bucket_id = 'team-crests' and private.can_write_team_crest(name));
create policy team_crests_update_admin on storage.objects for update to authenticated
using (bucket_id = 'team-crests' and private.can_write_team_crest(name))
with check (bucket_id = 'team-crests' and private.can_write_team_crest(name));
create policy team_crests_delete_admin on storage.objects for delete to authenticated
using (bucket_id = 'team-crests' and private.can_write_team_crest(name));
