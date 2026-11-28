// The public origin (canonical URLs, sitemap, legal texts) comes from
// NEXT_PUBLIC_SITE_URL, so a fork serves its own domain without a code change.
function resolveSiteUrl(value: string | undefined) {
  try {
    return value ? new URL(value).origin : "http://localhost:3000";
  } catch {
    return "http://localhost:3000";
  }
}

export const SITE_URL = resolveSiteUrl(process.env.NEXT_PUBLIC_SITE_URL);
export const SITE_HOST = new URL(SITE_URL).host;
export const SITE_NAME = "Ligalar.uz";

// app/opengraph-image.tsx is served at this path; pages that set their own
// openGraph point at it explicitly (see siteOpenGraph in lib/i18n/server.ts).
export const OG_IMAGE_PATH = "/opengraph-image";
export const OG_IMAGE_SIZE = { width: 1200, height: 630 };
export const OG_IMAGE_ALT = "Ligalar.uz — havaskor futbol ligalarini boshqarish";

// schema.org data for the home page, so search engines know the site's name and logo.
export const homeStructuredData = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "Organization",
      "@id": `${SITE_URL}/#organization`,
      name: SITE_NAME,
      url: `${SITE_URL}/`,
      logo: `${SITE_URL}/icon-512.png`
    },
    {
      "@type": "WebSite",
      "@id": `${SITE_URL}/#website`,
      name: SITE_NAME,
      url: `${SITE_URL}/`,
      inLanguage: ["uz", "ru"],
      publisher: { "@id": `${SITE_URL}/#organization` }
    }
  ]
};
