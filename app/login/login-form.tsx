"use client";

import { useI18n } from "@/components/locale-provider";
import { useState } from "react";
import { AlertCircle } from "lucide-react";
import { InviteCodeForm } from "@/components/invite-code-form";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { getConfiguredSiteOrigin } from "@/lib/supabase/config";

type LoginFormProps = {
  configured: boolean;
  nextPath: string;
  initialError?: string | null;
};

// Error codes that /auth/callback and /mfa append to /login.
const callbackErrorMessages: Record<string, string> = {
  configuration: "Supabase sozlamalari to‘liq emas. Administrator bilan bog‘laning.",
  missing_code: "Kirish havolasi to‘liq emas. Qayta urinib ko‘ring.",
  invalid_callback: "Kirish havolasi eskirgan yoki allaqachon ishlatilgan. Qayta kiring.",
  oauth_cancelled: "Google orqali kirish bekor qilindi.",
  oauth_failed: "Google orqali kirib bo‘lmadi. Qayta urinib ko‘ring."
};

// Organizers sign in with Google; everyone else enters with an invite code.
export function LoginForm({ configured, nextPath, initialError = null }: LoginFormProps) {
  const { t, localize } = useI18n();
  const [error, setError] = useState<string | null>(() => (initialError ? callbackErrorMessages[initialError] ?? null : null));
  const [isRedirecting, setIsRedirecting] = useState(false);

  async function handleGoogleSignIn() {
    setError(null);
    if (!configured) {
      setError("Google orqali kirish uchun Supabase sozlamalari kerak.");
      return;
    }

    setIsRedirecting(true);
    try {
      const supabase = createSupabaseBrowserClient();
      const callbackUrl = new URL("/auth/callback", getConfiguredSiteOrigin(window.location.origin));
      callbackUrl.searchParams.set("next", nextPath);
      const { error: oauthError } = await supabase.auth.signInWithOAuth({
        provider: "google",
        options: { redirectTo: callbackUrl.toString() }
      });
      if (oauthError) {
        setError("Google orqali kirishni boshlash imkoni bo‘lmadi. Provider sozlamalarini tekshiring.");
        setIsRedirecting(false);
      }
    } catch {
      setError("Google orqali kirish vaqtincha ishlamayapti.");
      setIsRedirecting(false);
    }
  }

  return (
    <section className="login-panel" aria-labelledby="login-title">
      <div>
        <div className="login-panel__header">
          <div>
            <h2 className="login-panel__title" id="login-title">{t("Xush kelibsiz!")}</h2>
            <p className="login-panel__description">{t("Turnir tashkilotchilari Google orqali kiradi. Sardorlar va yordamchilar tashkilotchi bergan kod bilan kiradi.")}</p>
          </div>
        </div>

        {error && (
          <div className="inline-alert inline-alert--error" role="alert">
            <span className="state-icon"><AlertCircle size={18} aria-hidden="true" /></span>
            <div className="state-body"><p>{localize(error)}</p></div>
          </div>
        )}

        <div className="login-providers" aria-label={t("Tashkilotchilar uchun")}>
          <button className="login-provider login-provider--google" type="button" onClick={handleGoogleSignIn} disabled={isRedirecting || !configured}>
            <span className="google-mark" aria-hidden="true">G</span> {t(" Google orqali kirish ")}</button>
          <p className="form-hint">{t("Turnir yaratish uchun faol obuna kerak bo‘ladi.")}</p>
        </div>

        <div className="login-divider"><span>{t("Taklif kodingiz bormi?")}</span></div>
        <InviteCodeForm configured={configured} />
      </div>
    </section>
  );
}
