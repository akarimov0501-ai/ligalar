-- Card payment orders: order numbers, "To‘ladim" (mark_payment_order_paid)
-- and confirmation into a card subscription. Run with the Supabase SQL
-- editor/connector as postgres. All fixtures roll back.
begin;
do $$
declare
  organizer uuid := gen_random_uuid();
  stranger uuid := gen_random_uuid();
  owner uuid := gen_random_uuid();
  org_id uuid;
  card_order public.payment_orders%rowtype;
  next_order public.payment_orders%rowtype;
  order_row public.payment_orders%rowtype;
  paid_at timestamptz;
begin
  insert into auth.users (id, email, raw_user_meta_data, is_anonymous)
  values
    (organizer, organizer::text || '@example.invalid', '{"full_name":"Organizer"}', false),
    (stranger, stranger::text || '@example.invalid', '{"full_name":"Stranger"}', false),
    (owner, owner::text || '@example.invalid', '{"full_name":"Owner"}', false);
  insert into private.platform_admins (user_id) values (owner);

  perform set_config('request.jwt.claims', jsonb_build_object('sub', organizer, 'role', 'authenticated', 'aal', 'aal1', 'is_anonymous', false)::text, true);
  set local role authenticated;
  org_id := public.create_organization('Card Liga', 'card-' || replace(organizer::text, '-', ''));

  -- A card order is numbered and waits for the transfer.
  card_order := public.submit_payment_order(org_id, 'amateur_7d', null, 'card', null);
  if card_order.provider <> 'card' or card_order.order_number is null or card_order.order_number < 1001
    or card_order.payer_paid_at is not null or card_order.status <> 'submitted' then
    raise exception 'Card order is wrong: % % %', card_order.provider, card_order.order_number, card_order.payer_paid_at;
  end if;

  -- Only the organizer reports the transfer.
  perform set_config('request.jwt.claims', jsonb_build_object('sub', stranger, 'role', 'authenticated', 'aal', 'aal1', 'is_anonymous', false)::text, true);
  begin
    perform public.mark_payment_order_paid(card_order.id, 'x');
    raise exception 'Stranger marked an order paid';
  exception when others then
    if sqlerrm not like '%payment_requires_organizer%' then raise; end if;
  end;

  perform set_config('request.jwt.claims', jsonb_build_object('sub', organizer, 'role', 'authenticated', 'aal', 'aal1', 'is_anonymous', false)::text, true);
  begin
    perform public.mark_payment_order_paid(card_order.id, repeat('x', 201));
    raise exception 'Long note accepted';
  exception when others then
    if sqlerrm not like '%payer_note_too_long%' then raise; end if;
  end;
  order_row := public.mark_payment_order_paid(card_order.id, '  Ali V., *1234  ');
  if order_row.payer_paid_at is null or order_row.payer_note <> 'Ali V., *1234' then
    raise exception 'Paid mark is wrong: % %', order_row.payer_paid_at, order_row.payer_note;
  end if;
  paid_at := order_row.payer_paid_at;
  -- Pressing again keeps the first time; an empty note keeps the old one.
  order_row := public.mark_payment_order_paid(card_order.id, '   ');
  if order_row.payer_paid_at <> paid_at or order_row.payer_note <> 'Ali V., *1234' then
    raise exception 'Second paid mark changed the order';
  end if;
  begin
    update public.payment_orders set payer_paid_at = null where id = card_order.id;
    raise exception 'Direct order update allowed';
  exception when insufficient_privilege then null;
  end;

  -- The admin sees the number and the "To‘ladim" time, then confirms.
  perform set_config('request.jwt.claims', jsonb_build_object('sub', owner, 'role', 'authenticated', 'aal', 'aal1', 'is_anonymous', false)::text, true);
  if not exists (
    select 1 from public.admin_list_payment_orders() as listed
    where listed.id = card_order.id and listed.order_number = card_order.order_number
      and listed.payer_paid_at = paid_at and listed.provider = 'card'
  ) then
    raise exception 'Card order missing from the admin list';
  end if;
  order_row := public.admin_confirm_payment_order(card_order.id, null);
  if order_row.status <> 'confirmed' then raise exception 'Card order was not confirmed'; end if;

  reset role;
  if not exists (
    select 1 from public.subscriptions
    where id = order_row.subscription_id and provider = 'card'
      and payment_reference = 'order:' || card_order.id::text
  ) then
    raise exception 'Subscription does not record the card payment';
  end if;

  -- A reviewed order cannot be marked paid; order numbers keep growing.
  perform set_config('request.jwt.claims', jsonb_build_object('sub', organizer, 'role', 'authenticated', 'aal', 'aal1', 'is_anonymous', false)::text, true);
  set local role authenticated;
  begin
    perform public.mark_payment_order_paid(card_order.id, null);
    raise exception 'Confirmed order marked paid';
  exception when others then
    if sqlerrm not like '%payment_order_not_open%' then raise; end if;
  end;
  next_order := public.submit_payment_order(org_id, 'amateur_15d', null, 'card', null);
  if next_order.order_number <= card_order.order_number then
    raise exception 'Order numbers do not grow: % then %', card_order.order_number, next_order.order_number;
  end if;

  -- The admin can confirm an order before the organizer presses "To‘ladim".
  perform set_config('request.jwt.claims', jsonb_build_object('sub', owner, 'role', 'authenticated', 'aal', 'aal1', 'is_anonymous', false)::text, true);
  order_row := public.admin_confirm_payment_order(next_order.id, null);
  if order_row.status <> 'confirmed' or order_row.payer_paid_at is not null then
    raise exception 'Unpaid-mark order was not confirmed';
  end if;

  reset role;
end;
$$;
rollback;
