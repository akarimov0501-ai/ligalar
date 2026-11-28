-- Semi-manual payments: organizer payment orders and the platform admin
-- panel RPCs. Run with the Supabase SQL editor/connector as postgres.
-- All fixtures roll back.
begin;
do $$
declare
  organizer uuid := gen_random_uuid();
  stranger uuid := gen_random_uuid();
  owner uuid := gen_random_uuid();
  anon_user uuid := gen_random_uuid();
  org_id uuid;
  promo_code text := 'PAYTEST' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8));
  plan_price bigint;
  first_order public.payment_orders%rowtype;
  second_order public.payment_orders%rowtype;
  order_row public.payment_orders%rowtype;
  first_expires timestamptz;
  manual public.subscriptions%rowtype;
  visible integer;
begin
  insert into auth.users (id, email, raw_user_meta_data, is_anonymous)
  values
    (organizer, organizer::text || '@example.invalid', '{"full_name":"Organizer"}', false),
    (stranger, stranger::text || '@example.invalid', '{"full_name":"Stranger"}', false),
    (owner, owner::text || '@example.invalid', '{"full_name":"Owner"}', false),
    (anon_user, null, '{}', true);
  insert into private.platform_admins (user_id) values (owner);
  insert into public.promo_codes (code, discount_type, discount_value, max_redemptions)
  values (promo_code, 'percent', 50, 1);
  select price_uzs into plan_price from public.pricing_plans where code = 'amateur_7d';

  perform set_config('request.jwt.claims', jsonb_build_object('sub', organizer, 'role', 'authenticated', 'aal', 'aal1', 'is_anonymous', false)::text, true);
  set local role authenticated;
  org_id := public.create_organization('Pay Liga', 'pay-' || replace(organizer::text, '-', ''));

  -- Invalid input is refused before an order exists.
  begin
    perform public.submit_payment_order(org_id, 'amateur_7d', null, 'cash', null);
    raise exception 'Unknown provider accepted';
  exception when others then
    if sqlerrm not like '%payment_provider_invalid%' then raise; end if;
  end;
  begin
    perform public.submit_payment_order(org_id, 'stadium_10', null, 'click', null);
    raise exception 'Plan without a duration accepted';
  exception when others then
    if sqlerrm not like '%plan_requires_manual_activation%' then raise; end if;
  end;
  -- An invalid promo creates no order: null comes back and the failure is counted.
  order_row := public.submit_payment_order(org_id, 'amateur_7d', 'NO-SUCH-CODE', 'click', null);
  if order_row.id is not null then raise exception 'Unknown promo code accepted'; end if;

  -- The organizer submits; the server fixes the price; one open order at a time.
  first_order := public.submit_payment_order(org_id, 'amateur_7d', null, 'click', '  +998 90 123 45 67  ');
  if first_order.status <> 'submitted' or first_order.amount_uzs <> plan_price
    or first_order.payer_note <> '+998 90 123 45 67' or first_order.created_by <> organizer then
    raise exception 'Submitted order is wrong: % % %', first_order.status, first_order.amount_uzs, first_order.payer_note;
  end if;
  begin
    perform public.submit_payment_order(org_id, 'amateur_15d', null, 'payme', null);
    raise exception 'Second open order accepted';
  exception when others then
    if sqlerrm not like '%payment_order_already_open%' then raise; end if;
  end;
  select count(*) into visible from public.payment_orders where organization_id = org_id;
  if visible <> 1 then raise exception 'Organizer sees % orders', visible; end if;
  begin
    insert into public.payment_orders (organization_id, plan_code, base_amount_uzs, amount_uzs, provider)
    values (org_id, 'amateur_7d', 0, 0, 'click');
    raise exception 'Direct order insert allowed';
  exception when insufficient_privilege then null;
  end;

  -- The organizer is not a platform admin.
  if public.is_platform_admin() then raise exception 'Organizer reported as platform admin'; end if;
  begin
    perform public.admin_confirm_payment_order(first_order.id, null);
    raise exception 'Organizer confirmed own order';
  exception when others then
    if sqlerrm not like '%platform_admin_required%' then raise; end if;
  end;
  begin
    perform * from public.admin_list_payment_orders();
    raise exception 'Organizer listed all orders';
  exception when others then
    if sqlerrm not like '%platform_admin_required%' then raise; end if;
  end;

  -- Other accounts neither see nor create the organization's orders.
  perform set_config('request.jwt.claims', jsonb_build_object('sub', stranger, 'role', 'authenticated', 'aal', 'aal1', 'is_anonymous', false)::text, true);
  select count(*) into visible from public.payment_orders where organization_id = org_id;
  if visible <> 0 then raise exception 'Stranger sees % orders', visible; end if;
  begin
    perform public.submit_payment_order(org_id, 'amateur_7d', null, 'click', null);
    raise exception 'Stranger submitted an order';
  exception when others then
    if sqlerrm not like '%payment_requires_organizer%' then raise; end if;
  end;
  begin
    perform public.cancel_payment_order(first_order.id);
    raise exception 'Stranger cancelled an order';
  exception when others then
    if sqlerrm not like '%payment_requires_organizer%' then raise; end if;
  end;
  perform set_config('request.jwt.claims', jsonb_build_object('sub', anon_user, 'role', 'authenticated', 'aal', 'aal1', 'is_anonymous', true)::text, true);
  begin
    perform public.submit_payment_order(org_id, 'amateur_7d', null, 'click', null);
    raise exception 'Anonymous user submitted an order';
  exception when others then
    if sqlerrm not like '%payment_requires_organizer%' then raise; end if;
  end;

  -- The platform admin confirms: the subscription starts.
  perform set_config('request.jwt.claims', jsonb_build_object('sub', owner, 'role', 'authenticated', 'aal', 'aal1', 'is_anonymous', false)::text, true);
  if not public.is_platform_admin() then raise exception 'Owner is not a platform admin'; end if;
  if not exists (
    select 1 from public.admin_list_payment_orders() as listed
    where listed.id = first_order.id and listed.organization_name = 'Pay Liga'
      and listed.organizer_email = organizer::text || '@example.invalid'
  ) then
    raise exception 'Submitted order missing from the admin list';
  end if;
  order_row := public.admin_confirm_payment_order(first_order.id, ' CLICK-1 ');
  if order_row.status <> 'confirmed' or order_row.reviewed_by <> owner or order_row.payment_reference <> 'CLICK-1'
    or order_row.subscription_id is null then
    raise exception 'Confirmed order is wrong: % %', order_row.status, order_row.payment_reference;
  end if;
  begin
    perform public.admin_confirm_payment_order(first_order.id, 'CLICK-9');
    raise exception 'Order confirmed twice';
  exception when others then
    if sqlerrm not like '%payment_order_not_open%' then raise; end if;
  end;
  if not exists (
    select 1 from public.admin_list_organizations() as listed
    where listed.organization_id = org_id and listed.access = 'full'
      and listed.organizer_email = organizer::text || '@example.invalid'
  ) then
    raise exception 'Organization overview is wrong';
  end if;

  reset role;
  if private.organization_access(org_id) <> 'full' then raise exception 'Confirmed order did not activate'; end if;
  select expires_at into first_expires from public.subscriptions where id = order_row.subscription_id;
  if not exists (
    select 1 from public.subscriptions
    where id = order_row.subscription_id and provider = 'click' and payment_reference = 'CLICK-1' and amount_uzs = plan_price
  ) then
    raise exception 'Subscription does not record the payment';
  end if;

  -- A promo order: rejection keeps the promo unused; a reused transaction id
  -- is refused; the confirmed renewal starts when the running one ends.
  perform set_config('request.jwt.claims', jsonb_build_object('sub', organizer, 'role', 'authenticated', 'aal', 'aal1', 'is_anonymous', false)::text, true);
  set local role authenticated;
  second_order := public.submit_payment_order(org_id, 'amateur_7d', lower(promo_code), 'payme', null);
  if second_order.discount_uzs <> round(plan_price * 0.5) or second_order.amount_uzs <> plan_price - second_order.discount_uzs
    or second_order.promo_code_id is null then
    raise exception 'Promo order is wrong: % %', second_order.discount_uzs, second_order.amount_uzs;
  end if;

  perform set_config('request.jwt.claims', jsonb_build_object('sub', owner, 'role', 'authenticated', 'aal', 'aal1', 'is_anonymous', false)::text, true);
  order_row := public.admin_reject_payment_order(second_order.id, 'To‘lov topilmadi');
  if order_row.status <> 'rejected' or order_row.review_note <> 'To‘lov topilmadi' then
    raise exception 'Rejected order is wrong';
  end if;

  perform set_config('request.jwt.claims', jsonb_build_object('sub', organizer, 'role', 'authenticated', 'aal', 'aal1', 'is_anonymous', false)::text, true);
  second_order := public.submit_payment_order(org_id, 'amateur_7d', promo_code, 'click', null);

  perform set_config('request.jwt.claims', jsonb_build_object('sub', owner, 'role', 'authenticated', 'aal', 'aal1', 'is_anonymous', false)::text, true);
  begin
    perform public.admin_confirm_payment_order(second_order.id, 'CLICK-1');
    raise exception 'Reused transaction id accepted';
  exception when others then
    if sqlerrm not like '%payment_reference_used%' then raise; end if;
  end;
  order_row := public.admin_confirm_payment_order(second_order.id, null);
  if order_row.status <> 'confirmed' or order_row.payment_reference is not null then
    raise exception 'Order without a transaction id was not confirmed';
  end if;

  reset role;
  if not exists (
    select 1 from public.subscriptions
    where id = order_row.subscription_id and starts_at = first_expires
      and payment_reference = 'order:' || second_order.id::text
  ) then
    raise exception 'Renewal does not start after the running subscription';
  end if;
  if (select count(*) from public.promo_redemptions where organization_id = org_id) <> 1 then
    raise exception 'Promo redemption was not recorded once';
  end if;

  -- The promo is used up; a cancelled order cannot be cancelled again.
  perform set_config('request.jwt.claims', jsonb_build_object('sub', organizer, 'role', 'authenticated', 'aal', 'aal1', 'is_anonymous', false)::text, true);
  set local role authenticated;
  -- An invalid promo creates no order: null comes back and the failure is counted.
  order_row := public.submit_payment_order(org_id, 'amateur_7d', promo_code, 'click', null);
  if order_row.id is not null then raise exception 'Used-up promo accepted'; end if;
  first_order := public.submit_payment_order(org_id, 'amateur_15d', null, 'payme', null);
  order_row := public.cancel_payment_order(first_order.id);
  if order_row.status <> 'cancelled' then raise exception 'Order was not cancelled'; end if;
  begin
    perform public.cancel_payment_order(first_order.id);
    raise exception 'Order cancelled twice';
  exception when others then
    if sqlerrm not like '%payment_order_not_open%' then raise; end if;
  end;

  -- Manual activation needs a period for plans without a duration.
  perform set_config('request.jwt.claims', jsonb_build_object('sub', owner, 'role', 'authenticated', 'aal', 'aal1', 'is_anonymous', false)::text, true);
  begin
    perform public.admin_activate_subscription(org_id, 'stadium_10', null);
    raise exception 'Stadium plan activated without a period';
  exception when others then
    if sqlerrm not like '%subscription_period_required%' then raise; end if;
  end;
  manual := public.admin_activate_subscription(org_id, 'stadium_10', 30);
  if manual.provider <> 'manual' or manual.expires_at - manual.starts_at <> interval '30 days' then
    raise exception 'Manual activation is wrong';
  end if;

  -- With MFA enrolled, the admin panel needs the second factor.
  reset role;
  insert into auth.mfa_factors (id, user_id, friendly_name, factor_type, status, created_at, updated_at)
  values (gen_random_uuid(), owner, 'test', 'totp', 'verified', now(), now());
  set local role authenticated;
  if public.is_platform_admin() then raise exception 'Admin without aal2 passed the MFA check'; end if;
  perform set_config('request.jwt.claims', jsonb_build_object('sub', owner, 'role', 'authenticated', 'aal', 'aal2', 'is_anonymous', false)::text, true);
  if not public.is_platform_admin() then raise exception 'Admin with aal2 was refused'; end if;

  reset role;
end;
$$;
rollback;
