// The order number the organizer writes in the card transfer comment.
export function formatOrderCode(orderNumber: number) {
  return `LG-${orderNumber}`;
}

// An order never marked as paid ("To‘ladim") expires this long after it was
// opened (private.expire_stale_payment_orders, hourly pg_cron job).
export const PAYMENT_ORDER_TTL_HOURS = 72;

export function getPaymentOrderDeadline(createdAt: string) {
  return new Date(Date.parse(createdAt) + PAYMENT_ORDER_TTL_HOURS * 60 * 60 * 1000).toISOString();
}

// Whole hours left until an unpaid order expires, rounded up; 0 once it is due.
export function getPaymentOrderHoursLeft(createdAt: string, now = Date.now()) {
  return Math.max(0, Math.ceil((Date.parse(getPaymentOrderDeadline(createdAt)) - now) / (60 * 60 * 1000)));
}

export type PaymentCard = { number: string; holder: string | null };

// The Ligalar.uz card from PAYMENT_CARD_NUMBER / PAYMENT_CARD_HOLDER; spaces
// and dashes are allowed. Anything that is not a 16–19 digit card is ignored.
export function parsePaymentCard(number: string | undefined, holder: string | undefined): PaymentCard | null {
  const digits = number?.replace(/[\s-]/g, "") ?? "";
  if (!/^\d{16,19}$/.test(digits)) return null;
  const name = holder?.trim().replace(/\s+/g, " ") ?? "";
  return { number: digits, holder: name && name.length <= 80 ? name : null };
}

// "8600123412341234" → "8600 1234 1234 1234".
export function formatCardNumber(digits: string) {
  return digits.replace(/(\d{4})(?=\d)/g, "$1 ");
}
