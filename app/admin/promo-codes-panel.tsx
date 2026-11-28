"use client";

import { useI18n } from "@/components/locale-provider";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Plus, Power, PowerOff } from "lucide-react";
import { formatUzs } from "@/lib/currency";
import { formatTashkentDateTime } from "@/lib/date";
import { buildPromoCreateArgs, describePromoError, getPromoState, promoStateLabels, type PromoDraft, type PromoState } from "@/lib/promo-admin";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import type { AdminPromoCode, PricingPlanSummary } from "@/lib/supabase/types";

type PromoCodesPanelProps = {
  promos: readonly AdminPromoCode[];
  plans: readonly PricingPlanSummary[];
  busy: boolean;
  onBusyChange: (busy: boolean) => void;
  onResult: (result: { error?: string; notice?: string }) => void;
};

const emptyDraft: PromoDraft = { code: "", discountType: "percent", discountValue: "", planCode: "", maxRedemptions: "", startDate: "", endDate: "" };

const stateClasses: Record<PromoState, string> = {
  active: "payment-status--confirmed",
  scheduled: "payment-status--submitted",
  off: "",
  expired: "payment-status--rejected",
  used_up: "payment-status--rejected"
};

// /admin → Promokodlar: create codes and switch them on or off. Codes are never deleted,
// because confirmed orders keep pointing at them.
export function PromoCodesPanel({ promos, plans, busy, onBusyChange, onResult }: PromoCodesPanelProps) {
  const { t, localize } = useI18n();
  const router = useRouter();
  const [draft, setDraft] = useState<PromoDraft>(emptyDraft);
  const planNames = new Map(plans.map((plan) => [plan.code, plan.name]));

  function update<Key extends keyof PromoDraft>(key: Key, value: PromoDraft[Key]) {
    setDraft((current) => ({ ...current, [key]: value }));
  }

  async function call(action: () => PromiseLike<{ error: { message?: string } | null }>, success: string) {
    onBusyChange(true);
    onResult({});
    try {
      const { error } = await action();
      if (error) {
        onResult({ error: describePromoError(error.message) ?? "Amalni bajarib bo‘lmadi. Qayta urinib ko‘ring." });
        return false;
      }
      onResult({ notice: success });
      router.refresh();
      return true;
    } catch {
      onResult({ error: "Tizimga ulanib bo‘lmadi. Keyinroq qayta urinib ko‘ring." });
      return false;
    } finally {
      onBusyChange(false);
    }
  }

  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const built = buildPromoCreateArgs(draft);
    if ("error" in built) {
      onResult({ error: built.error });
      return;
    }
    const created = await call(() => createSupabaseBrowserClient().rpc("admin_create_promo_code", built.args), t("{0} promokodi yaratildi.", built.args.promo_code));
    if (created) setDraft(emptyDraft);
  }

  function toggle(promo: AdminPromoCode) {
    const active = !promo.is_active;
    void call(() => createSupabaseBrowserClient().rpc("admin_set_promo_code_active", { target_promo_id: promo.id, active }), t(active ? "{0} promokodi yoqildi." : "{0} promokodi o‘chirildi.", promo.code));
  }

  return (
    <>
      <form className="admin-manual" onSubmit={create}>
        <h2>{t("Yangi promokod")}</h2>
        <label className="form-field">
          <span className="form-label">{t("Promokod")}</span>
          <input className="form-control" value={draft.code} onChange={(event) => update("code", event.target.value.toUpperCase())} placeholder="BAHOR25" maxLength={32} autoCapitalize="characters" spellCheck={false} required disabled={busy} />
        </label>
        <label className="form-field">
          <span className="form-label">{t("Chegirma turi")}</span>
          <select className="form-control" value={draft.discountType} onChange={(event) => update("discountType", event.target.value as PromoDraft["discountType"])} disabled={busy}>
            <option value="percent">{t("Foiz (%)")}</option>
            <option value="fixed">{t("Summa (so‘m)")}</option>
          </select>
        </label>
        <label className="form-field">
          <span className="form-label">{t(draft.discountType === "percent" ? "Chegirma, %" : "Chegirma, so‘m")}</span>
          <input className="form-control" inputMode="numeric" value={draft.discountValue} onChange={(event) => update("discountValue", event.target.value)} placeholder={draft.discountType === "percent" ? "25" : "10000"} required disabled={busy} />
        </label>
        <label className="form-field">
          <span className="form-label">{t("Tarif")}</span>
          <select className="form-control" value={draft.planCode} onChange={(event) => update("planCode", event.target.value)} disabled={busy}>
            <option value="">{t("Barcha tariflar")}</option>
            {plans.map((plan) => <option key={plan.code} value={plan.code}>{localize(plan.name)}</option>)}
          </select>
        </label>
        <label className="form-field">
          <span className="form-label">{t("Foydalanish limiti (ixtiyoriy)")}</span>
          <input className="form-control" inputMode="numeric" value={draft.maxRedemptions} onChange={(event) => update("maxRedemptions", event.target.value)} placeholder={t("Cheklovsiz")} disabled={busy} />
        </label>
        <label className="form-field">
          <span className="form-label">{t("Boshlanish sanasi (ixtiyoriy)")}</span>
          <input className="form-control" type="date" value={draft.startDate} onChange={(event) => update("startDate", event.target.value)} disabled={busy} />
        </label>
        <label className="form-field">
          <span className="form-label">{t("Tugash sanasi (ixtiyoriy)")}</span>
          <input className="form-control" type="date" value={draft.endDate} min={draft.startDate || undefined} onChange={(event) => update("endDate", event.target.value)} disabled={busy} />
        </label>
        <button className="button button--primary" type="submit" disabled={busy}><Plus size={17} aria-hidden="true" />{t("Promokod yaratish")}</button>
      </form>

      {promos.length === 0 ? (
        <p className="admin-empty">{t("Hali promokod yo‘q.")}</p>
      ) : (
        <div className="admin-table-wrap">
          <table className="admin-table">
            <thead>
              <tr>
                <th>{t("Promokod")}</th>
                <th>{t("Chegirma")}</th>
                <th>{t("Tarif")}</th>
                <th>{t("Ishlatilgan")}</th>
                <th>{t("Muddat")}</th>
                <th>{t("Holat")}</th>
                <th><span className="sr-only">{t("Amallar")}</span></th>
              </tr>
            </thead>
            <tbody>
              {promos.map((promo) => {
                const state = getPromoState(promo);
                return (
                  <tr key={promo.id}>
                    <td data-label={t("Promokod")}><strong>{promo.code}</strong><small suppressHydrationWarning>{formatTashkentDateTime(promo.created_at)}</small></td>
                    <td data-label={t("Chegirma")}>{promo.discount_type === "percent" ? `${promo.discount_value}%` : formatUzs(promo.discount_value, t)}</td>
                    <td data-label={t("Tarif")}>{promo.applicable_plan_code ? localize(planNames.get(promo.applicable_plan_code) ?? promo.applicable_plan_code) : t("Barcha tariflar")}</td>
                    <td data-label={t("Ishlatilgan")}>
                      {promo.max_redemptions === null ? t("{0} ta", promo.redeemed) : t("{0} / {1}", promo.redeemed, promo.max_redemptions)}
                      {promo.reserved > 0 && <small>{t("{0} ta ochiq buyurtmada band", promo.reserved)}</small>}
                    </td>
                    <td data-label={t("Muddat")} suppressHydrationWarning>
                      {promo.starts_at || promo.expires_at
                        ? <>{promo.starts_at ? formatTashkentDateTime(promo.starts_at) : "…"} — {promo.expires_at ? formatTashkentDateTime(promo.expires_at) : "…"}</>
                        : t("Muddatsiz")}
                    </td>
                    <td data-label={t("Holat")}><span className={`payment-status ${stateClasses[state]}`}>{t(promoStateLabels[state])}</span></td>
                    <td className="admin-table__actions">
                      <button className={`button button--secondary button--small${promo.is_active ? " admin-danger" : ""}`} type="button" onClick={() => toggle(promo)} disabled={busy}>
                        {promo.is_active ? <PowerOff size={15} aria-hidden="true" /> : <Power size={15} aria-hidden="true" />}{t(promo.is_active ? "O‘chirish" : "Yoqish")}
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
