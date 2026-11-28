import { LanguageSwitcher } from "@/components/language-switcher";
import { getServerI18n, localizeMetadata } from "@/lib/i18n/server";
import type { Metadata } from "next";
import Link from "next/link";
import { Brand } from "@/components/brand";
import { LegalLinks } from "@/components/legal-links";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { getSafeNextPath } from "@/lib/redirects";
import { LoginForm } from "./login-form";

const baseMetadata: Metadata = {
  title: "Tizimga kirish",
  robots: { index: false, follow: false }
};

export const dynamic = "force-dynamic";

type LoginPageProps = {
  searchParams: Promise<{ next?: string; error?: string }>;
};

export default async function LoginPage({ searchParams }: LoginPageProps) {
  const { t } = await getServerI18n();
  const params = await searchParams;
  const nextPath = getSafeNextPath(params.next);
  const initialError = typeof params.error === "string" ? params.error : null;

  return (
    <div className="login-page">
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

      <main className="login-page__main">
        <div className="login-topbar">
          <div className="login-breadcrumb" aria-label={t("Breadcrumb")}>
            <Link href="/">{t("Bosh sahifa")}</Link>
            <span className="login-breadcrumb__separator" aria-hidden="true">›</span>
            <span>{t("Tizimga kirish")}</span>
          </div>
        </div>

        <div className="login-grid login-grid--single">
          <LoginForm configured={isSupabaseConfigured} nextPath={nextPath} initialError={initialError} />
        </div>
        <p className="legal-consent">
          {t("Tizimga kirib, siz quyidagi shartga rozilik bildirasiz:")} <Link href="/privacy">{t("Maxfiylik siyosati")}</Link>
        </p>
      </main>

      <footer className="login-page__footer"><div className="login-page__footer-inner"><LegalLinks t={t} /><p>© {new Date().getFullYear()} {t(" Ligalar.uz • Havaskor futbol ligalari boshqaruv tizimi")}</p></div></footer>
    </div>
  );
}

export const generateMetadata = () => localizeMetadata(baseMetadata);
