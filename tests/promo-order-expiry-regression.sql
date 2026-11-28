-- Promo limits held by open orders, and expiry of orders never marked as
-- paid. Run with the Supabase SQL editor/connector as postgres. All fixtures
-- roll back.
begin;
do $$
declare
  first_organizer uuid := gen_random_uuid();
  second_organizer uuid := gen_random_uuid();
  owner uuid := gen_random_uuid();
  first_org uuid;
  second_org uuid;
  promo text := 'RACE' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8));
  first_order public.payment_orders%rowtype;
  second_order public.payment_orders%rowtype;
  paid_order public.payment_orders%rowtype;
  order_row public.payment_orders%rowtype;
  quote record;
  expired_count integer;
begin
  insert into auth.users (id, email, raw_user_meta_data, is_anonymous)
  values
    (first_organizer, first_organizer::text || '@example.invalid', '{"full_name":"First"}', false),
    (second_organizer, second_organizer::text || '@example.invalid', '{"full_name":"Second"}', false),
    (owner, owner::text || '@example.invalid', '{"full_name":"Owner"}', false);
  insert into private.platform_admins (user_id) values (owner);
  insert into public.promo_codes (code, discount_type, discount_value, max_redemptions)
  values (promo, 'percent', 10, 1);

  perform set_config('request.jwt.claims', jsonb_build_object('sub', first_organizer, 'role', 'authenticated', 'aal', 'aal1', 'is_anonymous', false)::text, true);
  set local role authenticated;
  first_org := public.create_organization('Promo Liga A', 'promo-a-' || replace(first_organizer::text, '-', ''));
  perform set_config('request.jwt.claims', jsonb_build_object('sub', second_organizer, 'role', 'authenticated', 'aal', 'aal1', 'is_anonymous', false)::text, true);
  second_org := public.create_organization('Promo Liga B', 'promo-b-' || replace(second_organizer::text, '-', ''));

  -- The first open order takes the only use of the code (lower case is accepted).
  perform set_config('request.jwt.claims', jsonb_build_object('sub', first_organizer, 'role', 'authenticated', 'aal', 'aal1', 'is_anonymous', false)::text, true);
  first_order := public.submit_payment_order(first_org, 'amateur_7d', lower(promo), 'card', null);
  if first_order.promo_code_id is null or first_order.discount_uzs <= 0 then
    raise exception 'Promo was not applied to the first order';
  end if;

  -- While it is open, the code is used up for everyone else (the quote of a signed-in organizer).
  perform set_config('request.jwt.claims', jsonb_build_object('sub', second_organizer, 'role', 'authenticated', 'aal', 'aal1', 'is_anonymous', false)::text, true);
  select * into quote from public.check_promo_code('amateur_7d', promo);
  if quote.promo_valid then raise exception 'Quote ignores the open order holding the promo'; end if;
  -- An invalid promo creates no order: null comes back and the failure is counted.
  order_row := public.submit_payment_order(second_org, 'amateur_7d', promo, 'card', null);
  if order_row.id is not null then raise exception 'Second order took a used-up promo'; end if;

  -- Cancelling the open order frees the use.
  perform set_config('request.jwt.claims', jsonb_build_object('sub', first_organizer, 'role', 'authenticated', 'aal', 'aal1', 'is_anonymous', false)::text, true);
  perform public.cancel_payment_order(first_order.id);
  perform set_config('request.jwt.claims', jsonb_build_object('sub', second_organizer, 'role', 'authenticated', 'aal', 'aal1', 'is_anonymous', false)::text, true);
  second_order := public.submit_payment_order(second_org, 'amateur_7d', promo, 'card', null);
  if second_order.promo_code_id is null then raise exception 'Freed promo was not applied'; end if;

  -- After confirmation the redemption keeps the code used up.
  perform set_config('request.jwt.claims', jsonb_build_object('sub', owner, 'role', 'authenticated', 'aal', 'aal1', 'is_anonymous', false)::text, true);
  order_row := public.admin_confirm_payment_order(second_order.id, null);
  if order_row.status <> 'confirmed' then raise exception 'Promo order was not confirmed'; end if;
  perform set_config('request.jwt.claims', jsonb_build_object('sub', first_organizer, 'role', 'authenticated', 'aal', 'aal1', 'is_anonymous', false)::text, true);
  -- An invalid promo creates no order: null comes back and the failure is counted.
  order_row := public.submit_payment_order(first_org, 'amateur_7d', promo, 'card', null);
  if order_row.id is not null then raise exception 'Order took a redeemed promo'; end if;

  -- Expiry: an unpaid order older than 72 hours expires; a paid one and a fresh one do not.
  first_order := public.submit_payment_order(first_org, 'amateur_7d', null, 'card', null);
  perform set_config('request.jwt.claims', jsonb_build_object('sub', second_organizer, 'role', 'authenticated', 'aal', 'aal1', 'is_anonymous', false)::text, true);
  paid_order := public.submit_payment_order(second_org, 'amateur_7d', null, 'card', null);
  perform public.mark_payment_order_paid(paid_order.id, 'Ali V.');

  reset role;
  update public.payment_orders set created_at = now() - interval '73 hours'
   where id in (first_order.id, paid_order.id);
  begin
    set local role authenticated;
    perform private.expire_stale_payment_orders();
    raise exception 'Authenticated user ran the expiry job';
  exception when insufficient_privilege then null;
  end;
  reset role;
  expired_count := private.expire_stale_payment_orders();
  if expired_count < 1 then raise exception 'Nothing expired'; end if;

  select * into order_row from public.payment_orders where id = first_order.id;
  if order_row.status <> 'expired' or order_row.reviewed_at is null or order_row.reviewed_by is not null then
    raise exception 'Stale order did not expire: % %', order_row.status, order_row.reviewed_at;
  end if;
  select * into order_row from public.payment_orders where id = paid_order.id;
  if order_row.status <> 'submitted' then raise exception 'Order marked paid expired'; end if;

  -- An expired order is closed: it cannot be confirmed or marked paid, and a new one can be opened.
  perform set_config('request.jwt.claims', jsonb_build_object('sub', owner, 'role', 'authenticated', 'aal', 'aal1', 'is_anonymous', false)::text, true);
  set local role authenticated;
  begin
    perform public.admin_confirm_payment_order(first_order.id, null);
    raise exception 'Expired order was confirmed';
  exception when others then
    if sqlerrm not like '%payment_order_not_open%' then raise; end if;
  end;
  perform set_config('request.jwt.claims', jsonb_build_object('sub', first_organizer, 'role', 'authenticated', 'aal', 'aal1', 'is_anonymous', false)::text, true);
  begin
    perform public.mark_payment_order_paid(first_order.id, null);
    raise exception 'Expired order marked paid';
  exception when others then
    if sqlerrm not like '%payment_order_not_open%' then raise; end if;
  end;
  order_row := public.submit_payment_order(first_org, 'amateur_15d', null, 'card', null);
  if order_row.status <> 'submitted' then raise exception 'New order after expiry failed'; end if;

  reset role;
  if not exists (select 1 from cron.job where jobname = 'expire-stale-payment-orders') then
    raise exception 'Expiry cron job is missing';
  end if;
end;
$$;
rollback;
