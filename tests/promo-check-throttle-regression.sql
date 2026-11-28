-- Promo checks need a Google account and are throttled per user; anon cannot quote.
-- Run with the Supabase SQL editor/connector as postgres. All fixtures roll back.
begin;
do $$
declare
  organizer uuid := gen_random_uuid();
  guest uuid := gen_random_uuid();
  org_id uuid;
  promo text := 'THR' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8));
  quote record;
  order_row public.payment_orders%rowtype;
  attempt integer;
begin
  insert into auth.users (id, email, raw_user_meta_data, is_anonymous)
  values
    (organizer, organizer::text || '@example.invalid', '{"full_name":"Throttle"}', false),
    (guest, null, '{}', true);
  insert into public.promo_codes (code, discount_type, discount_value) values (promo, 'percent', 20);

  -- anon can no longer call the definer quote over the REST API.
  if has_function_privilege('anon', 'public.get_pricing_quote(text, text)', 'execute')
    or has_function_privilege('authenticated', 'public.get_pricing_quote(text, text)', 'execute') then
    raise exception 'get_pricing_quote is still executable by API roles';
  end if;
  if has_function_privilege('anon', 'public.check_promo_code(text, text)', 'execute') then
    raise exception 'anon can call check_promo_code';
  end if;

  -- A code-only (anonymous) session cannot check promo codes.
  perform set_config('request.jwt.claims', jsonb_build_object('sub', guest, 'role', 'authenticated', 'aal', 'aal1', 'is_anonymous', true)::text, true);
  set local role authenticated;
  begin
    perform * from public.check_promo_code('amateur_7d', promo);
    raise exception 'Anonymous session checked a promo';
  exception when others then
    if sqlerrm not like '%promo_check_requires_account%' then raise; end if;
  end;

  -- An organizer gets the discount; a plain price quote needs no promo.
  perform set_config('request.jwt.claims', jsonb_build_object('sub', organizer, 'role', 'authenticated', 'aal', 'aal1', 'is_anonymous', false)::text, true);
  org_id := public.create_organization('Throttle Liga', 'throttle-' || replace(organizer::text, '-', ''));
  select * into quote from public.check_promo_code('amateur_7d', lower(promo));
  if not quote.promo_valid or quote.final_price_uzs >= quote.base_price_uzs then raise exception 'Valid promo was not applied'; end if;
  select * into quote from public.check_promo_code('amateur_7d', null);
  if quote.promo_valid or quote.final_price_uzs <> quote.base_price_uzs then raise exception 'Plain quote is wrong'; end if;

  -- 9 failed checks and 1 failed order make 10: the next check and order are refused.
  for attempt in 1..9 loop
    select * into quote from public.check_promo_code('amateur_7d', 'WRONG' || attempt);
    if quote.promo_valid then raise exception 'Wrong promo accepted'; end if;
  end loop;
  order_row := public.submit_payment_order(org_id, 'amateur_7d', 'WRONG-ORDER', 'card', null);
  if order_row.id is not null then raise exception 'Order with a wrong promo was created'; end if;
  if exists (select 1 from public.payment_orders where organization_id = org_id) then
    raise exception 'A failed promo left an order behind';
  end if;

  begin
    perform * from public.check_promo_code('amateur_7d', promo);
    raise exception 'Throttle did not stop the 11th check';
  exception when others then
    if sqlerrm not like '%promo_check_rate_limited%' then raise; end if;
  end;
  begin
    perform public.submit_payment_order(org_id, 'amateur_7d', promo, 'card', null);
    raise exception 'Throttle did not stop the order';
  exception when others then
    if sqlerrm not like '%promo_check_rate_limited%' then raise; end if;
  end;

  -- The throttle never blocks plain prices or orders without a promo.
  select * into quote from public.check_promo_code('amateur_7d', null);
  order_row := public.submit_payment_order(org_id, 'amateur_7d', null, 'card', null);
  if order_row.id is null then raise exception 'Order without a promo was refused'; end if;

  -- After 15 minutes the checks open again.
  reset role;
  update private.promo_check_failures set attempted_at = now() - interval '16 minutes' where user_id = organizer;
  set local role authenticated;
  select * into quote from public.check_promo_code('amateur_7d', promo);
  if not quote.promo_valid then raise exception 'Throttle did not reset'; end if;

  reset role;
  raise notice 'promo-check-throttle-regression: ok';
end;
$$;
rollback;
