import { getServerI18n } from "@/lib/i18n/server";
export default async function OnboardingLoading() {
  const { t } = await getServerI18n();
  return (
    <main className="config-page">
      <section className="loading-state" aria-busy="true" aria-live="polite">
        <span className="loading-state__spinner" aria-hidden="true" />
        <h1 className="loading-state__title">{t("Tashkilot holati tekshirilmoqda...")}</h1>
        <p className="loading-state__description">{t("Hisobingizga biriktirilgan liga ma’lumotlari yuklanmoqda.")}</p>
      </section>
    </main>
  );
}
