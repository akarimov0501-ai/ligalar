"use client";

import { useEffect, useSyncExternalStore } from "react";
import { DEFAULT_LOCALE, LOCALE_COOKIE, parseLocale } from "@/lib/i18n/locale";
import { getI18n } from "@/lib/i18n/translate";

// Rendered in place of the root layout, so there is no LocaleProvider: read the cookie directly.
const subscribe = () => () => {};
const readLocale = () => parseLocale(document.cookie.split("; ").find((value) => value.startsWith(`${LOCALE_COOKIE}=`))?.split("=")[1]);

export default function GlobalErrorBoundary({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const { t, locale } = getI18n(useSyncExternalStore(subscribe, readLocale, () => DEFAULT_LOCALE));
  useEffect(() => {
    console.error(error);
  }, [error]);

  return <html lang={locale}><body><main style={{ fontFamily: "system-ui, sans-serif", padding: "2rem" }}><h1>{t("Saytda xato yuz berdi")}</h1><p>{t("Qayta urinib ko‘ring.")}</p><button type="button" onClick={reset}>{t("Qayta yuklash")}</button></main></body></html>;
}
