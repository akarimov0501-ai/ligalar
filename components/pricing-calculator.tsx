"use client";

import { useI18n } from "@/components/locale-provider";
import { formatUzs } from "@/lib/currency";
import { useMemo, useState, type FormEvent } from "react";
import { CheckCircle2, Loader2, TicketPercent, XCircle } from "lucide-react";
import { planOptionLabel } from "@/lib/pricing-plans";
import type { PricingPlanSummary } from "@/lib/supabase/types";
import styles from "./pricing-calculator.module.css";

type Quote = {
  plan_code: string;
  plan_name: string;
  base_price_uzs: number;
  final_price_uzs: number;
  discount_uzs: number;
  promo_valid: boolean;
  applied_promo_code: string | null;
  promo_message: string | null;
};


// plans: the active plans from public.pricing_plans (loaded by /pricing).
export function PricingCalculator({ plans }: { plans: PricingPlanSummary[] }) {
  const { t, localize } = useI18n();
  const [planCode, setPlanCode] = useState(() => (plans.find((plan) => plan.code === "amateur_15d") ?? plans[0])?.code ?? "");
  const [promoCode, setPromoCode] = useState("");
  const [quote, setQuote] = useState<Quote | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const selectedPlan = useMemo(
    () => plans.find((plan) => plan.code === planCode) ?? plans[0],
    [planCode, plans]
  );

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setQuote(null);

    if (!promoCode.trim()) {
      setError("Promokodni kiriting.");
      return;
    }

    setLoading(true);
    try {
      const response = await fetch("/api/pricing/quote", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ planCode, promoCode })
      });

      const payload = (await response.json()) as {
        quote?: Quote;
        message?: string;
      };

      if (!response.ok || !payload.quote) {
        setError(payload.message ?? "Promokodni tekshirib bo‘lmadi.");
        return;
      }

      setQuote(payload.quote);
    } catch {
      setError("Server bilan bog‘lanib bo‘lmadi. Qayta urinib ko‘ring.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <section className={styles.panel} id="promo" aria-labelledby="promo-title">
      <div className={styles.heading}>
        <span className={styles.icon}><TicketPercent size={21} aria-hidden="true" /></span>
        <div>
          <p className={styles.kicker}>{t("Promokod")}</p>
          <h2 id="promo-title">{t("Chegirmani tekshiring")}</h2>
          <p>{t("Tarifni tanlang, kodni kiriting va yakuniy narxni server orqali hisoblang.")}</p>
        </div>
      </div>

      <form className={styles.form} onSubmit={handleSubmit}>
        <label className={styles.field}>
          <span>{t("Tarif")}</span>
          <select
            value={planCode}
            onChange={(event) => {
              setPlanCode(event.target.value);
              setQuote(null);
              setError("");
            }}
          >
            {plans.map((plan) => (
              <option value={plan.code} key={plan.code}>
                {localize(planOptionLabel(plan))} · {formatUzs(plan.price_uzs, t)}
              </option>
            ))}
          </select>
        </label>

        <label className={styles.field}>
          <span>{t("Promokod")}</span>
          <input
            value={promoCode}
            onChange={(event) => {
              setPromoCode(event.target.value.toUpperCase());
              setQuote(null);
              setError("");
            }}
            placeholder={t("Promokodni kiriting")}
            autoComplete="off"
            maxLength={64}
            inputMode="text"
          />
        </label>

        <button className={styles.applyButton} type="submit" disabled={loading}>
          {loading ? <Loader2 className={styles.spinner} size={17} aria-hidden="true" /> : <TicketPercent size={17} aria-hidden="true" />}
          {localize(loading ? "Tekshirilmoqda..." : "Qo‘llash")}
        </button>
      </form>

      <div className={styles.summary} aria-live="polite">
        <div>
          <span>{t("Asosiy narx")}</span>
          <strong>{formatUzs(quote?.base_price_uzs ?? selectedPlan?.price_uzs ?? 0, t)}</strong>
        </div>

        {localize(quote?.promo_valid ? (
          <>
            <div className={styles.discountRow}>
              <span>{t("Chegirma")}</span>
              <strong>−{formatUzs(quote.discount_uzs, t)}</strong>
            </div>
            <div className={styles.totalRow}>
              <span>{t("Jami")}</span>
              <strong>{formatUzs(quote.final_price_uzs, t)}</strong>
            </div>
            <p className={styles.success}>
              <CheckCircle2 size={17} aria-hidden="true" />
              {localize(quote.applied_promo_code)} {t(" qo‘llandi. ")}</p>
          </>
        ) : null)}

        {localize(quote && !quote.promo_valid ? (
          <p className={styles.invalid}>
            <XCircle size={17} aria-hidden="true" />
            {localize(quote.promo_message ?? "Promokod amal qilmaydi.")}
          </p>
        ) : null)}

        {localize(error ? (
          <p className={styles.invalid}>
            <XCircle size={17} aria-hidden="true" />
            {localize(error)}
          </p>
        ) : null)}
      </div>
    </section>
  );
}
