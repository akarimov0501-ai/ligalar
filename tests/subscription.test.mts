import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { canWrite, daysUntil, describeAccessError, emptySubscriptionStatus, getQueuedPlanStart, hasTournamentSlot, isSequentialPlan, tournamentLimitReached } from "../lib/subscription.ts";

describe("subscription access", () => {
  it("writes only with a running subscription", () => {
    assert.equal(canWrite("full"), true);
    assert.equal(canWrite("read_only"), false);
    assert.equal(canWrite("none"), false);
  });

  it("creates tournaments only while the plan has a free slot", () => {
    const running = { ...emptySubscriptionStatus, access: "full" as const, tournament_limit: 2, tournaments_used: 1 };
    assert.equal(hasTournamentSlot(running), true);
    assert.equal(tournamentLimitReached({ ...running, tournaments_used: 2 }), true);
    assert.equal(hasTournamentSlot({ ...running, tournaments_used: 2 }), false);
    assert.equal(hasTournamentSlot({ ...running, access: "read_only" }), false);
    assert.equal(tournamentLimitReached(emptySubscriptionStatus), false);
    assert.equal(isSequentialPlan({ ...running, plan_category: "amateur" }), true);
    assert.equal(isSequentialPlan({ ...running, plan_category: "stadium" }), false);
  });

  it("counts remaining days", () => {
    const now = Date.parse("2026-10-04T00:00:00Z");
    assert.equal(daysUntil("2026-10-05T12:00:00Z", now), 2);
    assert.equal(daysUntil("2026-10-01T00:00:00Z", now), 0);
    assert.equal(daysUntil(null, now), 0);
  });

  it("maps database codes to messages", () => {
    assert.match(describeAccessError("ERROR: subscription_required") ?? "", /Obuna/);
    assert.match(describeAccessError("tournament_limit_reached") ?? "", /turnirlar limiti/);
    assert.match(describeAccessError("unfinished_tournament_limit") ?? "", /joriy turnirni yakunlang/);
    assert.match(describeAccessError("subscription_extension_not_available") ?? "", /Uzaytirish mavjud emas/);
    assert.match(describeAccessError("extension_requires_organizer") ?? "", /tashkilotchi/);
    assert.equal(describeAccessError("something else"), null);
  });

  it("maps payment order codes without matching shorter codes first", () => {
    assert.match(describeAccessError("ERROR: payment_order_already_open") ?? "", /ochiq to‘lov buyurtmasi/);
    assert.match(describeAccessError("ERROR: subscription_period_required") ?? "", /muddatni/);
    assert.match(describeAccessError("ERROR: platform_admin_required") ?? "", /administratori/);
  });
});

describe("getQueuedPlanStart", () => {
  const now = Date.parse("2026-10-13T12:00:00Z");
  const amateur = { ...emptySubscriptionStatus, access: "full" as const, plan_category: "amateur" as const, tournament_limit: 1, tournaments_used: 1 };
  const stadium = { ...emptySubscriptionStatus, access: "full" as const, plan_category: "stadium" as const, tournament_limit: 10, tournaments_used: 3 };

  it("queues a new plan after the latest paid period while an amateur plan runs", () => {
    assert.equal(getQueuedPlanStart(amateur, "2026-10-20T12:00:00Z", now), "2026-10-20T12:00:00Z");
  });

  it("queues after a package only while it has a free tournament slot", () => {
    assert.equal(getQueuedPlanStart(stadium, "2027-01-01T00:00:00Z", now), "2027-01-01T00:00:00Z");
    assert.equal(getQueuedPlanStart({ ...stadium, tournaments_used: 10 }, "2027-01-01T00:00:00Z", now), null);
  });

  it("starts at once without a running subscription", () => {
    assert.equal(getQueuedPlanStart({ ...amateur, access: "read_only" }, "2026-10-20T12:00:00Z", now), null);
    assert.equal(getQueuedPlanStart(amateur, null, now), null);
    assert.equal(getQueuedPlanStart(amateur, "2026-10-12T12:00:00Z", now), null);
  });
});
