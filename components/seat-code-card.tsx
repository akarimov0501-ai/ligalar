"use client";

import { useI18n } from "@/components/locale-provider";
import { KeyRound } from "lucide-react";
import { formatInviteCode } from "@/lib/invite-code";

// The personal code of a code-only member's seat. Entering it on another
// device moves the seat there; the shared code would take a new seat instead.
export function SeatCodeCard({ code }: { code: string }) {
  const { t } = useI18n();
  const hint = t("Boshqa qurilmadan shu shaxsiy kod bilan kiring: o‘rningiz o‘sha qurilmaga ko‘chadi.");
  return (
    <div className="sidebar__season-card" title={hint}>
      <KeyRound size={15} aria-hidden="true" />
      <span>{t("Shaxsiy kod: {0}", formatInviteCode(code))}</span>
      <span className="sr-only">{hint}</span>
    </div>
  );
}
