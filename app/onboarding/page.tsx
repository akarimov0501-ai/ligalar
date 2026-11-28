import { StandaloneLanguageSwitcher } from "@/components/language-switcher";
import { getServerI18n, localizeMetadata } from "@/lib/i18n/server";
import { LoadErrorState, SupabaseConfigState } from "@/components/page-states";
import type { Metadata } from "next";
import { Building2, ShieldCheck } from "lucide-react";
import { redirect } from "next/navigation";
import { Brand } from "@/components/brand";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { createSupabaseServerClient, getServerUser } from "@/lib/supabase/server";
import { OnboardingForm } from "./onboarding-form";

const baseMetadata: Metadata = {
  title: "Tashkilotni sozlash",
  robots: { index: false, follow: false }
};

export const dynamic = "force-dynamic";

export default async function OnboardingPage() {
  const { t } = await getServerI18n();
  if (!isSupabaseConfigured) {
    return <SupabaseConfigState description="Tashkilot yaratish uchun environment o‘zgaruvchilarini qo‘shing va Supabase migration’ni ishga tushiring." needsSiteUrl />;
  }

  const supabase = await createSupabaseServerClient();
  const user = await getServerUser(supabase);

  if (!user) {
    redirect("/login?next=/onboarding");
  }

  // Organizations belong to Google accounts; code-only sessions join existing ones.
  if (user.is_anonymous) {
    redirect("/join");
  }

  const { data: membership, error: membershipError } = await supabase
    .from("organization_members")
    .select("organization_id, role")
    .eq("user_id", user.id)
    .eq("status", "active")
    .limit(1)
    .maybeSingle();

  if (membershipError) {
    return <LoadErrorState title="Tashkilotni tekshirib bo‘lmadi" description="Hozircha server bilan bog‘lanishda xato bor. Sahifani yangilab ko‘ring." retryHref="/onboarding" />;
  }

  if (membership) {
    redirect("/dashboard");
  }

  const metadataName = typeof user.user_metadata?.full_name === "string" ? user.user_metadata.full_name.trim() : "";

  return (
    <main className="auth-page"><StandaloneLanguageSwitcher />
      <section className="auth-card" aria-labelledby="onboarding-title">
        <a className="login-header__brand" href="/login" aria-label={t("Ligalar.uz login sahifasi")}>
          <Brand />
        </a>
        <div className="auth-page__heading">
          <span className="state-icon"><Building2 size={24} aria-hidden="true" /></span>
          <h1 id="onboarding-title">{t("Turnir tashkilotingizni yarating")}</h1>
          <p>{t("Boshqaruv panelini to‘ldirish uchun birinchi tashkilotni yarating.")}</p>
        </div>
        <OnboardingForm configured={isSupabaseConfigured} email={user.email ?? ""} fullName={metadataName} />
        <div className="login-assurance">
          <span className="login-assurance__item"><ShieldCheck size={15} aria-hidden="true" /> {t(" Ma’lumotlar xavfsiz saqlanadi")}</span>
        </div>
      </section>
    </main>
  );
}

export const generateMetadata = () => localizeMetadata(baseMetadata);
