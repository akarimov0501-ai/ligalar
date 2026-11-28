-- Semi-manual payments and the platform admin panel.
--
-- * The organizer pays for a plan with Click or Payme outside the site and
--   submits a payment order ("To‘ladim"). The price is fixed by the server
--   from the plan and promo code at that moment.
-- * A platform admin (the Ligalar.uz owner, listed in private.platform_admins)
--   confirms the order in /admin, which activates the subscription, or
--   rejects it with a reason the organizer sees.
-- * Platform admins are added by hand in the SQL editor, never by the app:
--     insert into private.platform_admins (user_id)
--     select id from auth.users where email = '<google e-mail>' and not is_anonymous;
-- * Later Click/Payme callbacks can confirm the same orders automatically.

-- 1. Platform admins ------------------------------------------------------------

create table private.platform_admins (
  user_id uuid primary key references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);

revoke all on table private.platform_admins from public, anon, authenticated;

-- A Google account listed as a platform admin; with MFA enrolled it must
-- also have passed the second factor in this session.
create or replace function private.is_platform_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select (select auth.uid()) is not null
    and not private.is_anonymous_user()
    and private.mfa_access_allowed()
    and exists (select 1 from private.platform_admins where user_id = (select auth.uid()));
$$;

create or replace function private.require_platform_admin()
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.is_platform_admin() then
    raise exception using errcode = '42501', message = 'platform_admin_required';
  end if;
end;
$$;

-- 2. Payment orders --------------------------------------------------------------

create table public.payment_orders (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  plan_code text not null references public.pricing_plans (code) on update cascade on delete restrict,
  promo_code_id uuid references public.promo_codes (id) on delete restrict,
  base_amount_uzs bigint not null,
  discount_uzs bigint not null default 0,
  amount_uzs bigint not null,
  provider text not null,
  -- What the organizer tells the admin to find the payment (phone, card tail, time).
  payer_note text,
  status text not null default 'submitted',
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  reviewed_by uuid references auth.users (id) on delete set null,
  reviewed_at timestamptz,
  -- Click/Payme transaction id entered by the admin on confirmation.
  payment_reference text,
  -- Rejection reason shown to the organizer.
  review_note text,
  subscription_id uuid references public.subscriptions (id) on delete set null,
  constraint payment_orders_provider_check check (provider in ('click', 'payme')),
  constraint payment_orders_status_check check (status in ('submitted', 'confirmed', 'rejected', 'cancelled')),
  constraint payment_orders_amounts_check check (
    base_amount_uzs >= 0 and discount_uzs >= 0 and amount_uzs >= 0 and amount_uzs = base_amount_uzs - discount_uzs
  ),
  constraint payment_orders_payer_note_check check (payer_note is null or char_length(payer_note) <= 200),
  constraint payment_orders_review_note_check check (review_note is null or char_length(review_note) <= 300),
  constraint payment_orders_reviewed_check check ((status = 'submitted') = (reviewed_at is null))
);

-- One order waiting for review per organization.
create unique index payment_orders_one_open_idx on public.payment_orders (organization_id) where status = 'submitted';
create index payment_orders_organization_created_idx on public.payment_orders (organization_id, created_at desc);
create index payment_orders_status_created_idx on public.payment_orders (status, created_at desc);
create index payment_orders_plan_code_idx on public.payment_orders (plan_code);
create index payment_orders_promo_code_id_idx on public.payment_orders (promo_code_id);
create index payment_orders_created_by_idx on public.payment_orders (created_by);
create index payment_orders_reviewed_by_idx on public.payment_orders (reviewed_by);
create index payment_orders_subscription_id_idx on public.payment_orders (subscription_id);

alter table public.payment_orders enable row level security;

create policy payment_orders_select_admins
  on public.payment_orders
  for select
  to authenticated
  using (public.has_organization_role(organization_id, array['admin']::public.app_role[]));

create policy payment_orders_require_verified_mfa_when_enrolled
  on public.payment_orders
  as restrictive
  for all
  to authenticated
  using ((select private.mfa_access_allowed()))
  with check ((select private.mfa_access_allowed()));

revoke all on table public.payment_orders from anon, authenticated;
grant select on table public.payment_orders to authenticated;

-- 3. Organizer actions ---------------------------------------------------------------

-- Only the organizer (a Google account without an invite seat) pays.
create or replace function private.require_paying_organizer(target_organization_id uuid)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if (select auth.uid()) is null
    or private.is_anonymous_user()
    or not public.has_organization_role(target_organization_id, array['admin']::public.app_role[])
    or exists (
      select 1 from public.invites
      where organization_id = target_organization_id
        and holder_user_id = (select auth.uid())
    ) then
    raise exception using errcode = '42501', message = 'payment_requires_organizer';
  end if;
end;
$$;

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

  if payment_provider is null or payment_provider not in ('click', 'payme') then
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

create or replace function private.cancel_payment_order(target_order_id uuid)
returns public.payment_orders
language plpgsql
security definer
set search_path = ''
as $$
declare
  target public.payment_orders%rowtype;
begin
  select * into target from public.payment_orders where id = target_order_id for update;
  if not found then
    raise exception using errcode = 'P0002', message = 'payment_order_not_found';
  end if;
  perform private.require_paying_organizer(target.organization_id);
  if target.status <> 'submitted' then
    raise exception using errcode = '22023', message = 'payment_order_not_open';
  end if;

  update public.payment_orders
     set status = 'cancelled', reviewed_by = (select auth.uid()), reviewed_at = now()
   where id = target.id
  returning * into target;
  return target;
end;
$$;

-- 4. Platform admin actions ------------------------------------------------------------

create or replace function private.admin_list_payment_orders()
returns table (
  id uuid,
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
  select payment_order.id, payment_order.organization_id, organization.name, creator.email::text,
         payment_order.plan_code, plan.name, promo.code, payment_order.base_amount_uzs,
         payment_order.discount_uzs, payment_order.amount_uzs, payment_order.provider,
         payment_order.payer_note, payment_order.status, payment_order.created_at,
         payment_order.reviewed_at, reviewer.email::text, payment_order.payment_reference,
         payment_order.review_note
  from public.payment_orders as payment_order
  join public.organizations as organization on organization.id = payment_order.organization_id
  join public.pricing_plans as plan on plan.code = payment_order.plan_code
  left join public.promo_codes as promo on promo.id = payment_order.promo_code_id
  left join auth.users as creator on creator.id = payment_order.created_by
  left join auth.users as reviewer on reviewer.id = payment_order.reviewed_by
  order by (payment_order.status = 'submitted') desc, payment_order.created_at desc
  limit 300;
end;
$$;

create or replace function private.admin_confirm_payment_order(target_order_id uuid, reference text)
returns public.payment_orders
language plpgsql
security definer
set search_path = ''
as $$
declare
  target public.payment_orders%rowtype;
  clean_reference text := nullif(btrim(coalesce(reference, '')), '');
  activated public.subscriptions%rowtype;
begin
  perform private.require_platform_admin();
  if clean_reference is not null and char_length(clean_reference) > 120 then
    raise exception using errcode = '22023', message = 'payment_reference_too_long';
  end if;

  select * into target from public.payment_orders where id = target_order_id for update;
  if not found then
    raise exception using errcode = 'P0002', message = 'payment_order_not_found';
  end if;
  if target.status <> 'submitted' then
    raise exception using errcode = '22023', message = 'payment_order_not_open';
  end if;

  begin
    activated := private.activate_subscription(
      target.organization_id,
      target.plan_code,
      target.provider,
      coalesce(clean_reference, 'order:' || target.id::text),
      target.amount_uzs
    );
  exception when unique_violation then
    raise exception using errcode = '23505', message = 'payment_reference_used';
  end;

  if target.promo_code_id is not null then
    insert into public.promo_redemptions (promo_code_id, user_id, organization_id, plan_code, discount_uzs)
    values (target.promo_code_id, target.created_by, target.organization_id, target.plan_code, target.discount_uzs);
  end if;

  update public.payment_orders
     set status = 'confirmed',
         reviewed_by = (select auth.uid()),
         reviewed_at = now(),
         payment_reference = clean_reference,
         subscription_id = activated.id
   where id = target.id
  returning * into target;
  return target;
end;
$$;

create or replace function private.admin_reject_payment_order(target_order_id uuid, reason text)
returns public.payment_orders
language plpgsql
security definer
set search_path = ''
as $$
declare
  target public.payment_orders%rowtype;
  clean_reason text := nullif(btrim(coalesce(reason, '')), '');
begin
  perform private.require_platform_admin();
  if clean_reason is not null and char_length(clean_reason) > 300 then
    raise exception using errcode = '22023', message = 'review_note_too_long';
  end if;

  select * into target from public.payment_orders where id = target_order_id for update;
  if not found then
    raise exception using errcode = 'P0002', message = 'payment_order_not_found';
  end if;
  if target.status <> 'submitted' then
    raise exception using errcode = '22023', message = 'payment_order_not_open';
  end if;

  update public.payment_orders
     set status = 'rejected', reviewed_by = (select auth.uid()), reviewed_at = now(), review_note = clean_reason
   where id = target.id
  returning * into target;
  return target;
end;
$$;

-- Every organization with its organizer and current subscription.
create or replace function private.admin_list_organizations()
returns table (
  organization_id uuid,
  organization_name text,
  organizer_email text,
  created_at timestamptz,
  access text,
  plan_name text,
  expires_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_platform_admin();

  return query
  select organization.id, organization.name, organizer.email::text, organization.created_at,
         private.organization_access(organization.id), latest.plan_name, latest.expires_at
  from public.organizations as organization
  left join lateral (
    select account.email
    from public.organization_members as member
    join auth.users as account on account.id = member.user_id
    where member.organization_id = organization.id
      and member.role = 'admin'
      and member.status = 'active'
      and not account.is_anonymous
    order by member.created_at
    limit 1
  ) as organizer on true
  left join lateral (
    select plan.name as plan_name, subscription.expires_at
    from public.subscriptions as subscription
    join public.pricing_plans as plan on plan.code = subscription.plan_code
    where subscription.organization_id = organization.id
    order by subscription.expires_at desc
    limit 1
  ) as latest on true
  order by organization.created_at desc
  limit 500;
end;
$$;

-- Manual activation (gifts, stadium packages, fixes). Without period_days the
-- plan's own duration is used.
create or replace function private.admin_activate_subscription(
  target_organization_id uuid,
  target_plan_code text,
  period_days integer
)
returns public.subscriptions
language plpgsql
security definer
set search_path = ''
as $$
declare
  start_at timestamptz;
begin
  perform private.require_platform_admin();
  if period_days is null then
    return private.activate_subscription(target_organization_id, target_plan_code);
  end if;
  if period_days not between 1 and 730 then
    raise exception using errcode = '22023', message = 'subscription_period_invalid';
  end if;

  perform 1 from public.organizations where id = target_organization_id for update;
  start_at := greatest(now(), (
    select max(expires_at) from public.subscriptions
    where organization_id = target_organization_id and expires_at > now()
  ));
  return private.activate_subscription(
    target_organization_id, target_plan_code, 'manual', null, null,
    start_at, start_at + make_interval(days => period_days)
  );
end;
$$;

revoke all on function private.is_platform_admin() from public, anon, authenticated;
revoke all on function private.require_platform_admin() from public, anon, authenticated;
revoke all on function private.require_paying_organizer(uuid) from public, anon, authenticated;
revoke all on function private.submit_payment_order(uuid, text, text, text, text) from public, anon, authenticated;
revoke all on function private.cancel_payment_order(uuid) from public, anon, authenticated;
revoke all on function private.admin_list_payment_orders() from public, anon, authenticated;
revoke all on function private.admin_confirm_payment_order(uuid, text) from public, anon, authenticated;
revoke all on function private.admin_reject_payment_order(uuid, text) from public, anon, authenticated;
revoke all on function private.admin_list_organizations() from public, anon, authenticated;
revoke all on function private.admin_activate_subscription(uuid, text, integer) from public, anon, authenticated;

grant execute on function private.is_platform_admin() to authenticated;
grant execute on function private.submit_payment_order(uuid, text, text, text, text) to authenticated;
grant execute on function private.cancel_payment_order(uuid) to authenticated;
grant execute on function private.admin_list_payment_orders() to authenticated;
grant execute on function private.admin_confirm_payment_order(uuid, text) to authenticated;
grant execute on function private.admin_reject_payment_order(uuid, text) to authenticated;
grant execute on function private.admin_list_organizations() to authenticated;
grant execute on function private.admin_activate_subscription(uuid, text, integer) to authenticated;

-- 5. Public wrappers -------------------------------------------------------------------

create or replace function public.is_platform_admin()
returns boolean
language sql
stable
security invoker
set search_path = ''
as $$ select private.is_platform_admin(); $$;

create or replace function public.submit_payment_order(
  target_organization_id uuid,
  target_plan_code text,
  promo_code text,
  payment_provider text,
  note text
)
returns public.payment_orders
language sql
security invoker
set search_path = ''
as $$ select * from private.submit_payment_order(target_organization_id, target_plan_code, promo_code, payment_provider, note); $$;

create or replace function public.cancel_payment_order(target_order_id uuid)
returns public.payment_orders
language sql
security invoker
set search_path = ''
as $$ select * from private.cancel_payment_order(target_order_id); $$;

create or replace function public.admin_list_payment_orders()
returns table (
  id uuid,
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

create or replace function public.admin_confirm_payment_order(target_order_id uuid, reference text)
returns public.payment_orders
language sql
security invoker
set search_path = ''
as $$ select * from private.admin_confirm_payment_order(target_order_id, reference); $$;

create or replace function public.admin_reject_payment_order(target_order_id uuid, reason text)
returns public.payment_orders
language sql
security invoker
set search_path = ''
as $$ select * from private.admin_reject_payment_order(target_order_id, reason); $$;

create or replace function public.admin_list_organizations()
returns table (
  organization_id uuid,
  organization_name text,
  organizer_email text,
  created_at timestamptz,
  access text,
  plan_name text,
  expires_at timestamptz
)
language sql
stable
security invoker
set search_path = ''
as $$ select * from private.admin_list_organizations(); $$;

create or replace function public.admin_activate_subscription(
  target_organization_id uuid,
  target_plan_code text,
  period_days integer
)
returns public.subscriptions
language sql
security invoker
set search_path = ''
as $$ select * from private.admin_activate_subscription(target_organization_id, target_plan_code, period_days); $$;

revoke all on function public.is_platform_admin() from public, anon, authenticated;
revoke all on function public.submit_payment_order(uuid, text, text, text, text) from public, anon, authenticated;
revoke all on function public.cancel_payment_order(uuid) from public, anon, authenticated;
revoke all on function public.admin_list_payment_orders() from public, anon, authenticated;
revoke all on function public.admin_confirm_payment_order(uuid, text) from public, anon, authenticated;
revoke all on function public.admin_reject_payment_order(uuid, text) from public, anon, authenticated;
revoke all on function public.admin_list_organizations() from public, anon, authenticated;
revoke all on function public.admin_activate_subscription(uuid, text, integer) from public, anon, authenticated;

grant execute on function public.is_platform_admin() to authenticated;
grant execute on function public.submit_payment_order(uuid, text, text, text, text) to authenticated;
grant execute on function public.cancel_payment_order(uuid) to authenticated;
grant execute on function public.admin_list_payment_orders() to authenticated;
grant execute on function public.admin_confirm_payment_order(uuid, text) to authenticated;
grant execute on function public.admin_reject_payment_order(uuid, text) to authenticated;
grant execute on function public.admin_list_organizations() to authenticated;
grant execute on function public.admin_activate_subscription(uuid, text, integer) to authenticated;
