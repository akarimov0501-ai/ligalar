-- Promo codes are secrets, but public.get_pricing_quote was executable by anon over
-- /rest/v1/rpc, so the 10/minute limit of /api/pricing/quote could be skipped and codes
-- enumerated without limit. Promo checks now need a Google (non-anonymous) account and
-- are throttled per user: 10 failed checks in 15 minutes, counted by both the quote
-- (check_promo_code) and the payment order (submit_payment_order).

create table private.promo_check_failures (
  user_id uuid not null,
  attempted_at timestamptz not null default now()
);

create index promo_check_failures_user_idx on private.promo_check_failures (user_id, attempted_at);
create index promo_check_failures_attempted_idx on private.promo_check_failures (attempted_at);
alter table private.promo_check_failures enable row level security;
revoke all on table private.promo_check_failures from public, anon, authenticated;

create or replace function private.promo_checks_exhausted(target_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select count(*) >= 10
  from private.promo_check_failures
  where user_id = target_user_id
    and attempted_at > now() - interval '15 minutes';
$$;

create or replace function private.record_promo_failure(target_user_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from private.promo_check_failures where attempted_at < now() - interval '1 day';
  insert into private.promo_check_failures (user_id) values (target_user_id);
end;
$$;

-- The quote for a signed-in organizer: the price of a plan with an optional promo code.
create or replace function private.check_promo_code(p_plan_code text, p_promo_code text default null)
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
  caller uuid := (select auth.uid());
  quote record;
begin
  if caller is null or private.is_anonymous_user() then
    raise exception using errcode = '42501', message = 'promo_check_requires_account';
  end if;

  if nullif(btrim(coalesce(p_promo_code, '')), '') is not null and private.promo_checks_exhausted(caller) then
    raise exception using errcode = 'P0001', message = 'promo_check_rate_limited';
  end if;

  select * into quote from public.get_pricing_quote(p_plan_code, p_promo_code);

  if nullif(btrim(coalesce(p_promo_code, '')), '') is not null and not quote.promo_valid then
    perform private.record_promo_failure(caller);
  end if;

  plan_code := quote.plan_code;
  plan_name := quote.plan_name;
  base_price_uzs := quote.base_price_uzs;
  final_price_uzs := quote.final_price_uzs;
  discount_uzs := quote.discount_uzs;
  promo_valid := quote.promo_valid;
  applied_promo_code := quote.applied_promo_code;
  promo_message := quote.promo_message;
  return next;
end;
$$;

create or replace function public.check_promo_code(p_plan_code text, p_promo_code text default null)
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
language sql
security invoker
set search_path = ''
as $$ select * from private.check_promo_code(p_plan_code, p_promo_code); $$;

-- An invalid promo code no longer raises (that would roll back the failure record): the
-- order is not created and null is returned, which the client reports as an invalid code.
create or replace function private.submit_payment_order(target_organization_id uuid, target_plan_code text, promo_code text, payment_provider text, note text)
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

  if clean_promo <> '' and private.promo_checks_exhausted((select auth.uid())) then
    raise exception using errcode = 'P0001', message = 'promo_check_rate_limited';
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
      perform private.record_promo_failure((select auth.uid()));
      return null;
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

revoke all on function private.promo_checks_exhausted(uuid) from public, anon, authenticated;
revoke all on function private.record_promo_failure(uuid) from public, anon, authenticated;
revoke all on function private.check_promo_code(text, text) from public, anon, authenticated;
revoke all on function public.check_promo_code(text, text) from public, anon, authenticated;
grant execute on function private.check_promo_code(text, text) to authenticated;
grant execute on function public.check_promo_code(text, text) to authenticated;

-- Only the definer functions above (and submit_payment_order) compute quotes now.
revoke all on function public.get_pricing_quote(text, text) from public, anon, authenticated;
