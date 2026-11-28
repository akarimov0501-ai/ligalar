"use client";

import { useI18n } from "@/components/locale-provider";
import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { AlertCircle, ArrowRight, KeyRound, UserRound } from "lucide-react";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { describeRedeemStatus, formatInviteCode, isValidInviteCode, normalizeInviteCode } from "@/lib/invite-code";

type InviteCodeFormProps = {
  configured: boolean;
  initialCode?: string;
};

// Captains and viewers enter with a code on an anonymous
// session; the code is their credential on every device.
export function InviteCodeForm({ configured, initialCode = "" }: InviteCodeFormProps) {
  const { t, localize } = useI18n();
  const router = useRouter();
  const [code, setCode] = useState(() => formatInviteCode(initialCode));
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    if (!isValidInviteCode(code)) {
      setError("Taklif kodi 10 ta belgidan iborat: masalan, ABCDE-FGH23.");
      return;
    }
    const displayName = name.trim().replace(/\s+/g, " ");
    if (displayName.length < 2 || displayName.length > 120) {
      setError("Ismingizni kiriting (2–120 belgi).");
      return;
    }
    if (!configured) {
      setError("Supabase sozlamalari to‘liq emas. Administrator bilan bog‘laning.");
      return;
    }

    setIsSubmitting(true);
    try {
      const supabase = createSupabaseBrowserClient();
      const { data: sessionData } = await supabase.auth.getSession();
      if (!sessionData.session) {
        const { error: signInError } = await supabase.auth.signInAnonymously();
        if (signInError) {
          setError("Kod bilan kirish hozircha ishlamayapti. Keyinroq qayta urinib ko‘ring.");
          return;
        }
      }

      const { data, error: redeemError } = await supabase.rpc("redeem_invite", {
        invite_code: normalizeInviteCode(code),
        display_name: displayName
      });
      if (redeemError || !data) {
        setError("Kod bilan kirib bo‘lmadi. Keyinroq qayta urinib ko‘ring.");
        return;
      }
      if (data.status !== "ok") {
        setError(describeRedeemStatus(data.status));
        return;
      }

      router.replace(data.kind === "captain" ? "/captain" : "/dashboard");
      router.refresh();
    } catch {
      setError("Tizimga ulanib bo‘lmadi. Keyinroq qayta urinib ko‘ring.");
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <form className="login-form" onSubmit={handleSubmit}>
      <div className="form-field">
        <label className="form-label" htmlFor="invite-code">{t("Taklif kodi")}</label>
        <div className="input-shell">
          <span className="input-shell__icon"><KeyRound size={19} aria-hidden="true" /></span>
          <input
            className="form-control"
            id="invite-code"
            name="invite_code"
            value={code}
            onChange={(event) => setCode(formatInviteCode(event.target.value).slice(0, 11))}
            placeholder="ABCDE-FGH23"
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            required
            disabled={isSubmitting}
          />
        </div>
      </div>
      <div className="form-field">
        <label className="form-label" htmlFor="invite-name">{t("Ismingiz")}</label>
        <div className="input-shell">
          <span className="input-shell__icon"><UserRound size={19} aria-hidden="true" /></span>
          <input
            className="form-control"
            id="invite-name"
            name="display_name"
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder={t("Masalan: Sardor Aliyev")}
            autoComplete="name"
            maxLength={120}
            required
            disabled={isSubmitting}
          />
        </div>
        <span className="form-hint">{t("Kodni sizga turnir tashkilotchisi beradi. Sardorlar boshqa qurilmadan kabinetdagi shaxsiy kod bilan kiradi.")}</span>
      </div>
      {error && (
        <div className="inline-alert inline-alert--error" role="alert">
          <span className="state-icon"><AlertCircle size={18} aria-hidden="true" /></span>
          <div className="state-body"><p>{localize(error)}</p></div>
        </div>
      )}
      <button className="button button--primary button--large button--full login-submit" type="submit" disabled={isSubmitting}>
        {isSubmitting ? <><span className="spinner" aria-hidden="true" /> {t("Tekshirilmoqda...")}</> : <>{t("Kod bilan kirish ")}<ArrowRight size={18} aria-hidden="true" /></>}
      </button>
    </form>
  );
}
