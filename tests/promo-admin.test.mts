import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { buildPromoCreateArgs, describePromoError, getPromoState, type AdminPromoCode, type PromoDraft } from "../lib/promo-admin.ts";

const draft: PromoDraft = { code: " bahor-25 ", discountType: "percent", discountValue: "25", planCode: "", maxRedemptions: "", startDate: "", endDate: "" };

function build(changes: Partial<PromoDraft>) {
  return buildPromoCreateArgs({ ...draft, ...changes });
}

describe("buildPromoCreateArgs", () => {
  it("normalizes the code and leaves optional fields empty", () => {
    assert.deepEqual(build({}), {
      args: { promo_code: "BAHOR-25", promo_discount_type: "percent", promo_discount_value: 25, promo_plan_code: null, promo_max_redemptions: null, promo_starts_at: null, promo_expires_at: null }
    });
  });

  it("turns Tashkent days into the start of the first and the end of the last day", () => {
    const result = build({ planCode: "amateur_15d", maxRedemptions: "3", startDate: "2026-11-01", endDate: "2026-11-30", discountType: "fixed", discountValue: "10 000" });
    assert.ok("args" in result);
    assert.equal(result.args.promo_plan_code, "amateur_15d");
    assert.equal(result.args.promo_max_redemptions, 3);
    assert.equal(result.args.promo_discount_value, 10000);
    assert.equal(result.args.promo_starts_at, "2026-10-31T19:00:00.000Z");
    assert.equal(result.args.promo_expires_at, "2026-11-30T19:00:00.000Z");
  });

  it("refuses bad input with an Uzbek message", () => {
    for (const changes of [{ code: "ab" }, { code: "A B C" }, { discountValue: "0" }, { discountValue: "12.5" }, { discountValue: "150" }, { maxRedemptions: "0" }, { startDate: "2026-11-10", endDate: "2026-11-01" }]) {
      const result = build(changes);
      assert.ok("error" in result, JSON.stringify(changes));
    }
    assert.ok("args" in build({ discountType: "fixed", discountValue: "150" }), "a fixed 150 so'm discount is fine");
  });
});

describe("getPromoState", () => {
  const base: AdminPromoCode = { id: "p", code: "X", discount_type: "percent", discount_value: 10, applicable_plan_code: null, is_active: true, starts_at: null, expires_at: null, max_redemptions: null, created_at: "2026-10-01T00:00:00Z", redeemed: 0, reserved: 0 };
  const now = new Date("2026-10-19T12:00:00Z");

  it("follows the order get_pricing_quote checks", () => {
    assert.equal(getPromoState(base, now), "active");
    assert.equal(getPromoState({ ...base, is_active: false, expires_at: "2026-10-01T00:00:00Z" }, now), "off");
    assert.equal(getPromoState({ ...base, starts_at: "2026-10-20T00:00:00Z" }, now), "scheduled");
    assert.equal(getPromoState({ ...base, expires_at: "2026-10-19T12:00:00Z" }, now), "expired");
    assert.equal(getPromoState({ ...base, max_redemptions: 3, redeemed: 2, reserved: 1 }, now), "used_up");
    assert.equal(getPromoState({ ...base, max_redemptions: 3, redeemed: 2 }, now), "active");
  });
});

describe("describePromoError", () => {
  it("maps database errors and leaves unknown ones", () => {
    assert.equal(describePromoError("promo_code_taken"), "Bunday promokod allaqachon bor.");
    assert.equal(describePromoError("something else"), null);
    assert.equal(describePromoError(undefined), null);
  });
});
