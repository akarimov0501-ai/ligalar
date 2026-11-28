"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { DEFAULT_LOCALE, LOCALE_COOKIE, LOCALE_MAX_AGE, type Locale } from "@/lib/i18n/locale";
import { getI18n, type I18n } from "@/lib/i18n/translate";

const LocaleContext = createContext<{ i18n: I18n; setLocale: (locale: Locale) => void } | null>(null);

export function LocaleProvider({ initialLocale, children }: { initialLocale: Locale; children: ReactNode }) {
  const [locale, setCurrentLocale] = useState(initialLocale);
  const router = useRouter();
  const setLocale = useCallback((nextLocale: Locale) => {
    document.cookie = `${LOCALE_COOKIE}=${nextLocale}; Path=/; Max-Age=${LOCALE_MAX_AGE}; SameSite=Lax${location.protocol === "https:" ? "; Secure" : ""}`;
    setCurrentLocale(nextLocale);
    router.refresh();
  }, [router]);
  useEffect(() => { document.documentElement.lang = locale; }, [locale]);
  const value = useMemo(() => ({ i18n: getI18n(locale), setLocale }), [locale, setLocale]);
  return <LocaleContext.Provider value={value}>{children}</LocaleContext.Provider>;
}

// Only app/global-error.tsx renders outside the provider; it resolves its locale itself.
export function useI18n(): I18n {
  return useContext(LocaleContext)?.i18n ?? getI18n(DEFAULT_LOCALE);
}

export function useLocaleSelection() {
  const context = useContext(LocaleContext);
  if (!context) throw new Error("Language switcher requires LocaleProvider");
  return { locale: context.i18n.locale, setLocale: context.setLocale };
}
