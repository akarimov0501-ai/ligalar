import { getServerI18n } from "@/lib/i18n/server";
import Link from "next/link";
import { ArrowLeft, Goal } from "lucide-react";

export default async function NotFound() {
  const { t } = await getServerI18n();
  return (
    <main className="config-page">
      <section className="empty-state">
        <span className="empty-state__icon"><Goal size={28} aria-hidden="true" /></span>
        <h1 className="empty-state__title">{t("Sahifa topilmadi")}</h1>
        <p className="empty-state__description">{t("Manzil noto‘g‘ri yoki sahifa ko‘chirilgan bo‘lishi mumkin.")}</p>
        <div className="empty-state__actions"><Link className="button button--primary" href="/"><ArrowLeft size={17} aria-hidden="true" /> {t(" Bosh sahifaga qaytish")}</Link></div>
      </section>
    </main>
  );
}
