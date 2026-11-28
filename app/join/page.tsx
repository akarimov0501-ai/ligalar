import { StandaloneLanguageSwitcher } from "@/components/language-switcher";
import { getServerI18n, localizeMetadata } from "@/lib/i18n/server";
import type { Metadata } from "next";
import Link from "next/link";
import { KeyRound } from "lucide-react";
import { Brand } from "@/components/brand";
import { InviteCodeForm } from "@/components/invite-code-form";
import { isSupabaseConfigured } from "@/lib/supabase/config";

const baseMetadata: Metadata = {
  title: "Taklif kodi bilan kirish",
  robots: { index: false, follow: false }
};
export const dynamic = "force-dynamic";

type JoinPageProps = { searchParams: Promise<{ code?: string }> };

export default async function JoinPage({ searchParams }: JoinPageProps) {
  const { t } = await getServerI18n();
  const { code } = await searchParams;

  return (
    <main className="auth-page"><StandaloneLanguageSwitcher />
      <section className="auth-card" aria-labelledby="join-title">
        <Link className="login-header__brand" href="/" aria-label={t("Ligalar.uz bosh sahifasi")}><Brand /></Link>
        <div className="auth-page__heading">
          <span className="state-icon"><KeyRound size={24} aria-hidden="true" /></span>
          <h1 id="join-title">{t("Taklif kodi bilan kirish")}</h1>
          <p>{t("Tashkilotchi bergan kodni va ismingizni kiriting.")}</p>
        </div>
        <InviteCodeForm configured={isSupabaseConfigured} initialCode={typeof code === "string" ? code.slice(0, 20) : ""} />
        <Link className="state-link auth-back-link" href="/login">{t("Tashkilotchimisiz? Google orqali kiring")}</Link>
      </section>
    </main>
  );
}

export const generateMetadata = () => localizeMetadata(baseMetadata);
