-- E2E fixtures for the local Supabase stack (never the live project): an organizer
-- with an e-mail/password login (Google OAuth cannot run in CI), its organization
-- and a running amateur subscription. Run as postgres after `supabase start`.
do $$
declare
  owner_id uuid := '00000000-0000-4000-8000-00000000e2e1';
  org_id uuid;
begin
  insert into auth.users (
    instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
    raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
    confirmation_token, recovery_token, email_change_token_new, email_change, is_anonymous
  ) values (
    '00000000-0000-0000-0000-000000000000', owner_id, 'authenticated', 'authenticated',
    'e2e-organizer@example.test', extensions.crypt('e2e-password-123', extensions.gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}', '{"full_name":"E2E Tashkilotchi"}', now(), now(),
    '', '', '', '', false
  );
  insert into auth.identities (id, user_id, provider_id, provider, identity_data, last_sign_in_at, created_at, updated_at)
  values (
    gen_random_uuid(), owner_id, owner_id::text, 'email',
    jsonb_build_object('sub', owner_id::text, 'email', 'e2e-organizer@example.test', 'email_verified', true),
    now(), now(), now()
  );

  -- Onboarding as the organizer itself, like /onboarding does.
  perform set_config('request.jwt.claims', jsonb_build_object('sub', owner_id, 'role', 'authenticated', 'aal', 'aal1', 'is_anonymous', false)::text, true);
  set local role authenticated;
  org_id := public.create_organization('E2E Liga', 'e2e-liga');
  reset role;
  perform set_config('request.jwt.claims', '{}', true);

  perform private.activate_subscription(org_id, 'amateur_30d');
end;
$$;
