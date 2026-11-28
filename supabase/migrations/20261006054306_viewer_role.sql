-- Read-only members who enter with a tournament's viewer code. Added on its
-- own because a new enum value cannot be used in the transaction that adds it.
alter type public.app_role add value if not exists 'viewer';
