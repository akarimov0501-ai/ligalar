import { getServerI18n } from "@/lib/i18n/server";
import { Lock } from "lucide-react";
import { SignOutButton } from "@/components/sign-out-button";
import { StateScreen } from "@/components/state-screen";

// Members other than the organizer see this once the read-only window is over.
export async function SubscriptionClosedState() {
  const { t } = await getServerI18n();
  return <StateScreen tone="config" icon={<Lock size={28} aria-hidden="true" />} title={t("Obuna tugagan")} description={t("Turnir tashkilotchisining obunasi tugagan. Ma’lumotlar saqlangan va obuna yangilangach yana ochiladi.")} actions={<SignOutButton isAnonymous />} />;
}
