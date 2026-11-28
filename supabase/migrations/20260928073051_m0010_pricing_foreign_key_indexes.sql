create index if not exists promo_codes_applicable_plan_code_idx
  on public.promo_codes(applicable_plan_code);

create index if not exists promo_redemptions_organization_id_idx
  on public.promo_redemptions(organization_id);

create index if not exists promo_redemptions_plan_code_idx
  on public.promo_redemptions(plan_code);
