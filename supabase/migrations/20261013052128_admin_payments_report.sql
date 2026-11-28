-- Monthly payments report for the platform admin (the xlsx export in /admin,
-- kept for the self-employed tax return).
--
-- Rows for one calendar month in Asia/Tashkent:
-- * 'order'  — payment orders confirmed in the month (income on the day the
--              admin confirmed the transfer);
-- * 'manual' — subscriptions activated by hand in the month. They carry no
--              amount, so the admin checks them against the card statement
--              (e.g. a late transfer for an expired order).

create or replace function private.admin_payments_report(report_month date)
returns table (
  kind text,
  occurred_at timestamptz,
  order_number bigint,
  organization_name text,
  organizer_email text,
  plan_code text,
  plan_name text,
  provider text,
  base_amount_uzs bigint,
  discount_uzs bigint,
  amount_uzs bigint,
  promo_code text,
  payment_reference text,
  payer_note text,
  reviewed_by_email text,
  subscription_revoked_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  month_start timestamptz;
  month_end timestamptz;
begin
  perform private.require_platform_admin();
  if report_month is null then
    raise exception using errcode = '22023', message = 'report_month_required';
  end if;

  month_start := date_trunc('month', report_month)::timestamp at time zone 'Asia/Tashkent';
  month_end := (date_trunc('month', report_month) + interval '1 month')::timestamp at time zone 'Asia/Tashkent';

  return query
  select 'order'::text, payment_order.reviewed_at, payment_order.order_number, organization.name,
         creator.email::text, payment_order.plan_code, plan.name, payment_order.provider,
         payment_order.base_amount_uzs, payment_order.discount_uzs, payment_order.amount_uzs,
         promo.code, payment_order.payment_reference, payment_order.payer_note,
         reviewer.email::text, subscription.revoked_at
  from public.payment_orders as payment_order
  join public.organizations as organization on organization.id = payment_order.organization_id
  join public.pricing_plans as plan on plan.code = payment_order.plan_code
  left join public.promo_codes as promo on promo.id = payment_order.promo_code_id
  left join public.subscriptions as subscription on subscription.id = payment_order.subscription_id
  left join auth.users as creator on creator.id = payment_order.created_by
  left join auth.users as reviewer on reviewer.id = payment_order.reviewed_by
  where payment_order.status = 'confirmed'
    and payment_order.reviewed_at >= month_start
    and payment_order.reviewed_at < month_end

  union all

  select 'manual'::text, subscription.created_at, null::bigint, organization.name,
         organizer.email::text, subscription.plan_code, plan.name, subscription.provider,
         null::bigint, null::bigint, subscription.amount_uzs,
         null::text, subscription.payment_reference, null::text,
         null::text, subscription.revoked_at
  from public.subscriptions as subscription
  join public.organizations as organization on organization.id = subscription.organization_id
  join public.pricing_plans as plan on plan.code = subscription.plan_code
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
  where subscription.provider = 'manual'
    and subscription.created_at >= month_start
    and subscription.created_at < month_end

  order by 2;
end;
$$;

create or replace function public.admin_payments_report(report_month date)
returns table (
  kind text,
  occurred_at timestamptz,
  order_number bigint,
  organization_name text,
  organizer_email text,
  plan_code text,
  plan_name text,
  provider text,
  base_amount_uzs bigint,
  discount_uzs bigint,
  amount_uzs bigint,
  promo_code text,
  payment_reference text,
  payer_note text,
  reviewed_by_email text,
  subscription_revoked_at timestamptz
)
language sql
stable
security invoker
set search_path = ''
as $$ select * from private.admin_payments_report(report_month); $$;

revoke all on function private.admin_payments_report(date) from public, anon, authenticated;
revoke all on function public.admin_payments_report(date) from public, anon, authenticated;
grant execute on function private.admin_payments_report(date) to authenticated;
grant execute on function public.admin_payments_report(date) to authenticated;
