drop policy if exists "pricing_plans_no_direct_access" on public.pricing_plans;
create policy "pricing_plans_no_direct_access"
on public.pricing_plans
for all
to anon, authenticated
using (false)
with check (false);

drop policy if exists "promo_codes_no_direct_access" on public.promo_codes;
create policy "promo_codes_no_direct_access"
on public.promo_codes
for all
to anon, authenticated
using (false)
with check (false);

drop policy if exists "promo_redemptions_no_direct_access" on public.promo_redemptions;
create policy "promo_redemptions_no_direct_access"
on public.promo_redemptions
for all
to anon, authenticated
using (false)
with check (false);

revoke execute on function public.get_pricing_quote(text, text) from authenticated;
grant execute on function public.get_pricing_quote(text, text) to anon;
