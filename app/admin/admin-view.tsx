"use client";

import { useI18n } from "@/components/locale-provider";
import { useConfirm, usePromptText } from "@/components/confirm-dialog";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState, type FormEvent } from "react";
import { AlertCircle, Ban, Check, CheckCircle2, Download, Power, X } from "lucide-react";
import { Brand } from "@/components/brand";
import { orderStatusLabels, providerLabels } from "@/components/payment-order-panel";
import { SignOutButton } from "@/components/sign-out-button";
import { formatUzs } from "@/lib/currency";
import { formatTashkentDateTime } from "@/lib/date";
import { PAYMENT_ORDER_TTL_HOURS, formatOrderCode, getPaymentOrderDeadline, getPaymentOrderHoursLeft } from "@/lib/payment";
import { buildPaymentsReportSheets, isReportMonth, paymentsReportFilename, tashkentMonthOf } from "@/lib/payments-report";
import { describeAccessError } from "@/lib/subscription";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import type { AdminOrganization, AdminPaymentOrder, AdminPromoCode, OrganizationAccess, PricingPlanSummary } from "@/lib/supabase/types";
import { PromoCodesPanel } from "./promo-codes-panel";
import { createXlsx } from "@/lib/xlsx";

type AdminViewProps = {
  orders: readonly AdminPaymentOrder[];
  organizations: readonly AdminOrganization[];
  plans: readonly PricingPlanSummary[];
  promos: readonly AdminPromoCode[];
};

type Tab = "pending" | "history" | "organizations" | "promos";

const accessLabels: Record<OrganizationAccess, string> = {
  full: "Faol",
  read_only: "Faqat ko‘rish",
  none: "Obunasiz"
};

export function AdminView({ orders, organizations, plans, promos }: AdminViewProps) {
  const { t, localize } = useI18n();
  const confirm = useConfirm();
  const promptText = usePromptText();
  const router = useRouter();
  const pending = orders.filter((order) => order.status === "submitted");
  // Only orders the organizer marked as paid ("To‘ladim") need a check; the rest
  // still wait for the transfer and expire on their own.
  const awaitingReview = pending.filter((order) => order.payer_paid_at);
  const awaitingPayment = pending.filter((order) => !order.payer_paid_at);
  const history = orders.filter((order) => order.status !== "submitted");
  const [tab, setTab] = useState<Tab>("pending");
  const [references, setReferences] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const manualFormRef = useRef<HTMLFormElement>(null);
  const manualPlanRef = useRef<HTMLSelectElement>(null);
  const [manualOrganization, setManualOrganization] = useState("");
  const [manualPlan, setManualPlan] = useState(plans[0]?.code ?? "");
  const [manualDays, setManualDays] = useState("");
  const [reportMonth, setReportMonth] = useState(() => tashkentMonthOf(new Date()));

  async function run(id: string, action: () => Promise<{ message?: string } | null>, success: string) {
    setBusyId(id);
    setError(null);
    setNotice(null);
    try {
      const failure = await action();
      if (failure) {
        setError(describeAccessError(failure.message) ?? "Amalni bajarib bo‘lmadi. Qayta urinib ko‘ring.");
        return;
      }
      setNotice(success);
      router.refresh();
    } catch {
      setError("Tizimga ulanib bo‘lmadi. Keyinroq qayta urinib ko‘ring.");
    } finally {
      setBusyId(null);
    }
  }

  function showTab(next: Tab) {
    setTab(next);
    setError(null);
    setNotice(null);
  }

  async function confirmOrder(order: AdminPaymentOrder) {
    const message = order.payer_paid_at
      ? t("{0} uchun {1} to‘lovni tasdiqlaysizmi? Obuna darhol yoqiladi.", order.organization_name, formatUzs(order.amount_uzs, t))
      : t("{0} hali “To‘ladim”ni bosmagan. {1} kartaga tushganini tekshirdingizmi? Obuna darhol yoqiladi.", order.organization_name, formatUzs(order.amount_uzs, t));
    if (!(await confirm({ message, confirmLabel: t("Tasdiqlash"), tone: order.payer_paid_at ? "default" : "danger" }))) return;
    void run(order.id, async () => {
      const { error: rpcError } = await createSupabaseBrowserClient().rpc("admin_confirm_payment_order", {
        target_order_id: order.id,
        reference: references[order.id]?.trim() || null
      });
      return rpcError;
    }, t("{0}: obuna faollashtirildi.", order.organization_name));
  }

  async function rejectOrder(order: AdminPaymentOrder) {
    const reason = await promptText({ message: t("{0} to‘lovini rad etasizmi?", order.organization_name), inputLabel: t("Rad etish sababi (ixtiyoriy)"), confirmLabel: t("Rad etish"), tone: "danger" });
    if (reason === null) return;
    void run(order.id, async () => {
      const { error: rpcError } = await createSupabaseBrowserClient().rpc("admin_reject_payment_order", {
        target_order_id: order.id,
        reason: reason.trim() || null
      });
      return rpcError;
    }, t("{0}: to‘lov rad etildi.", order.organization_name));
  }

  async function activateManually(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const organization = organizations.find((item) => item.organization_id === manualOrganization);
    const plan = plans.find((item) => item.code === manualPlan);
    const days = manualDays.trim() ? Number(manualDays) : null;
    if (!organization || !plan) return;
    const period = days ? t("{0} kun", days) : plan.duration_days ? t("{0} kun (tarif muddati)", plan.duration_days) : t("tarif muddati");
    if (!(await confirm({
      message: t("{0} ({1}) uchun “{2}” tarifi qo‘lda faollashtiriladi, muddat: {3}. Davom etasizmi?", organization.organization_name, organization.organizer_email ?? "—", localize(plan.name), period),
      confirmLabel: t("Faollashtirish")
    }))) return;
    void run("manual", async () => {
      const { error: rpcError } = await createSupabaseBrowserClient().rpc("admin_activate_subscription", {
        target_organization_id: organization.organization_id,
        target_plan_code: manualPlan,
        period_days: days
      });
      return rpcError;
    }, t("{0}: obuna faollashtirildi.", organization.organization_name));
  }

  // Fills the manual activation form with this league and brings it into view.
  function prepareActivation(organization: AdminOrganization) {
    setManualOrganization(organization.organization_id);
    manualFormRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    manualPlanRef.current?.focus({ preventScroll: true });
  }

  // Ends the league's access at once (running, queued and read-only periods).
  async function deactivate(organization: AdminOrganization) {
    const reason = await promptText({ message: t("{0} obunasi darhol to‘xtatiladi va liga yopiladi. Davom etasizmi?", organization.organization_name), inputLabel: t("Sabab (ixtiyoriy)"), confirmLabel: t("Faolsizlantirish"), tone: "danger" });
    if (reason === null) return;
    void run(organization.organization_id, async () => {
      const { error: rpcError } = await createSupabaseBrowserClient().rpc("admin_deactivate_subscription", {
        target_organization_id: organization.organization_id,
        reason: reason.trim() || null
      });
      return rpcError;
    }, t("{0}: obuna faolsizlantirildi.", organization.organization_name));
  }

  // Monthly workbook for the tax return: confirmed payments and hand activations.
  function downloadReport(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!isReportMonth(reportMonth)) return;
    void run("report", async () => {
      const { data, error: rpcError } = await createSupabaseBrowserClient().rpc("admin_payments_report", { report_month: `${reportMonth}-01` });
      if (rpcError) return rpcError;
      const workbook = createXlsx(buildPaymentsReportSheets({ month: reportMonth, rows: data ?? [] }));
      const url = URL.createObjectURL(new Blob([workbook], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
      try {
        const link = document.createElement("a");
        link.href = url;
        link.download = paymentsReportFilename(reportMonth);
        document.body.append(link);
        link.click();
        link.remove();
      } finally {
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      }
      return null;
    }, t("{0} oyi hisoboti yuklab olindi.", reportMonth));
  }

  const tabs: Array<[Tab, string, number]> = [
    ["pending", "Kutilayotgan to‘lovlar", awaitingReview.length],
    ["history", "To‘lovlar tarixi", history.length],
    ["organizations", "Ligalar", organizations.length],
    ["promos", "Promokodlar", promos.length]
  ];

  function renderOrder(order: AdminPaymentOrder) {
    const paid = Boolean(order.payer_paid_at);
    return (
      <article key={order.id} className="admin-order">
        <header>
          <div>
            <h3>{formatOrderCode(order.order_number)} · {order.organization_name}</h3>
            <small>{order.organizer_email ?? "—"}</small>
          </div>
          <strong className="admin-order__amount">{formatUzs(order.amount_uzs, t)}</strong>
        </header>
        <dl>
          <div><dt>{t("Tarif")}</dt><dd>{localize(order.plan_name)}</dd></div>
          <div><dt>{t("To‘lov tizimi")}</dt><dd>{t(providerLabels[order.provider])}</dd></div>
          <div><dt>{t("Ochilgan")}</dt><dd suppressHydrationWarning>{formatTashkentDateTime(order.created_at)}</dd></div>
          <div>
            <dt>{t("“To‘ladim”")}</dt>
            <dd suppressHydrationWarning>{order.payer_paid_at ? formatTashkentDateTime(order.payer_paid_at) : <span className="payment-status">{t("Hali bosilmagan")}</span>}</dd>
          </div>
          {!paid && (
            <div>
              <dt>{t("Bekor bo‘ladi")}</dt>
              <dd suppressHydrationWarning>
                {formatTashkentDateTime(getPaymentOrderDeadline(order.created_at))}
                <small>{t("≈{0} soat qoldi", getPaymentOrderHoursLeft(order.created_at))}</small>
              </dd>
            </div>
          )}
          {order.promo_code && <div><dt>{t("Promokod")}</dt><dd>{order.promo_code} (−{formatUzs(order.discount_uzs, t)})</dd></div>}
          <div><dt>{t("Izoh")}</dt><dd>{order.payer_note ?? "—"}</dd></div>
        </dl>
        <label className="form-field">
          <span className="form-label">{t("Tranzaksiya ID (ixtiyoriy)")}</span>
          <input className="form-control" value={references[order.id] ?? ""} onChange={(event) => setReferences({ ...references, [order.id]: event.target.value })} maxLength={120} disabled={busyId !== null} />
        </label>
        <div className="admin-order__actions">
          <button className={`button ${paid ? "button--primary" : "button--secondary"}`} type="button" onClick={() => confirmOrder(order)} disabled={busyId !== null}>
            <Check size={17} aria-hidden="true" />{t("Tasdiqlash")}
          </button>
          <button className="button button--secondary" type="button" onClick={() => rejectOrder(order)} disabled={busyId !== null}>
            <X size={17} aria-hidden="true" />{t("Rad etish")}
          </button>
        </div>
      </article>
    );
  }

  return (
    <main className="admin-page">
      <header className="admin-header">
        <Link className="login-header__brand" href="/dashboard" aria-label={t("Ligalar.uz dashboard")}><Brand /></Link>
        <h1>{t("Admin panel")}</h1>
        <SignOutButton isAnonymous={false} />
      </header>

      <nav className="admin-tabs" aria-label={t("Admin bo‘limlari")}>
        {tabs.map(([key, label, count]) => (
          <button key={key} type="button" className={`admin-tab${tab === key ? " is-active" : ""}`} aria-pressed={tab === key} onClick={() => showTab(key)}>
            {t(label)} <span className="admin-tab__count">{count}</span>
          </button>
        ))}
      </nav>

      {/* Sticky, so the result of an action further down the page stays in view. */}
      {(error || notice) && (
        <div className="admin-alerts">
          {error && (
            <div className="inline-alert inline-alert--error" role="alert">
              <span className="state-icon"><AlertCircle size={18} aria-hidden="true" /></span>
              <div className="state-body"><p>{localize(error)}</p></div>
              <button className="admin-alerts__close" type="button" onClick={() => setError(null)} aria-label={t("Yopish")}><X size={16} aria-hidden="true" /></button>
            </div>
          )}
          {notice && (
            <div className="inline-alert" role="status">
              <span className="state-icon"><CheckCircle2 size={18} aria-hidden="true" /></span>
              <div className="state-body"><p>{notice}</p></div>
              <button className="admin-alerts__close" type="button" onClick={() => setNotice(null)} aria-label={t("Yopish")}><X size={16} aria-hidden="true" /></button>
            </div>
          )}
        </div>
      )}

      {tab === "pending" && (
        pending.length === 0 ? (
          <p className="admin-empty">{t("Kutilayotgan to‘lov yo‘q.")}</p>
        ) : (
          <>
            <section className="admin-section" aria-labelledby="admin-review-title">
              <h2 id="admin-review-title">{t("To‘langan — tekshiring")} <span className="admin-tab__count">{awaitingReview.length}</span></h2>
              <p className="admin-section__hint">{t("Tashkilotchi “To‘ladim”ni bosgan. Summa kartaga tushganini tekshirib, tasdiqlang.")}</p>
              {awaitingReview.length === 0
                ? <p className="admin-empty">{t("Tekshiriladigan to‘lov yo‘q.")}</p>
                : <div className="admin-orders">{awaitingReview.map(renderOrder)}</div>}
            </section>
            {awaitingPayment.length > 0 && (
              <section className="admin-section" aria-labelledby="admin-waiting-title">
                <h2 id="admin-waiting-title">{t("To‘lov kutilmoqda")} <span className="admin-tab__count">{awaitingPayment.length}</span></h2>
                <p className="admin-section__hint">{t("“To‘ladim” hali bosilmagan. Bunday buyurtma ochilganidan {0} soat o‘tib o‘zi bekor bo‘ladi.", PAYMENT_ORDER_TTL_HOURS)}</p>
                <div className="admin-orders">{awaitingPayment.map(renderOrder)}</div>
              </section>
            )}
          </>
        )
      )}

      {tab === "history" && (
        <form className="admin-manual" onSubmit={downloadReport}>
          <h2>{t("Oylik hisobot (soliq uchun)")}</h2>
          <label className="form-field">
            <span className="form-label">{t("Oy")}</span>
            <input className="form-control" type="month" value={reportMonth} onChange={(event) => setReportMonth(event.target.value)} max={tashkentMonthOf(new Date())} required disabled={busyId !== null} suppressHydrationWarning />
          </label>
          <button className="button button--secondary" type="submit" disabled={busyId !== null || !isReportMonth(reportMonth)}>
            <Download size={17} aria-hidden="true" />{t(busyId === "report" ? "Tayyorlanmoqda..." : "Excel yuklab olish")}
          </button>
        </form>
      )}

      {tab === "history" && (
        history.length === 0 ? (
          <p className="admin-empty">{t("Hali to‘lovlar yo‘q.")}</p>
        ) : (
          <div className="admin-table-wrap">
            <table className="admin-table">
              <thead>
                <tr>
                  <th>{t("Sana")}</th>
                  <th>{t("Liga")}</th>
                  <th>{t("Tarif")}</th>
                  <th>{t("Summa")}</th>
                  <th>{t("Holat")}</th>
                  <th>{t("Tafsilot")}</th>
                </tr>
              </thead>
              <tbody>
                {history.map((order) => (
                  <tr key={order.id}>
                    <td data-label={t("Sana")} suppressHydrationWarning>{formatTashkentDateTime(order.created_at)}</td>
                    <td data-label={t("Liga")}>{order.organization_name}<small>{formatOrderCode(order.order_number)}{order.organizer_email ? ` • ${order.organizer_email}` : ""}</small></td>
                    <td data-label={t("Tarif")}>{localize(order.plan_name)}<small>{t(providerLabels[order.provider])}</small></td>
                    <td data-label={t("Summa")}>{formatUzs(order.amount_uzs, t)}{order.promo_code && <small>{order.promo_code}</small>}</td>
                    <td data-label={t("Holat")}><span className={`payment-status payment-status--${order.status}`}>{t(orderStatusLabels[order.status])}</span></td>
                    <td data-label={t("Tafsilot")}>
                      {order.payment_reference ?? order.review_note ?? "—"}
                      {order.reviewed_at && <small suppressHydrationWarning>{formatTashkentDateTime(order.reviewed_at)}{order.reviewed_by_email ? ` • ${order.reviewed_by_email}` : ""}</small>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )
      )}

      {tab === "organizations" && (
        <>
          <form className="admin-manual" onSubmit={activateManually} ref={manualFormRef}>
            <h2>{t("Qo‘lda faollashtirish")}</h2>
            <label className="form-field">
              <span className="form-label">{t("Liga")}</span>
              <select className="form-control" value={manualOrganization} onChange={(event) => setManualOrganization(event.target.value)} required disabled={busyId !== null}>
                <option value="" disabled>{t("Ligani tanlang")}</option>
                {organizations.map((organization) => (
                  <option key={organization.organization_id} value={organization.organization_id}>{organization.organization_name} — {organization.organizer_email ?? "—"}</option>
                ))}
              </select>
            </label>
            <label className="form-field">
              <span className="form-label">{t("Tarif")}</span>
              <select className="form-control" ref={manualPlanRef} value={manualPlan} onChange={(event) => setManualPlan(event.target.value)} required disabled={busyId !== null}>
                {plans.map((plan) => (
                  <option key={plan.code} value={plan.code}>{localize(plan.name)}</option>
                ))}
              </select>
            </label>
            <label className="form-field">
              <span className="form-label">{t("Muddat, kun (ixtiyoriy)")}</span>
              <input className="form-control" type="number" min={1} max={730} value={manualDays} onChange={(event) => setManualDays(event.target.value)} placeholder={t("Tarif muddati")} disabled={busyId !== null} />
            </label>
            <button className="button button--primary" type="submit" disabled={busyId !== null || !manualOrganization}>{t("Faollashtirish")}</button>
          </form>

          <div className="admin-table-wrap">
            <table className="admin-table">
              <thead>
                <tr>
                  <th>{t("Liga")}</th>
                  <th>{t("Tashkilotchi")}</th>
                  <th>{t("Holat")}</th>
                  <th>{t("Tarif")}</th>
                  <th>{t("Tugash sanasi")}</th>
                  <th><span className="sr-only">{t("Amallar")}</span></th>
                </tr>
              </thead>
              <tbody>
                {organizations.map((organization) => (
                  <tr key={organization.organization_id}>
                    <td data-label={t("Liga")}>{organization.organization_name}<small suppressHydrationWarning>{formatTashkentDateTime(organization.created_at)}</small></td>
                    <td data-label={t("Tashkilotchi")}>{organization.organizer_email ?? "—"}</td>
                    <td data-label={t("Holat")}><span className={`payment-status payment-status--access-${organization.access}`}>{t(accessLabels[organization.access])}</span></td>
                    <td data-label={t("Tarif")}>{organization.plan_name ? localize(organization.plan_name) : "—"}</td>
                    <td data-label={t("Tugash sanasi")} suppressHydrationWarning>{organization.expires_at ? formatTashkentDateTime(organization.expires_at) : "—"}</td>
                    <td className="admin-table__actions">
                      <div>
                        <button className="button button--secondary button--small" type="button" onClick={() => prepareActivation(organization)} disabled={busyId !== null}>
                          <Power size={15} aria-hidden="true" />{t("Faollashtirish")}
                        </button>
                        {organization.access !== "none" && (
                          <button className="button button--secondary button--small admin-danger" type="button" onClick={() => deactivate(organization)} disabled={busyId !== null}>
                            <Ban size={15} aria-hidden="true" />{t("Faolsizlantirish")}
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
      {tab === "promos" && (
        <PromoCodesPanel
          promos={promos}
          plans={plans}
          busy={busyId !== null}
          onBusyChange={(busy) => setBusyId(busy ? "promo" : null)}
          onResult={({ error: failure, notice: success }) => { setError(failure ?? null); setNotice(success ?? null); }}
        />
      )}
    </main>
  );
}
