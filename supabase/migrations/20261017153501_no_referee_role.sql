-- The referee role is not used: there is no UI to assign referees to matches, so a
-- referee seat could never enter a result. No membership or seat may hold it any more.
-- The enum value stays (removing an enum value would rewrite every column using it).

alter table public.organization_members
  add constraint organization_members_no_referee_check check (role <> 'referee'::public.app_role);

alter table public.invites
  add constraint invites_no_referee_check check (role is distinct from 'referee'::public.app_role);
