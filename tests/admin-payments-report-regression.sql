-- Monthly payments report (admin_payments_report): Tashkent month bounds,
-- confirmed orders only, hand activations, platform admin only. Run with the
-- Supabase SQL editor/connector as postgres. All fixtures roll back.
begin;
do $$
declare
  organizer uuid := gen_random_uuid();
  owner uuid := gen_random_uuid();
  org_id uuid;
  october_order public.payment_orders%rowtype;
  november_order public.payment_orders%rowtype;
  open_order public.payment_orders%rowtype;
  manual public.subscriptions%rowtype;
  october_rows integer;
  november_rows integer;
begin
  insert into auth.users (id, email, raw_user_meta_data, is_anonymous)
  values
    (organizer, organizer::text || '@example.invalid', '{"full_name":"Organizer"}', false),
    (owner, owner::text || '@example.invalid', '{"full_name":"Owner"}', false);
  insert into private.platform_admins (user_id) values (owner);

  perform set_config('request.jwt.claims', jsonb_build_object('sub', organizer, 'role', 'authenticated', 'aal', 'aal1', 'is_anonymous', false)::text, true);
  set local role authenticated;
  org_id := public.create_organization('Report Liga', 'report-' || replace(organizer::text, '-', ''));
  october_order := public.submit_payment_order(org_id, 'amateur_7d', null, 'card', null);

  -- Only the platform admin reads the report.
  begin
    perform * from public.admin_payments_report(date '2026-10-01');
    raise exception 'Organizer read the payments report';
  exception when others then
    if sqlerrm not like '%platform_admin_required%' then raise; end if;
  end;

  perform set_config('request.jwt.claims', jsonb_build_object('sub', owner, 'role', 'authenticated', 'aal', 'aal1', 'is_anonymous', false)::text, true);
  october_order := public.admin_confirm_payment_order(october_order.id, 'TX-OCT');
  perform set_config('request.jwt.claims', jsonb_build_object('sub', organizer, 'role', 'authenticated', 'aal', 'aal1', 'is_anonymous', false)::text, true);
  november_order := public.submit_payment_order(org_id, 'amateur_15d', null, 'click', null);
  perform set_config('request.jwt.claims', jsonb_build_object('sub', owner, 'role', 'authenticated', 'aal', 'aal1', 'is_anonymous', false)::text, true);
  november_order := public.admin_confirm_payment_order(november_order.id, null);
  perform set_config('request.jwt.claims', jsonb_build_object('sub', organizer, 'role', 'authenticated', 'aal', 'aal1', 'is_anonymous', false)::text, true);
  open_order := public.submit_payment_order(org_id, 'amateur_7d', null, 'card', null);
  perform set_config('request.jwt.claims', jsonb_build_object('sub', owner, 'role', 'authenticated', 'aal', 'aal1', 'is_anonymous', false)::text, true);
  manual := public.admin_activate_subscription(org_id, 'stadium_10', 30);

  -- 23:30 and 00:30 Tashkent time on either side of the month change.
  reset role;
  update public.payment_orders set reviewed_at = timestamptz '2026-10-31 23:30:00+05' where id = october_order.id;
  update public.payment_orders set reviewed_at = timestamptz '2026-11-01 00:30:00+05' where id = november_order.id;
  update public.subscriptions set created_at = timestamptz '2026-11-15 12:00:00+05' where id = manual.id;

  set local role authenticated;
  select count(*) into october_rows from public.admin_payments_report(date '2026-10-17') as report
  where report.organization_name = 'Report Liga';
  if october_rows <> 1 or not exists (
    select 1 from public.admin_payments_report(date '2026-10-01') as report
    where report.kind = 'order' and report.order_number = october_order.order_number
      and report.payment_reference = 'TX-OCT' and report.amount_uzs = october_order.amount_uzs
      and report.reviewed_by_email = owner::text || '@example.invalid'
  ) then
    raise exception 'October report is wrong (% rows)', october_rows;
  end if;

  select count(*) into november_rows from public.admin_payments_report(date '2026-11-01') as report
  where report.organization_name = 'Report Liga';
  if november_rows <> 2 or not exists (
    select 1 from public.admin_payments_report(date '2026-11-01') as report
    where report.kind = 'manual' and report.plan_code = 'stadium_10' and report.amount_uzs is null
      and report.organizer_email = organizer::text || '@example.invalid'
  ) or exists (
    select 1 from public.admin_payments_report(date '2026-11-01') as report
    where report.order_number = open_order.order_number
  ) then
    raise exception 'November report is wrong (% rows)', november_rows;
  end if;

  begin
    perform * from public.admin_payments_report(null);
    raise exception 'Report without a month accepted';
  exception when others then
    if sqlerrm not like '%report_month_required%' then raise; end if;
  end;

  reset role;
end;
$$;
rollback;
