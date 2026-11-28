import { getServerI18n } from "@/lib/i18n/server";
import { WorkspaceSkeleton } from "@/components/workspace-skeleton";

export default async function ManageLoading() {
  const { t } = await getServerI18n();
  return <WorkspaceSkeleton label={t("Turnir ma’lumotlari yuklanmoqda...")} />;
}
