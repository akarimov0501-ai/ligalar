import Link from "next/link";
import { legalLinkLabels, legalPaths, legalSlugs } from "@/lib/legal";
import type { I18n } from "@/lib/i18n/translate";

// Links to the offer, refund and privacy pages for page footers.
export function LegalLinks({ t, className = "legal-links" }: { t: I18n["t"]; className?: string }) {
  return (
    <nav className={className} aria-label={t("Huquqiy hujjatlar")}>
      {legalSlugs.map((slug) => (
        <Link key={slug} href={legalPaths[slug]}>{t(legalLinkLabels[slug])}</Link>
      ))}
    </nav>
  );
}
