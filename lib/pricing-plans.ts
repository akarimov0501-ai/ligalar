import type { PricingPlanSummary } from "./supabase/types.ts";

// The plans as public.pricing_plans held them on 2026-10-19. /pricing shows these only when
// the database cannot be read (no Supabase env in a build, or an outage); the live prices
// always come from list_pricing_plans.
export const fallbackPricingPlans: PricingPlanSummary[] = [
  { code: "amateur_7d", category: "amateur", name: "Havaskor — 7 kun", duration_days: 7, tournament_limit: 1, team_limit: 8, staff_invite_limit: 7, price_uzs: 20000 },
  { code: "amateur_15d", category: "amateur", name: "Havaskor — 15 kun", duration_days: 15, tournament_limit: 1, team_limit: 12, staff_invite_limit: 7, price_uzs: 35000 },
  { code: "amateur_20d", category: "amateur", name: "Havaskor — 20 kun", duration_days: 20, tournament_limit: 1, team_limit: 16, staff_invite_limit: 7, price_uzs: 45000 },
  { code: "amateur_30d", category: "amateur", name: "Havaskor — 1 oy", duration_days: 30, tournament_limit: 2, team_limit: 20, staff_invite_limit: 7, price_uzs: 60000 },
  { code: "stadium_10", category: "stadium", name: "Stadion — 10 turnir", duration_days: null, tournament_limit: 10, team_limit: 24, staff_invite_limit: 7, price_uzs: 200000 },
  { code: "stadium_20", category: "stadium", name: "Stadion — 20 turnir", duration_days: null, tournament_limit: 20, team_limit: 32, staff_invite_limit: 7, price_uzs: 350000 }
];

// "7 kun", "1 oy" (30 days): the amateur period as /pricing and the oferta call it.
export function planPeriodLabel(durationDays: number | null) {
  if (durationDays === null) return "";
  return durationDays === 30 ? "1 oy" : `${durationDays} kun`;
}

// What a plan offers in one line: the period for amateur plans, the package size for stadium ones.
export function planHeadline(plan: Pick<PricingPlanSummary, "category" | "duration_days" | "tournament_limit">) {
  return plan.category === "amateur" ? planPeriodLabel(plan.duration_days) : `${plan.tournament_limit} ta turnir`;
}

// "Havaskor · 7 kun", "Stadion · 10 ta turnir": the plan picker label.
export function planOptionLabel(plan: Pick<PricingPlanSummary, "category" | "duration_days" | "tournament_limit">) {
  return `${plan.category === "amateur" ? "Havaskor" : "Stadion"} · ${planHeadline(plan)}`;
}

// The viewer seats every plan gives (the largest, should plans ever differ).
export function viewerSeatLimit(plans: Pick<PricingPlanSummary, "staff_invite_limit">[]) {
  return plans.reduce((limit, plan) => Math.max(limit, plan.staff_invite_limit), 0);
}

export function splitPlansByCategory(plans: PricingPlanSummary[]) {
  const byPrice = [...plans].sort((left, right) => left.price_uzs - right.price_uzs);
  return {
    amateur: byPrice.filter((plan) => plan.category === "amateur"),
    stadium: byPrice.filter((plan) => plan.category === "stadium")
  };
}
