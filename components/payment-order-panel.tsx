"use client";

import { useI18n } from "@/components/locale-provider";
import { useConfirm } from "@/components/confirm-dialog";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useId, useState, type FormEvent } from "react";
import { AlertCircle, CheckCircle2, Clock, Copy, CreditCard, Send, X } from "lucide-react";
import { formatUzs } from "@/lib/currency";
import { formatTashkentDateTime } from "@/lib/date";
import { formatCardNumber, formatOrderCode, getPaymentOrderDeadline, type PaymentCard } from "@/lib/payment";
import { describeAccessError } from "@/lib/subscription";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import type { PaymentOrder, PaymentOrderStatus, PaymentProvider, PricingPlanSummary } from "@/lib/supabase/types";
import { copyText } from "@/lib/clipboard";

type PaymentOrderPanelProps = {
  organizationId: string;
  plans: readonly PricingPlanSummary[];
  orders: readonly PaymentOrder[];
  card: PaymentCard | null;
  // Set while a running plan makes a new one wait (getQueuedPlanStart).
  queuedStart: { startsAt: string; teamLimit: number | null } | null;
};

type Quote = { final_price_uzs: number; discount_uzs: number; promo_valid: boolean; promo_message: string | null };

export const providerLabels: Record<PaymentProvider, string> = { card: "Karta", click: "Click", payme: "Payme" };

export const orderStatusLabels: Record<PaymentOrderStatus, string> = {
  submitted: "Tekshirilmoqda",
  confirmed: "Tasdiqlangan",
  rejected: "Rad etilgan",
  cancelled: "Bekor qilingan",
  expired: "Muddati o‘tgan"
};

// The organizer opens an order (the server fixes the price and numbers it),
// transfers the amount to the Ligalar.uz card with the order number in the
// comment and presses "To‘ladim"; the Ligalar.uz admin confirms it in /admin.
export function PaymentOrderPanel({ organizationId, plans, orders, card, queuedStart }: PaymentOrderPanelProps) {
  const { t, localize } = useI18n();
  const confirm = useConfirm();
  const router = useRouter();
  const formId = useId();
  const payablePlans = plans.filter((plan) => plan.duration_days !== null);
  const [planCode, setPlanCode] = useState(payablePlans[0]?.code ?? "");
  const [promoCode, setPromoCode] = useState("");
  const [quote, setQuote] = useState<Quote | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const openOrder = orders.find((order) => order.status === "submitted") ?? null;
  const lastOrder = orders[0] ?? null;
  const selectedPlan = payablePlans.find((plan) => plan.code === planCode) ?? null;
  const amount = quote?.promo_valid ? quote.final_price_uzs : selectedPlan?.price_uzs ?? 0;
  const planName = (code: string) => localize(plans.find((plan) => plan.code === code)?.name ?? code);

  async function run(action: () => Promise<{ message?: string } | null>) {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const failure = await action();
      if (failure) {
        setError(describeAccessError(failure.message) ?? "Amalni bajarib bo‘lmadi. Qayta urinib ko‘ring.");
        return;
      }
      router.refresh();
    } catch {
      setError("Tizimga ulanib bo‘lmadi. Keyinroq qayta urinib ko‘ring.");
    } finally {
      setBusy(false);
    }
  }

  async function applyPromo() {
    if (!promoCode.trim() || !planCode) {
      setQuote(null);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const response = await fetch("/api/pricing/quote", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ planCode, promoCode })
      });
      const body = (await response.json()) as { quote?: Quote; message?: string };
      if (!response.ok || !body.quote) {
        setQuote(null);
        setError(body.message ?? "Narxni hisoblab bo‘lmadi.");
        return;
      }
      setQuote(body.quote);
      if (!body.quote.promo_valid) setError(body.quote.promo_message ?? "Promokod yaroqsiz yoki uning limiti tugagan.");
    } catch {
      setError("Tizimga ulanib bo‘lmadi. Keyinroq qayta urinib ko‘ring.");
    } finally {
      setBusy(false);
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void run(async () => {
      const { data, error: rpcError } = await createSupabaseBrowserClient().rpc("submit_payment_order", {
        target_organization_id: organizationId,
        target_plan_code: planCode,
        promo_code: promoCode.trim() || null,
        payment_provider: "card",
        note: null
      });
      if (rpcError) return rpcError;
      // An invalid promo code creates no order (the database counts the failed attempt instead).
      return data?.id ? null : { message: "promo_code_invalid" };
    });
  }

  function markPaid(event: FormEvent<HTMLFormElement>, orderId: string) {
    event.preventDefault();
    void run(async () => {
      const { error: rpcError } = await createSupabaseBrowserClient().rpc("mark_payment_order_paid", {
        target_order_id: orderId,
        note: note.trim() || null
      });
      return rpcError;
    });
  }

  async function cancel(orderId: string) {
    if (!(await confirm({ message: t("To‘lov so‘rovini bekor qilasizmi?"), confirmLabel: t("So‘rovni bekor qilish"), tone: "danger" }))) return;
    void run(async () => {
      const { error: rpcError } = await createSupabaseBrowserClient().rpc("cancel_payment_order", { target_order_id: orderId });
      return rpcError;
    });
  }

  async function copy(value: string, message: string) {
    setError(null);
    if (await copyText(value)) {
      setNotice(message);
    } else {
      setNotice(null);
      setError("Nusxalab bo‘lmadi. Qo‘lda yozib oling.");
    }
  }

  const errorAlert = error && (
    <div className="inline-alert inline-alert--error" role="alert">
      <span className="state-icon"><AlertCircle size={18} aria-hidden="true" /></span>
      <div className="state-body"><p>{localize(error)}</p></div>
    </div>
  );
  const noticeAlert = notice && (
    <div className="inline-alert" role="status">
      <span className="state-icon"><CheckCircle2 size={18} aria-hidden="true" /></span>
      <div className="state-body"><p>{localize(notice)}</p></div>
    </div>
  );
  const copyButton = (value: string, label: string, message: string) => (
    <button className="icon-button" type="button" onClick={() => copy(value, message)} aria-label={t(label)} title={t(label)}>
      <Copy size={16} aria-hidden="true" />
    </button>
  );

  function renderOpenOrder(order: PaymentOrder) {
    const code = formatOrderCode(order.order_number);
    const summary = (
      <p suppressHydrationWarning>
        {t("{0} • {1} • {2}", code, planName(order.plan_code), formatUzs(order.amount_uzs, t))}
        {" • "}{formatTashkentDateTime(order.created_at)}
      </p>
    );

    if (order.payer_paid_at) {
      return (
        <div className="inline-alert" role="status">
          <span className="state-icon"><Clock size={18} aria-hidden="true" /></span>
          <div className="state-body">
            <p><strong>{t("To‘lovingiz tekshirilmoqda")}</strong></p>
            {summary}
            <p>{t("Administrator to‘lov tushganini tekshirib, obunani faollashtiradi. Odatda bu bir necha soat ichida bo‘ladi.")}</p>
            <button className="button button--secondary button--small" type="button" onClick={() => cancel(order.id)} disabled={busy}>
              <X size={16} aria-hidden="true" />{t("Bekor qilish")}
            </button>
          </div>
        </div>
      );
    }

    return (
      <form className="payment-form" onSubmit={(event) => markPaid(event, order.id)}>
        <div className="payment-order-head">
          <span className="form-label">{t("Buyurtma")}</span>
          <strong className="payment-order-code">{code}</strong>
          <small>{planName(order.plan_code)}</small>
        </div>

        <ol className="payment-steps">
          <li>
            <span>{t("{0} ni kartaga o‘tkazing (Click, Payme yoki bank ilovasidan):", formatUzs(order.amount_uzs, t))}</span>
            {card ? (
              <div className="payment-card">
                <div className="payment-card__row">
                  <strong className="payment-card__number">{formatCardNumber(card.number)}</strong>
                  {copyButton(card.number, "Karta raqamini nusxalash", "Karta raqami nusxalandi.")}
                </div>
                {card.holder && <small>{t("Qabul qiluvchi: {0}", card.holder)}</small>}
                <div className="payment-card__row">
                  <span>{t("Summa: {0}", formatUzs(order.amount_uzs, t))}</span>
                  {copyButton(String(order.amount_uzs), "Summani nusxalash", "Summa nusxalandi.")}
                </div>
              </div>
            ) : (
              <span className="form-hint">{t("To‘lov rekvizitlarini Ligalar.uz administratoridan oling.")}</span>
            )}
          </li>
          <li>
            <span>{t("Ilova izoh so‘rasa, buyurtma raqamini yozing:")}</span>
            <div className="payment-card__row">
              <strong className="payment-order-code">{code}</strong>
              {copyButton(code, "Buyurtma raqamini nusxalash", "Buyurtma raqami nusxalandi.")}
            </div>
          </li>
          <li>
            <label className="form-label" htmlFor={`${formId}-note`}>{t("To‘lovni topishimiz uchun: to‘lovchining ismi yoki kartasining oxirgi 4 raqami")}</label>
            <input className="form-control" id={`${formId}-note`} value={note} onChange={(event) => setNote(event.target.value)} maxLength={200} placeholder={t("Masalan: Ali V., *1234")} disabled={busy} />
          </li>
          <li>{t("O‘tkazmadan keyin “To‘ladim” tugmasini bosing. Administrator tekshirgach, obuna yoqiladi.")}</li>
        </ol>
        <p className="form-hint" suppressHydrationWarning>
          {t("“To‘ladim” {0} gacha bosilmasa, buyurtma bekor bo‘ladi.", formatTashkentDateTime(getPaymentOrderDeadline(order.created_at)))}
        </p>

        {errorAlert}
        {noticeAlert}
        <div className="payment-actions">
          <button className="button button--primary" type="submit" disabled={busy}>
            <Send size={17} aria-hidden="true" />{t("To‘ladim")}
          </button>
          <button className="button button--secondary" type="button" onClick={() => cancel(order.id)} disabled={busy}>
            <X size={16} aria-hidden="true" />{t("Bekor qilish")}
          </button>
        </div>
      </form>
    );
  }

  return (
    <section className="payment-panel" aria-labelledby={`${formId}-title`}>
      <h2 id={`${formId}-title`}>{t("To‘lov")}</h2>

      {openOrder ? (
        <>
          {renderOpenOrder(openOrder)}
          {openOrder.payer_paid_at && errorAlert}
        </>
      ) : (
        <form className="payment-form" onSubmit={submit}>
          {lastOrder?.status === "rejected" && (
            <div className="inline-alert inline-alert--error" role="status">
              <span className="state-icon"><AlertCircle size={18} aria-hidden="true" /></span>
              <div className="state-body">
                <p>{t("Oxirgi to‘lovingiz rad etildi.")}{lastOrder.review_note ? ` ${t("Sabab: {0}", lastOrder.review_note)}` : ""}</p>
              </div>
            </div>
          )}
          {lastOrder?.status === "expired" && (
            <div className="inline-alert" role="status">
              <span className="state-icon"><Clock size={18} aria-hidden="true" /></span>
              <div className="state-body">
                <p>{t("{0} buyurtmasining muddati o‘tdi: “To‘ladim” 72 soat ichida bosilmadi. Pul o‘tkazgan bo‘lsangiz, Ligalar.uz administratoriga yozing.", formatOrderCode(lastOrder.order_number))}</p>
              </div>
            </div>
          )}
          <div className="form-field">
            <label className="form-label" htmlFor={`${formId}-plan`}>{t("Tarif")}</label>
            <select className="form-control" id={`${formId}-plan`} value={planCode} onChange={(event) => { setPlanCode(event.target.value); setQuote(null); }} disabled={busy} required>
              {payablePlans.map((plan) => (
                <option key={plan.code} value={plan.code}>{localize(plan.name)} — {formatUzs(plan.price_uzs, t)}</option>
              ))}
            </select>
            {plans.length > payablePlans.length && <span className="form-hint">{t("Stadion tariflari administrator orqali faollashtiriladi.")}</span>}
          </div>

          <div className="form-field">
            <label className="form-label" htmlFor={`${formId}-promo`}>{t("Promokod (ixtiyoriy)")}</label>
            <div className="payment-promo">
              <input className="form-control" id={`${formId}-promo`} value={promoCode} onChange={(event) => { setPromoCode(event.target.value.toUpperCase()); setQuote(null); }} maxLength={64} autoComplete="off" spellCheck={false} disabled={busy} />
              <button className="button button--secondary" type="button" onClick={applyPromo} disabled={busy || !promoCode.trim()}>{t("Qo‘llash")}</button>
            </div>
          </div>

          <p className="form-hint">
            {t("To‘lov summasi: {0}.", formatUzs(amount, t))}
            {quote?.promo_valid && quote.discount_uzs > 0 ? ` ${t("Chegirma: {0}.", formatUzs(quote.discount_uzs, t))}` : ""}
            {" "}{t("Keyingi qadamda karta raqami va buyurtma raqami chiqadi.")}
          </p>
          {queuedStart && <p className="manager-form__warning" role="note">{queuedStart.teamLimit !== null
            ? t("Bu tarif joriy obuna tugagach — {0} dan boshlanadi. Shu vaqtgacha hozirgi limit amal qiladi ({1} ta jamoa): yangi tarif joriy turnirdagi jamoalar sonini oshirmaydi.", formatTashkentDateTime(queuedStart.startsAt), queuedStart.teamLimit)
            : t("Bu tarif joriy obuna tugagach — {0} dan boshlanadi.", formatTashkentDateTime(queuedStart.startsAt))}</p>}

          <p className="legal-consent">
            {t("To‘lov qilib, siz quyidagi shartlarni qabul qilasiz:")}{" "}
            <Link href="/oferta" target="_blank">{t("Ommaviy oferta")}</Link>,{" "}
            <Link href="/refund" target="_blank">{t("Qaytarish siyosati")}</Link>.
          </p>

          {errorAlert}
          <button className="button button--primary button--full" type="submit" disabled={busy || !planCode}>
            <CreditCard size={17} aria-hidden="true" />{t("To‘lovga o‘tish")}
          </button>
        </form>
      )}

      {orders.length > 0 && (
        <>
          <h2>{t("To‘lovlar tarixi")}</h2>
          <ul className="archive-list">
            {orders.map((order) => (
              <li key={order.id}>
                <div>
                  <strong>{planName(order.plan_code)}</strong>
                  <small suppressHydrationWarning>{formatOrderCode(order.order_number)} • {formatTashkentDateTime(order.created_at)} • {t(providerLabels[order.provider])}</small>
                </div>
                <div className="payment-history__status">
                  <strong>{formatUzs(order.amount_uzs, t)}</strong>
                  <span className={`payment-status payment-status--${order.status}`}>{t(order.status === "submitted" && !order.payer_paid_at ? "To‘lov kutilmoqda" : orderStatusLabels[order.status])}</span>
                </div>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
