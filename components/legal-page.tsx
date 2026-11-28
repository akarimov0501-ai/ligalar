import type { Metadata } from "next";
import Link from "next/link";
import { Brand } from "@/components/brand";
import { LanguageSwitcher } from "@/components/language-switcher";
import { LegalLinks } from "@/components/legal-links";
import { formatDateOnly } from "@/lib/date";
import { getServerI18n, siteOpenGraph } from "@/lib/i18n/server";
import { getLegalDocument, legalUpdatedAt, readLegalRequisites, type LegalSlug } from "@/lib/legal";

// The document's own title and description, also in the link preview.
export async function getLegalMetadata(slug: LegalSlug): Promise<Metadata> {
  const [{ locale }, openGraph] = await Promise.all([getServerI18n(), siteOpenGraph()]);
  const { title, description } = getLegalDocument(slug, locale);
  const fullTitle = `${title} | Ligalar.uz`;
  return {
    title,
    description,
    alternates: { canonical: `/${slug}` },
    openGraph: { ...openGraph, url: `/${slug}`, title: fullTitle, description },
    twitter: { card: "summary_large_image", title: fullTitle, description },
    robots: { index: true, follow: true }
  };
}

// One legal document (offer, refund or privacy) with the seller's details.
export async function LegalPage({ slug }: { slug: LegalSlug }) {
  const { t, locale } = await getServerI18n();
  const document = getLegalDocument(slug, locale);
  const requisites = readLegalRequisites(process.env);
  const rows: Array<[string, string | null]> = [
    ["Ijrochi", requisites.name],
    ["STIR / JShShIR", requisites.taxId],
    ["Telefon", requisites.phone],
    ["Elektron pochta", requisites.email]
  ];
  const filled = rows.filter((row): row is [string, string] => row[1] !== null);

  return (
    <div className="login-page legal-page">
      <header className="page-shell login-header">
        <div className="login-topbar">
          <Link className="login-header__brand" href="/" aria-label={t("Ligalar.uz bosh sahifasi")}>
            <Brand />
          </Link>
          <div className="login-header__actions">
            <LanguageSwitcher />
            <Link className="button button--secondary button--small" href="/pricing">{t("Tariflar")}</Link>
          </div>
        </div>
      </header>

      <main className="legal-page__main">
        <article className="legal-document">
          <header className="legal-document__header">
            <h1>{document.title}</h1>
            <p>{document.description}</p>
            <small>{t("Tahrir sanasi: {0}", formatDateOnly(legalUpdatedAt))}</small>
          </header>

          {document.sections.map((section) => (
            <section key={section.title} className="legal-document__section">
              <h2>{section.title}</h2>
              {section.body.map((block, index) => typeof block === "string"
                ? <p key={index}>{block}</p>
                : <ul key={index}>{block.list.map((item) => <li key={item}>{item}</li>)}</ul>)}
            </section>
          ))}

          <section className="legal-document__section legal-requisites" aria-labelledby="legal-requisites-title">
            <h2 id="legal-requisites-title">{t("Ijrochi rekvizitlari va aloqa")}</h2>
            {filled.length > 0 ? (
              <dl>
                {filled.map(([label, value]) => (
                  <div key={label}><dt>{t(label)}</dt><dd>{value}</dd></div>
                ))}
              </dl>
            ) : (
              <p>{t("Rekvizitlar tez orada qo‘shiladi.")}</p>
            )}
          </section>
        </article>
      </main>

      <footer className="login-page__footer">
        <div className="login-page__footer-inner legal-page__footer">
          <LegalLinks t={t} />
          <p>© {new Date().getFullYear()} Ligalar.uz</p>
        </div>
      </footer>
    </div>
  );
}
