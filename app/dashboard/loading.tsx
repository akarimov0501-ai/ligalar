import { getServerI18n } from "@/lib/i18n/server";
import { WorkspaceSkeleton } from "@/components/workspace-skeleton";

export default async function DashboardLoading() {
  const { t } = await getServerI18n();
  return <WorkspaceSkeleton label={t("Boshqaruv paneli yuklanmoqda...")} />;
}
