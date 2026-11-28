-- Promo codes are managed from /admin: only the platform admin lists, creates and switches
-- them; codes are normalized like get_pricing_quote does; bad input is refused; a new code
-- works in quotes at once; anon can read the public price list. Run with the Supabase SQL
-- editor/connector as postgres. All fixtures roll back.
begin;
do $$
declare
  admin_id uuid := gen_random_uuid();
  organizer uuid := gen_random_uuid();
  created public.promo_codes%rowtype;
  quote record;
  listed integer;
begin
  insert into auth.users (id, email, raw_user_meta_data, is_anonymous)
  values (admin_id, admin_id::text || '@example.invalid', '{}', false),
         (organizer, organizer::text || '@example.invalid', '{}', false);
  insert into private.platform_admins (user_id) values (admin_id);

  -- anon reads the public price list.
  perform set_config('request.jwt.claims', jsonb_build_object('role', 'anon')::text, true);
  set local role anon;
  if (select count(*) from public.list_pricing_plans()) = 0 then
    raise exception 'anon should see the price list';
  end if;
  reset role;

  -- A signed-in organizer is not the platform admin.
  perform set_config('request.jwt.claims', jsonb_build_object('sub', organizer, 'role', 'authenticated', 'aal', 'aal1', 'is_anonymous', false)::text, true);
  set local role authenticated;
  begin
    perform public.admin_create_promo_code('HACK10', 'percent', 10);
    raise exception 'a non-admin created a promo code';
  exception when insufficient_privilege then null;
  end;
  begin
    perform * from public.admin_list_promo_codes();
    raise exception 'a non-admin listed promo codes';
  exception when insufficient_privilege then null;
  end;
  reset role;

  perform set_config('request.jwt.claims', jsonb_build_object('sub', admin_id, 'role', 'authenticated', 'aal', 'aal1', 'is_anonymous', false)::text, true);
  set local role authenticated;

  created := public.admin_create_promo_code('  bahor-25 ', 'percent', 25, 'amateur_15d', 2, null, null);
  if created.code <> 'BAHOR-25' or not created.is_active then
    raise exception 'the code should be stored upper case and active, got %', created.code;
  end if;

  begin
    perform public.admin_create_promo_code('bahor-25', 'fixed', 1000);
    raise exception 'a duplicate code was accepted';
  exception when unique_violation then null;
  end;
  begin
    perform public.admin_create_promo_code('A B', 'percent', 10);
    raise exception 'a code with a space was accepted';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.admin_create_promo_code('OVER100', 'percent', 150);
    raise exception 'a 150 percent discount was accepted';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.admin_create_promo_code('HALF', 'fixed', 1000.5);
    raise exception 'a fractional amount was accepted';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.admin_create_promo_code('NOPLAN', 'fixed', 1000, 'no_such_plan');
    raise exception 'an unknown plan was accepted';
  exception when invalid_parameter_value then null;
  end;

  select count(*) into listed from public.admin_list_promo_codes() where code = 'BAHOR-25' and redeemed = 0 and reserved = 0;
  if listed <> 1 then
    raise exception 'the new code should be listed with no uses';
  end if;
  reset role;

  -- The quote applies the new code at once, and not after it is switched off.
  select * into quote from public.get_pricing_quote('amateur_15d', 'Bahor-25');
  if not quote.promo_valid or quote.discount_uzs <> round(quote.base_price_uzs * 0.25) then
    raise exception 'the new code should give 25 percent, got %', quote.discount_uzs;
  end if;

  set local role authenticated;
  perform public.admin_set_promo_code_active(created.id, false);
  reset role;
  select * into quote from public.get_pricing_quote('amateur_15d', 'BAHOR-25');
  if quote.promo_valid then
    raise exception 'a switched-off code still applies';
  end if;

  raise notice 'promo-admin regression passed';
end;
$$;
rollback;
