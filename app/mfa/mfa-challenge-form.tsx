"use client";

import { useI18n } from "@/components/locale-provider";
import { useEffect, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { AlertCircle, KeyRound, ShieldCheck } from "lucide-react";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";

type FactorOption = { id: string; label: string };
type MfaChallengeFormProps = { nextPath: string };

export function MfaChallengeForm({ nextPath }: MfaChallengeFormProps) {
  const { t, localize } = useI18n();
  const router = useRouter();
  const [factors, setFactors] = useState<FactorOption[]>([]);
  const [factorId, setFactorId] = useState("");
  const [code, setCode] = useState("");
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const supabase = createSupabaseBrowserClient();
        const { data, error: listError } = await supabase.auth.mfa.listFactors();
        if (listError) throw listError;
        const verified = data.totp
          .filter((factor) => factor.status === "verified")
          .map((factor, index) => ({
            id: factor.id,
            label: factor.friendly_name?.trim() || `Authenticator ${index + 1}`
          }));
        if (!active) return;
        setFactors(verified);
        setFactorId(verified[0]?.id ?? "");
        if (verified.length === 0) setError("Tasdiqlangan TOTP qurilmasi topilmadi.");
      } catch {
        if (active) setError("MFA qurilmalarini yuklab bo‘lmadi.");
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => { active = false; };
  }, []);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    const normalizedCode = code.replace(/\s+/g, "");
    if (!factorId) { setError("TOTP qurilmasini tanlang."); return; }
    if (!/^\d{6}$/.test(normalizedCode)) {
      setError("Authenticator ilovasidagi 6 xonali kodni kiriting.");
      return;
    }

    setSubmitting(true);
    try {
      const supabase = createSupabaseBrowserClient();
      const challenge = await supabase.auth.mfa.challenge({ factorId });
      if (challenge.error) throw challenge.error;
      const verification = await supabase.auth.mfa.verify({
        factorId,
        challengeId: challenge.data.id,
        code: normalizedCode
      });
      if (verification.error) {
        setError("Kod noto‘g‘ri yoki muddati tugagan. Yangi kod bilan qayta urinib ko‘ring.");
        return;
      }
      router.replace(nextPath);
      router.refresh();
    } catch {
      setError("MFA tasdiqlashni yakunlab bo‘lmadi. Qayta urinib ko‘ring.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSignOut() {
    const supabase = createSupabaseBrowserClient();
    await supabase.auth.signOut();
    router.replace("/login");
    router.refresh();
  }

  return (
    <form className="auth-form" onSubmit={handleSubmit}>
      <div className="inline-alert" role="status">
        <span className="state-icon"><ShieldCheck size={18} aria-hidden="true" /></span>
        <div className="state-body"><p>{t("Authenticator ilovasidagi kod bilan kirishni yakunlang.")}</p></div>
      </div>
      {factors.length > 1 && (
        <div className="form-field">
          <label className="form-label" htmlFor="mfa-factor">{t("Authenticator qurilmasi")}</label>
          <select className="form-control" id="mfa-factor" value={factorId} onChange={(event) => setFactorId(event.target.value)} disabled={loading || submitting}>
            {factors.map((factor) => <option key={factor.id} value={factor.id}>{localize(factor.label)}</option>)}
          </select>
        </div>
      )}
      <div className="form-field">
        <label className="form-label" htmlFor="mfa-code">{t("6 xonali kod")}</label>
        <div className="input-shell">
          <span className="input-shell__icon"><KeyRound size={19} aria-hidden="true" /></span>
          <input
            className="form-control"
            id="mfa-code"
            value={code}
            onChange={(event) => setCode(event.target.value.replace(/\D/g, "").slice(0, 6))}
            inputMode="numeric"
            autoComplete="one-time-code"
            pattern="[0-9]{6}"
            maxLength={6}
            required
            disabled={loading || submitting || factors.length === 0}
          />
        </div>
      </div>
      {error && (
        <div className="inline-alert inline-alert--error" role="alert">
          <span className="state-icon"><AlertCircle size={18} aria-hidden="true" /></span>
          <div className="state-body"><p>{localize(error)}</p></div>
        </div>
      )}
      <button className="button button--primary button--large button--full" type="submit" disabled={loading || submitting || factors.length === 0}>
        {localize(submitting ? <><span className="spinner" aria-hidden="true" /> {t(" Tekshirilmoqda...")}</> : "Kirishni tasdiqlash")}
      </button>
      <button className="button button--ghost button--full" type="button" onClick={handleSignOut} disabled={submitting}>{t("Boshqa hisob bilan kirish")}</button>
    </form>
  );
}
