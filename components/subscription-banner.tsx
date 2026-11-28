"use client";

import { useI18n } from "@/components/locale-provider";
import Link from "next/link";
import { AlertTriangle, BadgeCheck } from "lucide-react";
import { SubscriptionExtendButton } from "@/components/subscription-extend-button";
import { formatTashkentDateTime } from "@/lib/date";
import { daysUntil, isSequentialPlan, tournamentLimitReached } from "@/lib/subscription";
import type { SubscriptionStatus } from "@/lib/supabase/types";

type SubscriptionBannerProps = {
  subscription: SubscriptionStatus;
  isOrganizer: boolean;
  organizationId: string | null;
};

// Shown on the workspace pages: read-only window, missing subscription, a
// stadium package whose tournaments are used up, or one that ends within 3 days.
// (An amateur plan's open tournament fills its slot by design: no banner.)
// In an amateur plan's last day and read-only window the organizer can also
// extend it once by 2 days.
export function SubscriptionBanner({ subscription, isOrganizer, organizationId }: SubscriptionBannerProps) {
  const { t } = useI18n();
  const extendFor = isOrganizer && subscription.extension_available ? organizationId : null;
  const actions = isOrganizer ? (
    <div className="subscription-banner__actions">
      {extendFor && <SubscriptionExtendButton organizationId={extendFor} />}
      <Link className="button button--primary button--small" href="/subscription">{t("Obunani boshqarish")}</Link>
    </div>
  ) : null;
  const extensionHint = extendFor ? ` ${t("Turnir vaqtida tugamasa, obunani bir marta 2 kunga bepul uzaytirishingiz mumkin.")}` : "";

  if (subscription.access === "full") {
    if (isOrganizer && !isSequentialPlan(subscription) && tournamentLimitReached(subscription)) {
      return (
        <div className="inline-alert dashboard-alert" role="status">
          <span className="state-icon"><AlertTriangle size={18} aria-hidden="true" /></span>
          <div className="state-body"><p>{t("Tarifdagi turnirlar limiti tugadi: {0}/{1}. Yangi tarif to‘lovi tasdiqlangach darhol boshlanadi.", subscription.tournaments_used ?? 0, subscription.tournament_limit ?? 0)}{extensionHint}</p></div>
          {actions}
        </div>
      );
    }
    const left = daysUntil(subscription.expires_at);
    if (!isOrganizer || !subscription.expires_at || left > 3) return null;
    return (
      <div className="inline-alert dashboard-alert" role="status">
        <span className="state-icon"><BadgeCheck size={18} aria-hidden="true" /></span>
        <div className="state-body"><p suppressHydrationWarning>{t("Obuna {0} da tugaydi. Uzluksiz ishlash uchun oldindan yangilang.", formatTashkentDateTime(subscription.expires_at))}{extensionHint}</p></div>
        {actions}
      </div>
    );
  }

  const text = subscription.access === "read_only" && subscription.read_only_until
    ? t("Obuna muddati tugadi. {0} gacha faqat ko‘rish rejimi: o‘zgartirish kiritib bo‘lmaydi.", formatTashkentDateTime(subscription.read_only_until))
    : t("Faol obuna yo‘q. Turnir yaratish va o‘zgartirish uchun obuna kerak.");

  return (
    <div className="inline-alert inline-alert--error dashboard-alert" role="alert">
      <span className="state-icon"><AlertTriangle size={18} aria-hidden="true" /></span>
      <div className="state-body"><p suppressHydrationWarning>{text}{extensionHint}</p></div>
      {actions}
    </div>
  );
}
