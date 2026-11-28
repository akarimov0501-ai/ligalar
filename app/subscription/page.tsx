import { StandaloneLanguageSwitcher } from "@/components/language-switcher";
import { getServerI18n, localizeMetadata } from "@/lib/i18n/server";
import type { Metadata } from "next";
import Link from "next/link";
import { BadgeCheck, CalendarPlus, Lock } from "lucide-react";
import { redirect } from "next/navigation";
import { Brand } from "@/components/brand";
import { PaymentOrderPanel } from "@/components/payment-order-panel";
import { SignOutButton } from "@/components/sign-out-button";
import { SubscriptionExtendButton } from "@/components/subscription-extend-button";
import { formatUzs } from "@/lib/currency";
import { formatTashkentDateTime } from "@/lib/date";
import { parsePaymentCard } from "@/lib/payment";
import { emptySubscriptionStatus, getQueuedPlanStart } from "@/lib/subscription";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { createSupabaseServerClient, getServerUser } from "@/lib/supabase/server";

const baseMetadata: Metadata = {
  title: "Obuna",
  robots: { index: false, follow: false }
};
export const dynamic = "force-dynamic";

// The organizer's subscription: status, plans and how to pay. The organizer
// opens a payment order, transfers the amount to the Ligalar.uz card and
// presses "To‘ladim"; the Ligalar.uz admin confirms it in /admin, which
// activates the subscription.
export default async function SubscriptionPage() {
  const { t, localize } = await getServerI18n();
  if (!isSupabaseConfigured) redirect("/login?error=configuration");

  const supabase = await createSupabaseServerClient();
  const user = await getServerUser(supabase);
  if (!user) redirect("/login?next=/subscription");
  if (user.is_anonymous) redirect("/dashboard");

  const { data: membership } = await supabase
    .from("organization_members")
    .select("organization_id, role, organizations(name)")
    .eq("user_id", user.id)
    .eq("status", "active")
    .order("created_at", { ascending: true })
    .order("organization_id", { ascending: true })
    .limit(1)
    .maybeSingle();
  if (!membership) redirect("/onboarding");

  const canPay = membership.role === "admin";
  const [{ data: statusRows }, { data: plans }, { data: orders }, { data: latestPaid }] = await Promise.all([
    supabase.rpc("get_subscription_status", { target_organization_id: membership.organization_id }),
    supabase.rpc("list_pricing_plans"),
    canPay
      ? supabase
          .from("payment_orders")
          .select("*")
          .eq("organization_id", membership.organization_id)
          .order("created_at", { ascending: false })
          .limit(10)
      : Promise.resolve({ data: [] }),
    // The end of the latest paid period: a plan bought now may only start after it.
    supabase
      .from("subscriptions")
      .select("expires_at")
      .eq("organization_id", membership.organization_id)
      .is("revoked_at", null)
      .order("expires_at", { ascending: false })
      .limit(1)
      .maybeSingle()
  ]);
  const status = statusRows?.[0] ?? emptySubscriptionStatus;
  const queuedStart = getQueuedPlanStart(status, latestPaid?.expires_at ?? null);
  const organizationName = (membership.organizations as { name?: string } | null)?.name ?? "";

  const statusText = status.access === "full" && status.expires_at
    ? t("Obuna faol: {0} ({1} gacha).", localize(status.plan_name ?? ""), formatTashkentDateTime(status.expires_at))
    : status.access === "read_only" && status.read_only_until
      ? t("Obuna tugagan. {0} gacha faqat ko‘rish rejimi, keyin kirish yopiladi.", formatTashkentDateTime(status.read_only_until))
      : t("Faol obuna yo‘q. Turnir yaratish uchun tarif tanlang.");

  return (
    <main className="auth-page"><StandaloneLanguageSwitcher />
      <section className="auth-card subscription-card" aria-labelledby="subscription-title">
        <Link className="login-header__brand" href="/dashboard" aria-label={t("Ligalar.uz dashboard")}><Brand /></Link>
        <div className="auth-page__heading">
          <span className="state-icon">{status.access === "full" ? <BadgeCheck size={24} aria-hidden="true" /> : <Lock size={24} aria-hidden="true" />}</span>
          <h1 id="subscription-title">{t("Obuna")}</h1>
          <p>{organizationName}</p>
        </div>
        <div className={`inline-alert${status.access === "full" ? "" : " inline-alert--error"}`} role="status"><div className="state-body"><p suppressHydrationWarning>{statusText}</p></div></div>
        {status.access === "full" && status.team_limit !== null && <p className="form-hint">{status.plan_category === "amateur"
          ? t("Limit: bir vaqtda {0} ta turnir, {1} ta jamoa va {2} ta kuzatuvchi. Turnir yakunlansa, muddat tugaguncha yangisini boshlash mumkin.", status.tournament_limit ?? 0, status.team_limit, status.staff_invite_limit ?? 0)
          : t("Limit: {0} ta turnir ({1} tasi ishlatilgan), {2} ta jamoa va {3} ta kuzatuvchi.", status.tournament_limit ?? 0, status.tournaments_used ?? 0, status.team_limit, status.staff_invite_limit ?? 0)}</p>}
        {canPay && status.extension_available && (
          <div className="inline-alert" role="status">
            <span className="state-icon"><CalendarPlus size={20} aria-hidden="true" /></span>
            <div className="state-body"><p>{t("Turnir vaqtida tugamadimi? Havaskor tarifini bir marta 2 kunga bepul uzaytirishingiz mumkin.")}</p></div>
            <div className="subscription-banner__actions"><SubscriptionExtendButton organizationId={membership.organization_id} /></div>
          </div>
        )}

        <h2>{t("Tariflar")}</h2>
        <ul className="archive-list">
          {(plans ?? []).map((plan) => (
            <li key={plan.code}>
              <div>
                <strong>{localize(plan.name)}</strong>
                <small>{t(plan.category === "amateur" ? "Bir vaqtda {0} ta turnir • {1} ta jamoa + {2} ta kuzatuvchi" : "{0} ta turnir • {1} ta jamoa + {2} ta kuzatuvchi", plan.tournament_limit, plan.team_limit, plan.staff_invite_limit)}{plan.duration_days ? ` • ${t("{0} kun", plan.duration_days)}` : ""}</small>
              </div>
              <strong>{formatUzs(plan.price_uzs, t)}</strong>
            </li>
          ))}
        </ul>
        {canPay ? (
          <PaymentOrderPanel
            organizationId={membership.organization_id}
            plans={plans ?? []}
            orders={orders ?? []}
            queuedStart={queuedStart ? { startsAt: queuedStart, teamLimit: status.team_limit } : null}
            card={parsePaymentCard(process.env.PAYMENT_CARD_NUMBER, process.env.PAYMENT_CARD_HOLDER)}
          />
        ) : (
          <p className="form-hint">{t("Obunani liga tashkilotchisi to‘laydi.")}</p>
        )}
        <div className="table-actions">
          {status.access !== "none" && <Link className="button button--secondary button--small" href="/dashboard">{t("Boshqaruv paneliga o‘tish")}</Link>}
          <SignOutButton isAnonymous={false} />
        </div>
      </section>
    </main>
  );
}

export const generateMetadata = () => localizeMetadata(baseMetadata);
