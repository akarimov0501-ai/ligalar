"use client";

import { Languages } from "lucide-react";
import { useI18n, useLocaleSelection } from "./locale-provider";
import { parseLocale } from "@/lib/i18n/locale";

export function LanguageSwitcher() {
  const { locale, setLocale } = useLocaleSelection();
  const { t } = useI18n();
  return (
    <label className="language-switcher">
      <Languages size={16} aria-hidden="true" />
      <span className="sr-only">{t("Tilni tanlang")}</span>
      <select aria-label={t("Tilni tanlang")} value={locale} onChange={(event) => setLocale(parseLocale(event.target.value))}>
        <option value="uz" lang="uz">O‘zbekcha</option>
        <option value="ru" lang="ru">Русский</option>
      </select>
    </label>
  );
}

// Top-right switcher for pages without a header (auth, error and setup states).
export function StandaloneLanguageSwitcher() {
  return <div className="locale-standalone"><LanguageSwitcher /></div>;
}
