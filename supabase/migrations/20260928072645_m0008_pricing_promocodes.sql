create table if not exists public.pricing_plans (
  code text primary key,
  category text not null check (category in ('amateur', 'stadium')),
  name text not null,
  duration_days integer,
  tournament_limit integer not null check (tournament_limit > 0),
  price_uzs bigint not null check (price_uzs > 0),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  check ((category = 'amateur' and duration_days is not null and duration_days > 0) or (category = 'stadium' and duration_days is null))
);

create table if not exists public.promo_codes (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  discount_type text not null check (discount_type in ('percent', 'fixed')),
  discount_value numeric(10,2) not null check (discount_value > 0),
  applicable_plan_code text references public.pricing_plans(code) on update cascade on delete restrict,
  is_active boolean not null default true,
  starts_at timestamptz,
  expires_at timestamptz,
  max_redemptions integer check (max_redemptions is null or max_redemptions > 0),
  created_at timestamptz not null default now(),
  check (discount_type <> 'percent' or discount_value <= 100),
  check (expires_at is null or starts_at is null or expires_at > starts_at)
);

create table if not exists public.promo_redemptions (
  id uuid primary key default gen_random_uuid(),
  promo_code_id uuid not null references public.promo_codes(id) on delete restrict,
  user_id uuid references auth.users(id) on delete set null,
  organization_id uuid references public.organizations(id) on delete set null,
  plan_code text not null references public.pricing_plans(code) on update cascade on delete restrict,
  discount_uzs bigint not null check (discount_uzs >= 0),
  redeemed_at timestamptz not null default now()
);

create index if not exists promo_redemptions_promo_code_id_idx
  on public.promo_redemptions(promo_code_id);

create index if not exists promo_redemptions_user_id_idx
  on public.promo_redemptions(user_id);

alter table public.pricing_plans enable row level security;
alter table public.promo_codes enable row level security;
alter table public.promo_redemptions enable row level security;

revoke all on table public.pricing_plans from anon, authenticated;
revoke all on table public.promo_codes from anon, authenticated;
revoke all on table public.promo_redemptions from anon, authenticated;

insert into public.pricing_plans (code, category, name, duration_days, tournament_limit, price_uzs, is_active)
values
  ('amateur_7d', 'amateur', 'Havaskor — 7 kun', 7, 1, 20000, true),
  ('amateur_15d', 'amateur', 'Havaskor — 15 kun', 15, 1, 35000, true),
  ('amateur_20d', 'amateur', 'Havaskor — 20 kun', 20, 1, 45000, true),
  ('amateur_30d', 'amateur', 'Havaskor — 1 oy', 30, 2, 60000, true),
  ('stadium_10', 'stadium', 'Stadion — 10 turnir', null, 10, 200000, true),
  ('stadium_20', 'stadium', 'Stadion — 20 turnir', null, 20, 350000, true)
on conflict (code) do update set
  category = excluded.category,
  name = excluded.name,
  duration_days = excluded.duration_days,
  tournament_limit = excluded.tournament_limit,
  price_uzs = excluded.price_uzs,
  is_active = excluded.is_active;

insert into public.promo_codes (
  code,
  discount_type,
  discount_value,
  applicable_plan_code,
  is_active,
  starts_at,
  expires_at,
  max_redemptions
)
values (
  'JISOO103',
  'percent',
  10,
  'amateur_15d',
  true,
  null,
  null,
  null
)
on conflict (code) do update set
  discount_type = excluded.discount_type,
  discount_value = excluded.discount_value,
  applicable_plan_code = excluded.applicable_plan_code,
  is_active = excluded.is_active,
  starts_at = excluded.starts_at,
  expires_at = excluded.expires_at,
  max_redemptions = excluded.max_redemptions;

create or replace function public.get_pricing_quote(
  p_plan_code text,
  p_promo_code text default null
)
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
    select count(*)
    into used_count
    from public.promo_redemptions
    where promo_code_id = selected_promo.id;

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

revoke all privileges on function public.get_pricing_quote(text, text) from public, anon, authenticated;
grant execute on function public.get_pricing_quote(text, text) to anon, authenticated;
