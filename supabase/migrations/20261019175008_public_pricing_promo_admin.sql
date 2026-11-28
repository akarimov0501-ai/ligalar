-- 1. /pricing reads the plans from public.pricing_plans instead of a copy in the code, and
--    it is open without a session. list_pricing_plans becomes a security definer function
--    (it returns only the public price list) so anon can call it; anon still has no access
--    to the table or the private schema.
create or replace function public.list_pricing_plans()
returns table (
  code text,
  category text,
  name text,
  duration_days integer,
  tournament_limit integer,
  team_limit integer,
  staff_invite_limit integer,
  price_uzs bigint
)
language sql
stable
security definer
set search_path = ''
as $$
  select plan.code, plan.category, plan.name, plan.duration_days, plan.tournament_limit,
         plan.team_limit, plan.staff_invite_limit, plan.price_uzs
  from public.pricing_plans as plan
  where plan.is_active
  order by plan.category, plan.price_uzs;
$$;

revoke all on function public.list_pricing_plans() from public;
grant execute on function public.list_pricing_plans() to anon, authenticated;

-- 2. Promo codes are managed from /admin instead of SQL. Only the platform admin may list,
--    create, or switch them on and off. Codes are never deleted: confirmed orders and
--    redemptions keep pointing at them.
create or replace function private.admin_list_promo_codes()
returns table (
  id uuid,
  code text,
  discount_type text,
  discount_value numeric,
  applicable_plan_code text,
  is_active boolean,
  starts_at timestamptz,
  expires_at timestamptz,
  max_redemptions integer,
  created_at timestamptz,
  redeemed integer,
  reserved integer
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_platform_admin();

  return query
  select promo.id, promo.code, promo.discount_type, promo.discount_value, promo.applicable_plan_code,
         promo.is_active, promo.starts_at, promo.expires_at, promo.max_redemptions, promo.created_at,
         (select count(*)::integer from public.promo_redemptions as redemption where redemption.promo_code_id = promo.id),
         -- Open orders hold a use until they are confirmed, rejected or expire.
         (select count(*)::integer from public.payment_orders as payment_order
          where payment_order.promo_code_id = promo.id and payment_order.status = 'submitted')
  from public.promo_codes as promo
  order by promo.created_at desc
  limit 500;
end;
$$;

create or replace function private.admin_create_promo_code(
  promo_code text,
  promo_discount_type text,
  promo_discount_value numeric,
  promo_plan_code text default null,
  promo_max_redemptions integer default null,
  promo_starts_at timestamptz default null,
  promo_expires_at timestamptz default null
)
returns public.promo_codes
language plpgsql
security definer
set search_path = ''
as $$
declare
  -- The same normalization get_pricing_quote applies to what the organizer types.
  normalized text := upper(btrim(coalesce(promo_code, '')));
  clean_plan text := nullif(btrim(coalesce(promo_plan_code, '')), '');
  created public.promo_codes%rowtype;
begin
  perform private.require_platform_admin();

  if normalized !~ '^[A-Z0-9_-]{3,32}$' then
    raise exception using errcode = '22023', message = 'promo_code_invalid';
  end if;
  if promo_discount_type not in ('percent', 'fixed') then
    raise exception using errcode = '22023', message = 'promo_discount_type_invalid';
  end if;
  if promo_discount_value is null or promo_discount_value <= 0 or promo_discount_value <> trunc(promo_discount_value)
    or (promo_discount_type = 'percent' and promo_discount_value > 100) then
    raise exception using errcode = '22023', message = 'promo_discount_value_invalid';
  end if;
  if clean_plan is not null and not exists (select 1 from public.pricing_plans where code = clean_plan) then
    raise exception using errcode = '22023', message = 'pricing_plan_not_found';
  end if;
  if promo_max_redemptions is not null and promo_max_redemptions < 1 then
    raise exception using errcode = '22023', message = 'promo_max_redemptions_invalid';
  end if;
  if promo_starts_at is not null and promo_expires_at is not null and promo_expires_at <= promo_starts_at then
    raise exception using errcode = '22023', message = 'promo_period_invalid';
  end if;
  if exists (select 1 from public.promo_codes where code = normalized) then
    raise exception using errcode = '23505', message = 'promo_code_taken';
  end if;

  insert into public.promo_codes (code, discount_type, discount_value, applicable_plan_code, is_active,
                                  starts_at, expires_at, max_redemptions)
  values (normalized, promo_discount_type, promo_discount_value, clean_plan, true,
          promo_starts_at, promo_expires_at, promo_max_redemptions)
  returning * into created;
  return created;
end;
$$;

create or replace function private.admin_set_promo_code_active(target_promo_id uuid, active boolean)
returns public.promo_codes
language plpgsql
security definer
set search_path = ''
as $$
declare
  updated public.promo_codes%rowtype;
begin
  perform private.require_platform_admin();
  if active is null then
    raise exception using errcode = '22023', message = 'promo_active_required';
  end if;

  update public.promo_codes set is_active = active where id = target_promo_id returning * into updated;
  if not found then
    raise exception using errcode = 'P0002', message = 'promo_code_not_found';
  end if;
  return updated;
end;
$$;

revoke all on function private.admin_list_promo_codes() from public, anon, authenticated;
revoke all on function private.admin_create_promo_code(text, text, numeric, text, integer, timestamptz, timestamptz) from public, anon, authenticated;
revoke all on function private.admin_set_promo_code_active(uuid, boolean) from public, anon, authenticated;
grant execute on function private.admin_list_promo_codes() to authenticated;
grant execute on function private.admin_create_promo_code(text, text, numeric, text, integer, timestamptz, timestamptz) to authenticated;
grant execute on function private.admin_set_promo_code_active(uuid, boolean) to authenticated;

create or replace function public.admin_list_promo_codes()
returns table (
  id uuid,
  code text,
  discount_type text,
  discount_value numeric,
  applicable_plan_code text,
  is_active boolean,
  starts_at timestamptz,
  expires_at timestamptz,
  max_redemptions integer,
  created_at timestamptz,
  redeemed integer,
  reserved integer
)
language sql
security invoker
set search_path = ''
as $$ select * from private.admin_list_promo_codes(); $$;

create or replace function public.admin_create_promo_code(
  promo_code text,
  promo_discount_type text,
  promo_discount_value numeric,
  promo_plan_code text default null,
  promo_max_redemptions integer default null,
  promo_starts_at timestamptz default null,
  promo_expires_at timestamptz default null
)
returns public.promo_codes
language sql
security invoker
set search_path = ''
as $$
  select * from private.admin_create_promo_code(promo_code, promo_discount_type, promo_discount_value,
    promo_plan_code, promo_max_redemptions, promo_starts_at, promo_expires_at);
$$;

create or replace function public.admin_set_promo_code_active(target_promo_id uuid, active boolean)
returns public.promo_codes
language sql
security invoker
set search_path = ''
as $$ select * from private.admin_set_promo_code_active(target_promo_id, active); $$;

revoke all on function public.admin_list_promo_codes() from public, anon, authenticated;
revoke all on function public.admin_create_promo_code(text, text, numeric, text, integer, timestamptz, timestamptz) from public, anon, authenticated;
revoke all on function public.admin_set_promo_code_active(uuid, boolean) from public, anon, authenticated;
grant execute on function public.admin_list_promo_codes() to authenticated;
grant execute on function public.admin_create_promo_code(text, text, numeric, text, integer, timestamptz, timestamptz) to authenticated;
grant execute on function public.admin_set_promo_code_active(uuid, boolean) to authenticated;
