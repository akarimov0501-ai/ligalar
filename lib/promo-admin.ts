import { addDaysToDate, tashkentDateTimeInputToIso } from "./date.ts";
import type { AdminPromoCode } from "./supabase/types.ts";

export type { AdminPromoCode };


export type PromoDraft = {
  code: string;
  discountType: "percent" | "fixed";
  discountValue: string;
  planCode: string;
  maxRedemptions: string;
  // Tashkent calendar days ("YYYY-MM-DD"); the code works from the start of the first
  // day through the end of the last one.
  startDate: string;
  endDate: string;
};

export type PromoCreateArgs = {
  promo_code: string;
  promo_discount_type: "percent" | "fixed";
  promo_discount_value: number;
  promo_plan_code: string | null;
  promo_max_redemptions: number | null;
  promo_starts_at: string | null;
  promo_expires_at: string | null;
};

// Mirrors private.admin_create_promo_code, so most mistakes are caught before the request.
export const promoCodePattern = /^[A-Z0-9_-]{3,32}$/;

export function normalizePromoCode(value: string) {
  return value.trim().toUpperCase();
}

function wholeNumber(value: string) {
  const trimmed = value.trim().replace(/\s+/g, "");
  return /^\d+$/.test(trimmed) ? Number(trimmed) : null;
}

// The RPC arguments for a new code, or the Uzbek message for the first problem.
export function buildPromoCreateArgs(draft: PromoDraft): { args: PromoCreateArgs } | { error: string } {
  const code = normalizePromoCode(draft.code);
  if (!promoCodePattern.test(code)) {
    return { error: "Promokod 3–32 belgi bo‘lsin: lotin harflari, raqamlar, “-” yoki “_”." };
  }

  const value = wholeNumber(draft.discountValue);
  if (value === null || value <= 0) return { error: "Chegirma musbat butun son bo‘lishi kerak." };
  if (draft.discountType === "percent" && value > 100) return { error: "Foizli chegirma 100% dan oshmasligi kerak." };

  let maxRedemptions: number | null = null;
  if (draft.maxRedemptions.trim()) {
    maxRedemptions = wholeNumber(draft.maxRedemptions);
    if (maxRedemptions === null || maxRedemptions < 1) return { error: "Foydalanish limiti kamida 1 bo‘lishi kerak." };
  }

  const startsAt = draft.startDate ? tashkentDateTimeInputToIso(`${draft.startDate}T00:00`) : "";
  const expiresAt = draft.endDate ? tashkentDateTimeInputToIso(`${addDaysToDate(draft.endDate, 1)}T00:00`) : "";
  if ((draft.startDate && !startsAt) || (draft.endDate && !expiresAt)) return { error: "Sanani to‘g‘ri tanlang." };
  if (startsAt && expiresAt && expiresAt <= startsAt) return { error: "Tugash sanasi boshlanish sanasidan oldin bo‘lmasligi kerak." };

  return {
    args: {
      promo_code: code,
      promo_discount_type: draft.discountType,
      promo_discount_value: value,
      promo_plan_code: draft.planCode || null,
      promo_max_redemptions: maxRedemptions,
      promo_starts_at: startsAt || null,
      promo_expires_at: expiresAt || null
    }
  };
}

export type PromoState = "active" | "off" | "scheduled" | "expired" | "used_up";

// Why a code does or does not apply right now, in the order get_pricing_quote checks it.
export function getPromoState(promo: AdminPromoCode, now: Date = new Date()): PromoState {
  if (!promo.is_active) return "off";
  if (promo.starts_at && now.getTime() < Date.parse(promo.starts_at)) return "scheduled";
  if (promo.expires_at && now.getTime() >= Date.parse(promo.expires_at)) return "expired";
  if (promo.max_redemptions !== null && promo.redeemed + promo.reserved >= promo.max_redemptions) return "used_up";
  return "active";
}

export const promoStateLabels: Record<PromoState, string> = {
  active: "Faol",
  off: "O‘chirilgan",
  scheduled: "Hali boshlanmagan",
  expired: "Muddati tugagan",
  used_up: "Limiti tugagan"
};

export const promoErrorMessages: Array<[string, string]> = [
  ["promo_code_taken", "Bunday promokod allaqachon bor."],
  ["promo_code_invalid", "Promokod 3–32 belgi bo‘lsin: lotin harflari, raqamlar, “-” yoki “_”."],
  ["promo_discount_type_invalid", "Chegirma turini tanlang."],
  ["promo_discount_value_invalid", "Chegirma qiymati noto‘g‘ri."],
  ["promo_max_redemptions_invalid", "Foydalanish limiti kamida 1 bo‘lishi kerak."],
  ["promo_period_invalid", "Tugash sanasi boshlanish sanasidan oldin bo‘lmasligi kerak."],
  ["pricing_plan_not_found", "Tanlangan tarif topilmadi."],
  ["promo_code_not_found", "Promokod topilmadi."],
  ["platform_admin_required", "Bu amal faqat platforma administratoriga ruxsat etilgan."]
];

export function describePromoError(message: string | undefined) {
  return promoErrorMessages.find(([code]) => message?.includes(code))?.[1] ?? null;
}
