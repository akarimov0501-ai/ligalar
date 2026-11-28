import type { I18n } from "./i18n/translate";

// Intl grouping differs between Node and browsers ("20 000" vs "20,000"),
// which broke hydration; group digits by hand instead.
export function formatUzs(value: number, t: I18n["t"]): string {
  const digits = Math.round(value).toString().replace(/\B(?=(\d{3})+(?!\d))/g, " ");
  return t("{0} so‘m", digits);
}
