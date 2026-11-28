-- claim_captain_invite refuses active organization members, but nothing stopped
-- the reverse: a claimed captain could be added (or create an organization)
-- and hold both roles. Enforce the rule on every path that writes an active
-- membership (add_organization_member, update_organization_member,
-- create_organization, and direct writes).

create or replace function private.guard_captain_not_organization_member()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status = 'active'::public.membership_status
    and (tg_op = 'INSERT' or old.status is distinct from new.status or old.user_id is distinct from new.user_id)
    and exists (
      select 1
      from public.team_captain_invites
      where captain_user_id = new.user_id
    ) then
    raise exception using
      errcode = '42501',
      message = 'captain_cannot_be_organization_member';
  end if;

  return new;
end;
$$;

revoke all on function private.guard_captain_not_organization_member() from public, anon, authenticated;

drop trigger if exists organization_members_captain_exclusive on public.organization_members;
create trigger organization_members_captain_exclusive
  before insert or update of status, user_id on public.organization_members
  for each row execute function private.guard_captain_not_organization_member();
