export const locales = ["uz", "ru"] as const;
export type Locale = (typeof locales)[number];
export const DEFAULT_LOCALE: Locale = "uz";
export const LOCALE_COOKIE = "ligalar-locale";
export const LOCALE_MAX_AGE = 60 * 60 * 24 * 365;

export function parseLocale(value: unknown): Locale {
  return value === "ru" ? "ru" : DEFAULT_LOCALE;
}

export function intlLocale(locale: Locale): string {
  return locale === "ru" ? "ru-RU" : "uz-UZ";
}

// Open Graph locale tag, e.g. "ru_RU".
export function ogLocale(locale: Locale): string {
  return intlLocale(locale).replace("-", "_");
}
