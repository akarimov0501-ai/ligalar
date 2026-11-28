"use client";

import { useI18n } from "@/components/locale-provider";
import { useConfirm } from "@/components/confirm-dialog";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { CalendarPlus } from "lucide-react";
import { describeAccessError } from "@/lib/subscription";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";

type SubscriptionExtendButtonProps = {
  organizationId: string;
};

// The one-time 2-day extension of an amateur plan (public.extend_subscription).
// Rendered only while get_subscription_status reports extension_available.
export function SubscriptionExtendButton({ organizationId }: SubscriptionExtendButtonProps) {
  const { t, localize } = useI18n();
  const confirm = useConfirm();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function extend() {
    if (!(await confirm({ message: t("Obuna 2 kunga bepul uzaytiriladi. Bu imkoniyat har bir Havaskor obunasida faqat bir marta beriladi. Davom etilsinmi?"), confirmLabel: t("Uzaytirish") }))) return;
    setBusy(true);
    setError(null);
    try {
      const { error: rpcError } = await createSupabaseBrowserClient().rpc("extend_subscription", { target_organization_id: organizationId });
      if (rpcError) {
        setError(describeAccessError(rpcError.message) ?? "Obunani uzaytirib bo‘lmadi. Qayta urinib ko‘ring.");
        return;
      }
      router.refresh();
    } catch {
      setError("Tizimga ulanib bo‘lmadi. Keyinroq qayta urinib ko‘ring.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <button className="button button--secondary button--small" type="button" onClick={extend} disabled={busy}>
        <CalendarPlus size={16} aria-hidden="true" /> {t(" 2 kunga uzaytirish")}
      </button>
      {error && <p className="subscription-extend__error" role="alert">{localize(error)}</p>}
    </>
  );
}
