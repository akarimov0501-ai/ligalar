"use client";

import { useI18n } from "@/components/locale-provider";
import { useConfirm } from "@/components/confirm-dialog";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { LogOut } from "lucide-react";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { getCodeSignOutWarning, signOutAndReleaseSeats, type SeatCode } from "@/lib/sign-out";

// Code-only sessions have no password: warn how to come back, then hand the seat back.
export function SignOutButton({ isAnonymous, seat }: { isAnonymous: boolean; seat?: SeatCode }) {
  const { t } = useI18n();
  const confirm = useConfirm();
  const router = useRouter();
  const [isBusy, setIsBusy] = useState(false);

  async function signOut() {
    if (isAnonymous && !(await confirm({ message: t(...getCodeSignOutWarning(seat)), confirmLabel: t("Chiqish") }))) return;
    setIsBusy(true);
    try {
      await signOutAndReleaseSeats(createSupabaseBrowserClient(), isAnonymous);
    } finally {
      router.replace("/login");
      router.refresh();
    }
  }

  return <button className="button button--ghost button--small" type="button" onClick={signOut} disabled={isBusy}><LogOut size={15} aria-hidden="true" /> {t(" Chiqish")}</button>;
}
