import "server-only";
import type { Metadata } from "next";
import { cache } from "react";
import { cookies } from "next/headers";
import { OG_IMAGE_ALT, OG_IMAGE_PATH, OG_IMAGE_SIZE, SITE_NAME } from "@/lib/seo";
import { LOCALE_COOKIE, locales, ogLocale, parseLocale } from "./locale";
import { getI18n } from "./translate";

export const getServerI18n = cache(async () => {
  const cookieStore = await cookies();
  return getI18n(parseLocale(cookieStore.get(LOCALE_COOKIE)?.value));
});

// Open Graph fields every page shares. A page's own openGraph replaces the inherited one
// whole — the app/opengraph-image preview included — so pages that set one start from these.
export async function siteOpenGraph(): Promise<NonNullable<Metadata["openGraph"]>> {
  const { locale, t } = await getServerI18n();
  return {
    type: "website",
    siteName: SITE_NAME,
    locale: ogLocale(locale),
    alternateLocale: locales.filter((item) => item !== locale).map(ogLocale),
    images: [{ url: OG_IMAGE_PATH, ...OG_IMAGE_SIZE, alt: t(OG_IMAGE_ALT) }]
  };
}

// Translates the plain-string titles and descriptions of a page's Uzbek metadata.
export async function localizeMetadata(base: Metadata): Promise<Metadata> {
  const [{ t }, openGraph] = await Promise.all([getServerI18n(), siteOpenGraph()]);
  const text = <T,>(value: T): T => (typeof value === "string" ? t(value) as T : value);
  return {
    ...base,
    title: text(base.title),
    description: text(base.description),
    ...(base.openGraph && { openGraph: { ...openGraph, ...base.openGraph, title: text(base.openGraph.title), description: text(base.openGraph.description) } }),
    ...(base.twitter && { twitter: { ...base.twitter, title: text(base.twitter.title), description: text(base.twitter.description) } })
  };
}
