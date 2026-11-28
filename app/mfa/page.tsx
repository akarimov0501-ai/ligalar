import { StandaloneLanguageSwitcher } from "@/components/language-switcher";
import { getServerI18n, localizeMetadata } from "@/lib/i18n/server";
import type { Metadata } from "next";
import { ShieldCheck } from "lucide-react";
import { redirect } from "next/navigation";
import Link from "next/link";
import { Brand } from "@/components/brand";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { getSafeNextPath } from "@/lib/redirects";
import { createSupabaseServerClient, getServerUser } from "@/lib/supabase/server";
import { MfaChallengeForm } from "./mfa-challenge-form";

const baseMetadata: Metadata = {
  title: "Ikki bosqichli tasdiqlash",
  robots: { index: false, follow: false }
};
export const dynamic = "force-dynamic";

type MfaPageProps = { searchParams: Promise<{ next?: string | string[] }> };

export default async function MfaPage({ searchParams }: MfaPageProps) {
  const { t } = await getServerI18n();
  if (!isSupabaseConfigured) redirect("/login?error=configuration");

  const params = await searchParams;
  const rawNext = Array.isArray(params.next) ? params.next[0] : params.next;
  const nextPath = getSafeNextPath(rawNext);
  const supabase = await createSupabaseServerClient();
  const user = await getServerUser(supabase);
  if (!user) redirect(`/login?next=${encodeURIComponent(nextPath)}`);

  const { data: assurance, error: assuranceError } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
  if (assuranceError || !assurance) throw new Error("MFA holatini tekshirib bo‘lmadi.");
  if (assurance.nextLevel !== "aal2" || assurance.currentLevel === "aal2") {
    redirect(nextPath);
  }

  return (
    <main className="auth-page"><StandaloneLanguageSwitcher />
      <section className="auth-card">
        <Link className="login-header__brand" href="/" aria-label={t("Ligalar.uz bosh sahifasi")}><Brand /></Link>
        <div className="auth-page__heading">
          <span className="state-icon"><ShieldCheck size={24} aria-hidden="true" /></span>
          <h1>{t("Ikkinchi bosqich")}</h1>
          <p>{t("Hisobingizni himoyalash uchun TOTP kodini tasdiqlang.")}</p>
        </div>
        <MfaChallengeForm nextPath={nextPath} />
      </section>
    </main>
  );
}

export const generateMetadata = () => localizeMetadata(baseMetadata);
