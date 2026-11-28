import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { PAYMENT_ORDER_TTL_HOURS, formatCardNumber, formatOrderCode, getPaymentOrderDeadline, getPaymentOrderHoursLeft, parsePaymentCard } from "../lib/payment.ts";

describe("card payments", () => {
  it("formats the order number for the transfer comment", () => {
    assert.equal(formatOrderCode(1001), "LG-1001");
  });

  it("expires an unpaid order 72 hours after it was opened", () => {
    assert.equal(PAYMENT_ORDER_TTL_HOURS, 72);
    assert.equal(getPaymentOrderDeadline("2026-10-12T18:30:00+05:00"), "2026-10-15T13:30:00.000Z");
  });

  it("counts the hours an unpaid order has left, rounded up and never negative", () => {
    const opened = "2026-10-12T18:30:00+05:00";
    assert.equal(getPaymentOrderHoursLeft(opened, Date.parse("2026-10-12T18:30:00+05:00")), 72);
    assert.equal(getPaymentOrderHoursLeft(opened, Date.parse("2026-10-15T16:45:00+05:00")), 2);
    assert.equal(getPaymentOrderHoursLeft(opened, Date.parse("2026-10-15T18:29:00+05:00")), 1);
    assert.equal(getPaymentOrderHoursLeft(opened, Date.parse("2026-10-15T18:30:00+05:00")), 0);
    assert.equal(getPaymentOrderHoursLeft(opened, Date.parse("2026-10-16T09:00:00+05:00")), 0);
  });

  it("reads the card from the environment and ignores malformed values", () => {
    assert.deepEqual(parsePaymentCard(" 8600 1234-5678 9012 ", "  Ali   Valiyev "), { number: "8600123456789012", holder: "Ali Valiyev" });
    assert.deepEqual(parsePaymentCard("9860123456789012", undefined), { number: "9860123456789012", holder: null });
    assert.deepEqual(parsePaymentCard("9860123456789012", "x".repeat(81)), { number: "9860123456789012", holder: null });
    for (const value of [undefined, "", "8600 1234", "8600abcd56789012", "86001234567890123456"]) {
      assert.equal(parsePaymentCard(value, "Ali"), null);
    }
  });

  it("groups card digits by four", () => {
    assert.equal(formatCardNumber("8600123456789012"), "8600 1234 5678 9012");
    assert.equal(formatCardNumber("8600123456789012345"), "8600 1234 5678 9012 345");
  });
});
