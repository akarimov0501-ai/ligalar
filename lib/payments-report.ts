// Relative .ts imports keep this module runnable under `node --test`.
import { formatTashkentDateTime, tashkentDateOf } from "./date.ts";
import type { AdminPaymentsReportRow, PaymentProvider } from "@/lib/supabase/types";
import type { XlsxSheet } from "@/lib/xlsx";

// The monthly payments workbook from /admin, kept for the self-employed tax
// return: a summary, the confirmed payments (income on the confirmation day,
// Tashkent time) and the subscriptions activated by hand, which carry no
// amount and are checked against the card statement. Like the rest of
// /admin, the workbook is Uzbek only.

export type PaymentsReportInput = {
  month: string; // "YYYY-MM"
  rows: readonly AdminPaymentsReportRow[];
  exportedAt?: Date;
};

const providerLabels: Record<PaymentProvider | "manual", string> = {
  card: "Karta",
  click: "Click",
  payme: "Payme",
  manual: "Qo‘lda"
};

// "YYYY-MM" of the Tashkent calendar month an instant falls in.
export function tashkentMonthOf(value: Date | string | number) {
  return tashkentDateOf(value).slice(0, 7);
}

export function isReportMonth(value: string) {
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(value);
}

export function buildPaymentsReportSheets(input: PaymentsReportInput): XlsxSheet[] {
  const orders = input.rows.filter((row) => row.kind === "order");
  const manual = input.rows.filter((row) => row.kind === "manual");
  const sum = (values: Array<number | null>) => values.reduce<number>((total, value) => total + (value ?? 0), 0);
  const providers = (["card", "click", "payme"] as const)
    .map((provider) => ({ provider, rows: orders.filter((row) => row.provider === provider) }))
    .filter((group) => group.rows.length > 0);

  const summary: XlsxSheet = {
    name: "Jami",
    rows: [
      ["Ma’lumot", "Qiymat"],
      ["Oy", input.month],
      ["Tasdiqlangan to‘lovlar", orders.length],
      ["Tarif narxi jami, so‘m", sum(orders.map((row) => row.base_amount_uzs))],
      ["Chegirmalar jami, so‘m", sum(orders.map((row) => row.discount_uzs))],
      ["Tushum jami, so‘m", sum(orders.map((row) => row.amount_uzs))],
      ...providers.map((group): [string, number] => [`Tushum: ${providerLabels[group.provider]}, so‘m`, sum(group.rows.map((row) => row.amount_uzs))]),
      ["Qo‘lda faollashtirilgan obunalar", manual.length],
      ["Tayyorlangan", formatTashkentDateTime(input.exportedAt ?? new Date())],
      ["Izoh", "Tushum admin to‘lovni tasdiqlagan kun bo‘yicha (Toshkent vaqti). Qo‘lda faollashtirilgan obunalar summasiz — ularni karta ko‘chirmasi bilan solishtiring."]
    ]
  };

  const payments: XlsxSheet = {
    name: "To‘lovlar",
    rows: [
      ["Tasdiqlangan", "Buyurtma", "Liga", "Tashkilotchi", "Tarif", "To‘lov usuli", "Tarif narxi, so‘m", "Chegirma, so‘m", "Promokod", "Tushum, so‘m", "Tranzaksiya ID", "To‘lovchi izohi", "Tasdiqlagan", "Obuna to‘xtatilgan"],
      ...orders.map((row) => [
        formatTashkentDateTime(row.occurred_at),
        row.order_number === null ? "" : `LG-${row.order_number}`,
        row.organization_name,
        row.organizer_email ?? "",
        row.plan_name,
        providerLabels[row.provider],
        row.base_amount_uzs,
        row.discount_uzs,
        row.promo_code ?? "",
        row.amount_uzs,
        row.payment_reference ?? "",
        row.payer_note ?? "",
        row.reviewed_by_email ?? "",
        row.subscription_revoked_at ? formatTashkentDateTime(row.subscription_revoked_at) : ""
      ]),
      ["", "", "", "", "", "", "", "", "Jami", sum(orders.map((row) => row.amount_uzs))]
    ]
  };

  const manualSheet: XlsxSheet = {
    name: "Qo‘lda faollashtirilgan",
    rows: [
      ["Sana", "Liga", "Tashkilotchi", "Tarif", "Summa, so‘m", "Obuna to‘xtatilgan"],
      ...manual.map((row) => [
        formatTashkentDateTime(row.occurred_at),
        row.organization_name,
        row.organizer_email ?? "",
        row.plan_name,
        row.amount_uzs,
        row.subscription_revoked_at ? formatTashkentDateTime(row.subscription_revoked_at) : ""
      ])
    ]
  };

  return [summary, payments, manualSheet];
}

export function paymentsReportFilename(month: string) {
  return `ligalar-tolovlar-${month}.xlsx`;
}
