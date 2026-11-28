import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { fallbackPricingPlans, planHeadline, planOptionLabel, planPeriodLabel, splitPlansByCategory, viewerSeatLimit } from "../lib/pricing-plans.ts";

describe("pricing plan labels", () => {
  it("names amateur periods the way /pricing and the oferta do", () => {
    assert.equal(planPeriodLabel(7), "7 kun");
    assert.equal(planPeriodLabel(30), "1 oy");
    assert.equal(planPeriodLabel(null), "");
  });

  it("describes each plan in one line and for the picker", () => {
    const [weekly] = fallbackPricingPlans;
    const stadium = fallbackPricingPlans.find((plan) => plan.code === "stadium_10")!;
    assert.equal(planHeadline(weekly), "7 kun");
    assert.equal(planHeadline(stadium), "10 ta turnir");
    assert.equal(planOptionLabel(weekly), "Havaskor · 7 kun");
    assert.equal(planOptionLabel(stadium), "Stadion · 10 ta turnir");
  });
});

describe("splitPlansByCategory", () => {
  it("groups plans by category in price order", () => {
    const shuffled = [...fallbackPricingPlans].reverse();
    const { amateur, stadium } = splitPlansByCategory(shuffled);
    assert.deepEqual(amateur.map((plan) => plan.code), ["amateur_7d", "amateur_15d", "amateur_20d", "amateur_30d"]);
    assert.deepEqual(stadium.map((plan) => plan.code), ["stadium_10", "stadium_20"]);
  });
});

describe("viewerSeatLimit", () => {
  it("takes the largest seat limit and is 0 without plans", () => {
    assert.equal(viewerSeatLimit(fallbackPricingPlans), 7);
    assert.equal(viewerSeatLimit([{ staff_invite_limit: 7 }, { staff_invite_limit: 10 }]), 10);
    assert.equal(viewerSeatLimit([]), 0);
  });
});
