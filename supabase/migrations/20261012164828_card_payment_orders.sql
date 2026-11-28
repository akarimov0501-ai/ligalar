-- Card transfers with an order number.
--
-- * The organizer first opens a payment order: the server fixes the price and
--   gives the order a number (shown as LG-1001). The organizer transfers the
--   amount to the Ligalar.uz card and writes the number in the transfer
--   comment, then presses "To‘ladim" (mark_payment_order_paid).
-- * The platform admin still confirms or rejects every order in /admin; an
--   order can be confirmed before the organizer presses "To‘ladim".
-- * Click/Payme stay allowed as providers for older orders and later automation.

alter table public.payment_orders
  drop constraint payment_orders_provider_check,
  add constraint payment_orders_provider_check check (provider in ('card', 'click', 'payme'));

alter table public.subscriptions
  drop constraint subscriptions_provider_check,
  add constraint subscriptions_provider_check check (provider in ('manual', 'card', 'click', 'payme'));

alter table public.payment_orders
  add column order_number bigint generated always as identity (start with 1001),
  -- When the organizer pressed "To‘ladim"; null while the order waits for the transfer.
  add column payer_paid_at timestamptz,
  add constraint payment_orders_order_number_key unique (order_number);

-- 1. Organizer actions ---------------------------------------------------------------

create or replace function private.submit_payment_order(
  target_organization_id uuid,
  target_plan_code text,
  promo_code text,
  payment_provider text,
  note text
)
returns public.payment_orders
language plpgsql
security definer
set search_path = ''
as $$
declare
  plan public.pricing_plans%rowtype;
  quote record;
  promo_id uuid;
  clean_note text := nullif(btrim(coalesce(note, '')), '');
  created public.payment_orders%rowtype;
begin
  perform private.require_paying_organizer(target_organization_id);

  if payment_provider is null or payment_provider not in ('card', 'click', 'payme') then
    raise exception using errcode = '22023', message = 'payment_provider_invalid';
  end if;
  if clean_note is not null and char_length(clean_note) > 200 then
    raise exception using errcode = '22023', message = 'payer_note_too_long';
  end if;

  select * into plan from public.pricing_plans where code = target_plan_code and is_active;
  if not found then
    raise exception using errcode = 'P0002', message = 'pricing_plan_not_found';
  end if;
  -- Plans without a duration (stadium packages) are agreed with the admin.
  if plan.duration_days is null then
    raise exception using errcode = '22023', message = 'plan_requires_manual_activation';
  end if;

  perform 1 from public.organizations where id = target_organization_id for update;
  if exists (
    select 1 from public.payment_orders
    where organization_id = target_organization_id and status = 'submitted'
  ) then
    raise exception using errcode = '23505', message = 'payment_order_already_open';
  end if;

  select * into quote from public.get_pricing_quote(plan.code, promo_code);
  if nullif(btrim(coalesce(promo_code, '')), '') is not null then
    if not quote.promo_valid then
      raise exception using errcode = '22023', message = 'promo_code_invalid';
    end if;
    select id into promo_id from public.promo_codes where code = quote.applied_promo_code;
  end if;

  insert into public.payment_orders (
    organization_id, plan_code, promo_code_id, base_amount_uzs, discount_uzs, amount_uzs,
    provider, payer_note, created_by
  )
  values (
    target_organization_id, plan.code, promo_id, quote.base_price_uzs, quote.discount_uzs, quote.final_price_uzs,
    payment_provider, clean_note, (select auth.uid())
  )
  returning * into created;

  return created;
end;
$$;

-- The organizer reports the transfer; the note helps the admin find it
-- (payer name, card tail). Pressing again only updates the note.
create or replace function private.mark_payment_order_paid(target_order_id uuid, note text)
returns public.payment_orders
language plpgsql
security definer
set search_path = ''
as $$
declare
  target public.payment_orders%rowtype;
  clean_note text := nullif(btrim(coalesce(note, '')), '');
begin
  if clean_note is not null and char_length(clean_note) > 200 then
    raise exception using errcode = '22023', message = 'payer_note_too_long';
  end if;

  select * into target from public.payment_orders where id = target_order_id for update;
  if not found then
    raise exception using errcode = 'P0002', message = 'payment_order_not_found';
  end if;
  perform private.require_paying_organizer(target.organization_id);
  if target.status <> 'submitted' then
    raise exception using errcode = '22023', message = 'payment_order_not_open';
  end if;

  update public.payment_orders
     set payer_paid_at = coalesce(payer_paid_at, now()),
         payer_note = coalesce(clean_note, payer_note)
   where id = target.id
  returning * into target;
  return target;
end;
$$;

-- 2. Platform admin list (adds the order number and the "To‘ladim" time) -------

drop function public.admin_list_payment_orders();
drop function private.admin_list_payment_orders();

create function private.admin_list_payment_orders()
returns table (
  id uuid,
  order_number bigint,
  organization_id uuid,
  organization_name text,
  organizer_email text,
  plan_code text,
  plan_name text,
  promo_code text,
  base_amount_uzs bigint,
  discount_uzs bigint,
  amount_uzs bigint,
  provider text,
  payer_note text,
  payer_paid_at timestamptz,
  status text,
  created_at timestamptz,
  reviewed_at timestamptz,
  reviewed_by_email text,
  payment_reference text,
  review_note text
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_platform_admin();

  return query
  select payment_order.id, payment_order.order_number, payment_order.organization_id, organization.name,
         creator.email::text, payment_order.plan_code, plan.name, promo.code, payment_order.base_amount_uzs,
         payment_order.discount_uzs, payment_order.amount_uzs, payment_order.provider,
         payment_order.payer_note, payment_order.payer_paid_at, payment_order.status, payment_order.created_at,
         payment_order.reviewed_at, reviewer.email::text, payment_order.payment_reference,
         payment_order.review_note
  from public.payment_orders as payment_order
  join public.organizations as organization on organization.id = payment_order.organization_id
  join public.pricing_plans as plan on plan.code = payment_order.plan_code
  left join public.promo_codes as promo on promo.id = payment_order.promo_code_id
  left join auth.users as creator on creator.id = payment_order.created_by
  left join auth.users as reviewer on reviewer.id = payment_order.reviewed_by
  order by (payment_order.status = 'submitted') desc,
           (payment_order.payer_paid_at is not null) desc,
           payment_order.created_at desc
  limit 300;
end;
$$;

revoke all on function private.mark_payment_order_paid(uuid, text) from public, anon, authenticated;
revoke all on function private.admin_list_payment_orders() from public, anon, authenticated;
grant execute on function private.mark_payment_order_paid(uuid, text) to authenticated;
grant execute on function private.admin_list_payment_orders() to authenticated;

-- 3. Public wrappers -------------------------------------------------------------------

create or replace function public.mark_payment_order_paid(target_order_id uuid, note text)
returns public.payment_orders
language sql
security invoker
set search_path = ''
as $$ select * from private.mark_payment_order_paid(target_order_id, note); $$;

create function public.admin_list_payment_orders()
returns table (
  id uuid,
  order_number bigint,
  organization_id uuid,
  organization_name text,
  organizer_email text,
  plan_code text,
  plan_name text,
  promo_code text,
  base_amount_uzs bigint,
  discount_uzs bigint,
  amount_uzs bigint,
  provider text,
  payer_note text,
  payer_paid_at timestamptz,
  status text,
  created_at timestamptz,
  reviewed_at timestamptz,
  reviewed_by_email text,
  payment_reference text,
  review_note text
)
language sql
stable
security invoker
set search_path = ''
as $$ select * from private.admin_list_payment_orders(); $$;

revoke all on function public.mark_payment_order_paid(uuid, text) from public, anon, authenticated;
revoke all on function public.admin_list_payment_orders() from public, anon, authenticated;
grant execute on function public.mark_payment_order_paid(uuid, text) to authenticated;
grant execute on function public.admin_list_payment_orders() to authenticated;
