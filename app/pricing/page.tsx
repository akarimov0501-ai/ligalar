import { LanguageSwitcher } from "@/components/language-switcher";
import { getServerI18n, localizeMetadata } from "@/lib/i18n/server";
import { formatUzs } from "@/lib/currency";
import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, Building2, Check, Clock3, Download, ShieldCheck, Sparkles, Trophy } from "lucide-react";
import { Brand } from "@/components/brand";
import { LegalLinks } from "@/components/legal-links";
import { PricingCalculator } from "@/components/pricing-calculator";
import { planHeadline, splitPlansByCategory, viewerSeatLimit } from "@/lib/pricing-plans";
import { loadPublicPricingPlans } from "@/lib/pricing-plans-server";
import styles from "./pricing.module.css";

const baseMetadata: Metadata = {
  title: "Tariflar",
  description: "Ligalar.uz tariflari: barcha asosiy imkoniyatlar har bir tarifda ochiq, tariflar muddat, turnirlar va jamoalar soni bilan farq qiladi.",
  alternates: { canonical: "/pricing" },
  openGraph: {
    type: "website",
    url: "/pricing",
    title: "Tariflar | Ligalar.uz",
    description: "Havaskor futbol turnirlari uchun muddat va turnirlar soniga mos Ligalar.uz tariflarini tanlang."
  },
  twitter: {
    card: "summary_large_image",
    title: "Tariflar | Ligalar.uz",
    description: "Havaskor futbol turnirlari uchun muddat va turnirlar soniga mos Ligalar.uz tariflarini tanlang."
  },
  robots: { index: true, follow: true }
};


const includedFeatures = [
  "Turnir yaratish va boshqarish",
  "Jamoalarni qo‘shish va guruhlarni boshqarish",
  "O‘yin natijalarini kiritish",
  "Avtomatik guruh jadvali",
  "Pley-off va bracket",
  "Guruh jadvali va natijalar",
  "O‘yin va jadvalni PNG formatida yuklab olish",
  "Ligalar.uz’ning boshqa asosiy imkoniyatlari"
];

export default async function PricingPage() {
  const [{ t, localize, locale }, plans] = await Promise.all([getServerI18n(), loadPublicPricingPlans()]);
  // Prices and limits come from public.pricing_plans, the same rows orders are charged by.
  const { amateur: amateurPlans, stadium: stadiumPlans } = splitPlansByCategory(plans);
  const viewerLimit = viewerSeatLimit(plans);
  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <div className={styles.headerInner}>
          <Link className={styles.brand} href="/login" aria-label="Ligalar.uz">
            <Brand />
          </Link>
          <div className={styles.headerActions}>
            <LanguageSwitcher />
            <Link className={styles.secondaryButton} href="/login">{t("Tizimga kirish")}</Link>
            <Link className={styles.primaryButton} href="/login">
              {t("Boshlash ")}<ArrowRight size={16} aria-hidden="true" />
            </Link>
          </div>
        </div>
      </header>

      <main>
        <section className={styles.hero}>
          <div className={styles.heroGlow} aria-hidden="true" />
          <div className={styles.container}>
            <div className={styles.heroContent}>
              <span className={styles.eyebrow}><Sparkles size={15} aria-hidden="true" /> {t(" Tariflar")}</span>
              <h1>{t("Barcha asosiy imkoniyatlar barcha tariflarda ochiq.")}</h1>
              <p>
                {t("Ligalar.uz’da funksiyalarni tariflarga bo‘lmaymiz: turnir boshqaruvi, natijalar, guruh jadvali, pley-off va PNG eksport har bir tarifda mavjud. Tariflar muddat, turnirlar va jamoalar soni bilan farq qiladi. ")}</p>
              <div className={styles.heroChips} aria-label={t("Barcha tariflarda mavjud imkoniyatlar")}>
                <span><Trophy size={16} aria-hidden="true" /> {t(" Turnir boshqaruvi")}</span>
                <span><ShieldCheck size={16} aria-hidden="true" /> {t(" Pley-off va bracket")}</span>
                <span><Download size={16} aria-hidden="true" /> {t(" PNG eksport")}</span>
              </div>
            </div>
          </div>
        </section>

        <section className={styles.pricingSection} aria-labelledby="pricing-heading">
          <div className={styles.container}>
            <div className={styles.sectionHeading}>
              <span className={styles.sectionLabel}>{t("Sizga mos rejani tanlang")}</span>
              <h2 id="pricing-heading">{t("Muddat va hajm bo‘yicha to‘laysiz")}</h2>
              <p>{t("Funksiyalarni emas, turniringizga kerak bo‘lgan muddat, turnirlar va jamoalar sonini tanlaysiz.")}</p>
            </div>

            <div className={styles.planGrid}>
              <article className={[styles.planCard, styles.planCardFeatured].join(" ")}>
                <div className={styles.planHeader}>
                  <span className={styles.planIcon}><Clock3 size={22} aria-hidden="true" /></span>
                  <div>
                    <p className={styles.planKicker}>{t("Bir martalik va mavsumiy turnirlar")}</p>
                    <h3>{t("Havaskor")}</h3>
                  </div>
                </div>
                <p className={styles.planDescription}>
                  {t("Muddat bo‘yicha to‘laysiz: turnir yakunlansa, muddat tugaguncha yangisini boshlash mumkin. ")}</p>

                <div className={styles.amateurOptions}>
                  {amateurPlans.map((plan) => (
                    <div className={styles.priceOption} key={plan.code}>
                      <div>
                        <strong>{localize(planHeadline(plan))}</strong>
                        <span>{t("Bir vaqtda {0} ta turnir", plan.tournament_limit)}</span>
                        <span>{t("{0} tagacha jamoa · {1} ta kuzatuvchi", plan.team_limit, viewerLimit)}</span>
                      </div>
                      <b>{formatUzs(plan.price_uzs, t)}</b>
                    </div>
                  ))}
                </div>

                <div className={styles.extensionNote}>
                  <span className={styles.extensionIcon}><Clock3 size={17} aria-hidden="true" /></span>
                  <p>
                    {t("Turnir kutilmagan sabablar tufayli rejalashtirilgan vaqtda yakunlanmasa, Havaskor tarifida ")}<strong> {t(" bir marta qo‘shimcha 2 kunlik uzaytirish")}</strong>{locale === "ru" ? "." : t(" beriladi. ")}</p>
                </div>

                <Link className={styles.cardButton} href="/login">
                  {t("Havaskor bilan boshlash ")}<ArrowRight size={16} aria-hidden="true" />
                </Link>
              </article>

              <article className={styles.planCard}>
                <div className={styles.planHeader}>
                  <span className={styles.planIcon}><Building2 size={22} aria-hidden="true" /></span>
                  <div>
                    <p className={styles.planKicker}>{t("Muntazam tashkilotchilar uchun")}</p>
                    <h3>{t("Stadion")}</h3>
                  </div>
                </div>
                <p className={styles.planDescription}>
                  {t("Stadionlar, futbol markazlari va muntazam ravishda ko‘p turnir o‘tkazadigan tashkilotchilar uchun. ")}</p>

                <div className={styles.stadiumOptions}>
                  {stadiumPlans.map((plan) => (
                    <div className={styles.stadiumOption} key={plan.code}>
                      <div>
                        <span>{t("Turnir paketi")}</span>
                        <strong>{localize(planHeadline(plan))}</strong>
                        <span>{t("{0} tagacha jamoa · {1} ta kuzatuvchi", plan.team_limit, viewerLimit)}</span>
                      </div>
                      <b>{formatUzs(plan.price_uzs, t)}</b>
                    </div>
                  ))}
                </div>

                <div className={styles.stadiumCopy}>
                  <Check size={18} aria-hidden="true" />
                  <p>
                    {t("Barcha asosiy imkoniyatlar ochiq. Bir nechta turnirni har safar alohida tarif sotib olmasdan boshqarish mumkin. ")}</p>
                </div>

                <Link className={styles.cardButtonSecondary} href="/login">
                  {t("Stadion tarifini tanlash ")}<ArrowRight size={16} aria-hidden="true" />
                </Link>
              </article>
            </div>

            <PricingCalculator plans={plans} />
          </div>
        </section>

        <section className={styles.featuresSection} aria-labelledby="included-heading">
          <div className={styles.container}>
            <div className={styles.featuresPanel}>
              <div className={styles.featuresIntro}>
                <span className={styles.sectionLabel}>{t("Barcha tariflarda")}</span>
                <h2 id="included-heading">{t("Turnirni yuritish uchun kerak bo‘lgan asosiy vositalar tayyor")}</h2>
                <p>
                  {t("Tarif o‘zgarganda funksiyalar yo‘qolmaydi. Faqat muddat, turnirlar va jamoalar soni o‘zgaradi. ")}</p>
              </div>
              <ul className={styles.featureList}>
                {includedFeatures.map((feature) => (
                  <li key={feature}>
                    <span><Check size={15} aria-hidden="true" /></span>
                    {localize(feature)}
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </section>

        <section className={styles.ctaSection}>
          <div className={styles.container}>
            <div className={styles.ctaCard}>
              <div>
                <span className={styles.sectionLabel}>{t("Ligalar.uz bilan boshlang")}</span>
                <h2>{t("Turniringiz hajmiga mos tarifni tanlang.")}</h2>
                <p>{t("Barcha asosiy funksiyalar har bir tarifda ochiq. Jamoalar soni har bir tarif yonida ko‘rsatilgan.")}</p>
              </div>
              <Link className={styles.ctaButton} href="/login">
                {t("Tizimga kirish ")}<ArrowRight size={17} aria-hidden="true" />
              </Link>
            </div>
          </div>
        </section>
      </main>

      <footer className={styles.footer}>
        <div className={styles.footerInner}>
          <Brand />
          <LegalLinks t={t} />
          <p>© {new Date().getFullYear()} {t(" Ligalar.uz · Havaskor futbol turnirlarini boshqarish platformasi")}</p>
        </div>
      </footer>
    </div>
  );
}

export const generateMetadata = () => localizeMetadata(baseMetadata);
