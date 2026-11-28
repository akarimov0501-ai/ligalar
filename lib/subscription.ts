import type { OrganizationAccess, SubscriptionStatus } from "./supabase/types.ts";

export const emptySubscriptionStatus: SubscriptionStatus = {
  access: "none",
  plan_code: null,
  plan_name: null,
  plan_category: null,
  starts_at: null,
  expires_at: null,
  read_only_until: null,
  team_limit: null,
  staff_invite_limit: null,
  tournament_limit: null,
  tournaments_used: null,
  extension_available: false
};

// Mirrors private.organization_access(): writes need a running subscription;
// for 2 days after it ends the organization is read-only, then closed.
export function canWrite(access: OrganizationAccess) {
  return access === "full";
}

// Mirrors private.charge_tournament_to_subscription(): every created tournament
// uses a slot of the running subscription's plan. On an amateur plan the slot
// comes back when the tournament is completed or deleted.
export function tournamentLimitReached(status: SubscriptionStatus) {
  return status.tournament_limit !== null && (status.tournaments_used ?? 0) >= status.tournament_limit;
}

// Amateur plans are sold by days: tournaments run one after another.
export function isSequentialPlan(status: SubscriptionStatus) {
  return status.plan_category === "amateur";
}

export function hasTournamentSlot(status: SubscriptionStatus) {
  return canWrite(status.access) && !tournamentLimitReached(status);
}

// Whole days left (rounded up), never negative.
// Mirrors private.next_subscription_start(): while a running amateur plan (or a package
// with a free tournament slot) lasts, a newly paid plan waits until the latest paid period
// ends, so its limits do not apply to the current tournament yet. Returns that start, or
// null when a new plan would start at once.
export function getQueuedPlanStart(status: SubscriptionStatus, latestExpiry: string | null, now = Date.now()) {
  if (status.access !== "full" || !latestExpiry || Date.parse(latestExpiry) <= now) return null;
  const queues = status.plan_category === "amateur" || !tournamentLimitReached(status);
  return queues ? latestExpiry : null;
}

export function daysUntil(value: string | null, now = Date.now()) {
  if (!value) return 0;
  return Math.max(0, Math.ceil((Date.parse(value) - now) / 86_400_000));
}

// Uzbek database error codes that the UI shows for subscription and invite limits.
export const accessErrorMessages: Array<[string, string]> = [
  ["subscription_required", "Obuna faol emas: o‘zgartirish kiritib bo‘lmaydi. Obunani yangilang."],
  ["tournament_creation_requires_organizer", "Turnirni faqat Google orqali kirgan tashkilotchi yarata oladi."],
  ["unfinished_tournament_limit", "Tarifda bir vaqtda ochiq turnirlar soni cheklangan. Yangisini ochish uchun joriy turnirni yakunlang yoki o‘chiring."],
  ["tournament_limit_reached", "Tarifdagi turnirlar limiti tugadi."],
  ["team_limit_reached", "Tarifdagi jamoalar limiti tugadi."],
  ["staff_invite_limit_reached", "Tarifdagi qo‘shimcha takliflar limiti tugadi."],
  ["team_entry_mode_locked", "Jamoa yoki sardor taklifi bor turnirda jamoa kiritish usulini o‘zgartirib bo‘lmaydi."],
  ["team_invite_cannot_be_deleted", "Jamoa sardori kodini o‘chirib bo‘lmaydi — yangi kod yarating."],
  ["cannot_manage_own_membership", "O‘z o‘rningizni o‘zgartira olmaysiz."],
  ["team_entry_by_organizer", "Bu turnirda jamoalarni tashkilotchi kiritadi."],
  ["organization_admin_required", "Bu amalni faqat liga admini bajarishi mumkin."],
  ["payment_requires_organizer", "To‘lovni faqat Google orqali kirgan tashkilotchi yubora oladi."],
  ["payment_order_already_open", "Sizda ochiq to‘lov buyurtmasi bor. Avval uni bekor qiling yoki tasdiqlanishini kuting."],
  ["payment_order_not_open", "Bu to‘lov allaqachon ko‘rib chiqilgan."],
  ["payment_provider_invalid", "To‘lov usuli noto‘g‘ri."],
  ["payer_note_too_long", "Izoh 200 ta belgidan oshmasligi kerak."],
  ["promo_code_invalid", "Promokod yaroqsiz yoki uning limiti tugagan."],
  ["promo_check_rate_limited", "Juda ko‘p noto‘g‘ri promokod. 15 daqiqadan keyin qayta urinib ko‘ring."],
  ["promo_check_requires_account", "Promokodni tekshirish uchun Google orqali tizimga kiring."],
  ["plan_requires_manual_activation", "Bu tarifni faollashtirish uchun Ligalar.uz administratoriga murojaat qiling."],
  ["platform_admin_required", "Bu amal faqat Ligalar.uz administratori uchun."],
  ["payment_reference_used", "Bu tranzaksiya ID boshqa to‘lovda allaqachon ishlatilgan."],
  ["payment_reference_too_long", "Tranzaksiya ID 120 ta belgidan oshmasligi kerak."],
  ["review_note_too_long", "Sabab 300 ta belgidan oshmasligi kerak."],
  ["subscription_period_required", "Bu tarif uchun muddatni (kun) kiriting."],
  ["subscription_period_invalid", "Muddat 1 dan 730 kungacha bo‘lishi kerak."],
  ["no_active_subscription", "Bu ligada faolsizlantiriladigan obuna yo‘q."],
  ["extension_requires_organizer", "Obunani faqat Google orqali kirgan tashkilotchi uzaytira oladi."],
  ["subscription_extension_not_available", "Uzaytirish mavjud emas: u Havaskor tarifida bir marta, obunaning oxirgi kunidan ko‘rish rejimi tugaguncha va faol turnir bo‘lsa beriladi."]
];

export function describeAccessError(message: string | undefined) {
  return accessErrorMessages.find(([code]) => message?.includes(code))?.[1] ?? null;
}
