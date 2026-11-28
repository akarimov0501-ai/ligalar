import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { buildPaymentsReportSheets, isReportMonth, paymentsReportFilename, tashkentMonthOf } from "../lib/payments-report.ts";
import type { AdminPaymentsReportRow } from "../lib/supabase/types.ts";

function row(overrides: Partial<AdminPaymentsReportRow>): AdminPaymentsReportRow {
  return {
    kind: "order",
    occurred_at: "2026-10-05T10:00:00Z",
    order_number: 1001,
    organization_name: "Liga",
    organizer_email: "org@example.invalid",
    plan_code: "amateur_7d",
    plan_name: "Havaskor 7 kun",
    provider: "card",
    base_amount_uzs: 100000,
    discount_uzs: 0,
    amount_uzs: 100000,
    promo_code: null,
    payment_reference: null,
    payer_note: null,
    reviewed_by_email: "admin@example.invalid",
    subscription_revoked_at: null,
    ...overrides
  };
}

describe("monthly payments report", () => {
  it("puts an instant in its Tashkent month", () => {
    assert.equal(tashkentMonthOf("2026-10-31T18:59:00Z"), "2026-10");
    assert.equal(tashkentMonthOf("2026-10-31T19:00:00Z"), "2026-11");
  });

  it("accepts only YYYY-MM months", () => {
    assert.equal(isReportMonth("2026-10"), true);
    for (const value of ["", "2026-13", "2026-1", "2026-10-01", "x"]) assert.equal(isReportMonth(value), false);
    assert.equal(paymentsReportFilename("2026-10"), "ligalar-tolovlar-2026-10.xlsx");
  });

  it("sums confirmed payments by provider and lists hand activations apart", () => {
    const rows = [
      row({}),
      row({ order_number: 1002, provider: "click", base_amount_uzs: 200000, discount_uzs: 20000, amount_uzs: 180000, promo_code: "SALE" }),
      row({ kind: "manual", order_number: null, provider: "manual", base_amount_uzs: null, discount_uzs: null, amount_uzs: null, reviewed_by_email: null })
    ];
    const [summary, payments, manual] = buildPaymentsReportSheets({ month: "2026-10", rows, exportedAt: new Date("2026-11-01T05:00:00Z") });
    const value = (label: string) => summary.rows.find((line) => line[0] === label)?.[1];

    assert.deepEqual([summary.name, payments.name, manual.name], ["Jami", "To‘lovlar", "Qo‘lda faollashtirilgan"]);
    assert.equal(value("Oy"), "2026-10");
    assert.equal(value("Tasdiqlangan to‘lovlar"), 2);
    assert.equal(value("Tarif narxi jami, so‘m"), 300000);
    assert.equal(value("Chegirmalar jami, so‘m"), 20000);
    assert.equal(value("Tushum jami, so‘m"), 280000);
    assert.equal(value("Tushum: Karta, so‘m"), 100000);
    assert.equal(value("Tushum: Click, so‘m"), 180000);
    assert.equal(value("Tushum: Payme, so‘m"), undefined);
    assert.equal(value("Qo‘lda faollashtirilgan obunalar"), 1);

    // Header, two payments and the total line; amounts stay numbers for Excel sums.
    assert.equal(payments.rows.length, 4);
    assert.equal(payments.rows[2][1], "LG-1002");
    assert.equal(payments.rows[2][9], 180000);
    assert.deepEqual(payments.rows[3].slice(8), ["Jami", 280000]);
    assert.equal(manual.rows.length, 2);
    assert.equal(manual.rows[1][1], "Liga");
  });

  it("builds an empty month without failing", () => {
    const [summary, payments, manual] = buildPaymentsReportSheets({ month: "2026-09", rows: [] });
    assert.equal(summary.rows.find((line) => line[0] === "Tushum jami, so‘m")?.[1], 0);
    assert.equal(payments.rows.length, 2);
    assert.equal(manual.rows.length, 1);
  });
});
