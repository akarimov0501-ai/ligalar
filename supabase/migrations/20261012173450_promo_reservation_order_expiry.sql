-- Promo limits and stale payment orders.
--
-- * An open (submitted) order now holds one use of its promo code. The quote
--   counts redemptions plus open orders, and submit_payment_order locks the
--   promo row first, so two leagues can no longer take the last use at once
--   and confirmations can no longer push a code past max_redemptions.
-- * An order the organizer never marked as paid ("To‘ladim") expires after
--   72 hours: it frees the league's single open-order slot and its promo use.
--   Orders marked as paid never expire; the admin always reviews them. Late
--   transfers on an expired order are handled by manual activation in /admin.

alter table public.payment_orders
  drop constraint payment_orders_status_check,
  add constraint payment_orders_status_check
    check (status in ('submitted', 'confirmed', 'rejected', 'cancelled', 'expired'));

-- 1. Quote: open orders hold a use of the code ---------------------------------------

create or replace function public.get_pricing_quote(p_plan_code text, p_promo_code text default null)
returns table (
  plan_code text,
  plan_name text,
  base_price_uzs bigint,
  final_price_uzs bigint,
  discount_uzs bigint,
  promo_valid boolean,
  applied_promo_code text,
  promo_message text
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  selected_plan public.pricing_plans%rowtype;
  selected_promo public.promo_codes%rowtype;
  normalized_code text;
  used_count bigint := 0;
  computed_discount bigint := 0;
begin
  select *
  into selected_plan
  from public.pricing_plans
  where code = p_plan_code
    and is_active = true;

  if not found then
    raise exception using
      errcode = 'P0001',
      message = 'pricing_plan_not_found';
  end if;

  plan_code := selected_plan.code;
  plan_name := selected_plan.name;
  base_price_uzs := selected_plan.price_uzs;
  final_price_uzs := selected_plan.price_uzs;
  discount_uzs := 0;
  promo_valid := false;
  applied_promo_code := null;
  promo_message := null;

  normalized_code := upper(trim(coalesce(p_promo_code, '')));

  if normalized_code = '' then
    return next;
    return;
  end if;

  select *
  into selected_promo
  from public.promo_codes
  where code = normalized_code
  limit 1;

  if not found then
    promo_message := 'Promokod topilmadi.';
    return next;
    return;
  end if;

  if selected_promo.is_active is not true then
    promo_message := 'Promokod faol emas.';
    return next;
    return;
  end if;

  if selected_promo.starts_at is not null and now() < selected_promo.starts_at then
    promo_message := 'Promokod hali faollashmagan.';
    return next;
    return;
  end if;

  if selected_promo.expires_at is not null and now() >= selected_promo.expires_at then
    promo_message := 'Promokod muddati tugagan.';
    return next;
    return;
  end if;

  if selected_promo.applicable_plan_code is not null
    and selected_promo.applicable_plan_code <> selected_plan.code then
    promo_message := 'Bu promokod tanlangan tarif uchun amal qilmaydi.';
    return next;
    return;
  end if;

  if selected_promo.max_redemptions is not null then
    -- One statement, so a confirmation (open order → redemption) committing
    -- in between cannot be counted twice or missed.
    select (select count(*) from public.promo_redemptions where promo_code_id = selected_promo.id)
         + (select count(*) from public.payment_orders
            where promo_code_id = selected_promo.id and status = 'submitted')
    into used_count;

    if used_count >= selected_promo.max_redemptions then
      promo_message := 'Promokoddan foydalanish limiti tugagan.';
      return next;
      return;
    end if;
  end if;

  if selected_promo.discount_type = 'percent' then
    computed_discount := round(selected_plan.price_uzs * selected_promo.discount_value / 100.0)::bigint;
  else
    computed_discount := least(selected_plan.price_uzs, round(selected_promo.discount_value)::bigint);
  end if;

  discount_uzs := greatest(computed_discount, 0);
  final_price_uzs := greatest(selected_plan.price_uzs - discount_uzs, 0);
  promo_valid := true;
  applied_promo_code := selected_promo.code;
  promo_message := 'Promokod qo‘llandi.';

  return next;
end;
$$;

-- 2. Submit: lock the promo row before counting its uses --------------------------------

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
  clean_promo text := upper(btrim(coalesce(promo_code, '')));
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

  -- Orders for the same code queue here, so each one counts the uses taken
  -- by the orders committed before it (locks are always org → promo).
  if clean_promo <> '' then
    perform 1 from public.promo_codes where code = clean_promo for update;
  end if;

  select * into quote from public.get_pricing_quote(plan.code, clean_promo);
  if clean_promo <> '' then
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

-- 3. Expiry of orders never marked as paid -------------------------------------------------

create or replace function private.expire_stale_payment_orders()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  expired_count integer;
begin
  update public.payment_orders
     set status = 'expired',
         reviewed_at = now(),
         review_note = 'To‘lov 72 soat ichida belgilanmadi.'
   where status = 'submitted'
     and payer_paid_at is null
     and created_at < now() - interval '72 hours';
  get diagnostics expired_count = row_count;
  return expired_count;
end;
$$;

revoke all on function private.expire_stale_payment_orders() from public, anon, authenticated;

select cron.schedule(
  'expire-stale-payment-orders',
  '23 * * * *',
  'select private.expire_stale_payment_orders();'
);
