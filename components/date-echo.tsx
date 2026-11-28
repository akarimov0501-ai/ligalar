"use client";

import { useI18n } from "@/components/locale-provider";
import { formatDateOnly, formatDateTimeInput } from "@/lib/date";

// Native date fields follow the browser's locale (10/15/2026 07:00 PM), which an Uzbek reader can
// misread day-for-month; this line repeats the chosen value as DD.MM.YYYY.
export function DateEcho({ value, withTime = false }: { value: string; withTime?: boolean }) {
  const { t } = useI18n();
  const text = withTime ? formatDateTimeInput(value) : formatDateOnly(value);
  return text ? <span className="form-hint date-echo" aria-live="polite">{t("Tanlandi: {0}", text)}</span> : null;
}
