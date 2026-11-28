import { LanguageSwitcher } from "@/components/language-switcher";
import { getServerI18n, localizeMetadata } from "@/lib/i18n/server";
import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, CalendarDays, Goal, Trophy, UsersRound } from "lucide-react";
import { Brand } from "@/components/brand";
import { LegalLinks } from "@/components/legal-links";
import { homeStructuredData } from "@/lib/seo";

const baseMetadata: Metadata = {
  title: "Havaskor futbol ligalarini boshqarish",
  description: "Ligalar.uz havaskor futbol ligalari, jamoalar, o‘yinlar jadvali va natijalarini bir joyda boshqarishga yordam beradi.",
  alternates: { canonical: "/" },
  openGraph: {
    type: "website",
    url: "/",
    title: "Havaskor futbol ligalarini boshqarish | Ligalar.uz",
    description: "Liga va turnirlar, jamoalar, o‘yinlar jadvali hamda natijalarni bir joyda boshqaring."
  },
  twitter: {
    card: "summary_large_image",
    title: "Havaskor futbol ligalarini boshqarish | Ligalar.uz",
    description: "Liga va turnirlar, jamoalar, o‘yinlar jadvali hamda natijalarni bir joyda boshqaring."
  },
  robots: { index: true, follow: true }
};

const features = [
  {
    icon: Trophy,
    title: "Liga va turnirlar",
    description: "Musobaqalarni tartibli yuriting va mavsum jarayonini bitta joydan kuzating."
  },
  {
    icon: UsersRound,
    title: "Jamoalar va guruhlar",
    description: "Jamoalar haqidagi ma’lumotlarni jamlang va liga ishtirokchilarini boshqaring."
  },
  {
    icon: CalendarDays,
    title: "Jadval va natijalar",
    description: "O‘yinlar taqvimi, uchrashuvlar va natijalarni qulay ko‘rinishda kuzating."
  }
];

export default async function HomePage() {
  const { t, localize } = await getServerI18n();
  return (
    <main className="home-page">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(homeStructuredData).replace(/</g, "\\u003c") }} />
      <header className="home-header page-shell">
        <Link className="home-header__brand" href="/" aria-label={t("Ligalar.uz bosh sahifasi")}>
          <Brand />
        </Link>
        <nav className="home-nav" aria-label={t("Asosiy navigatsiya")}>
          <a href="#imkoniyatlar">{t("Imkoniyatlar")}</a>
          <a href="#loyiha-haqida">{t("Loyiha haqida")}</a>
          <Link href="/pricing">{t("Tariflar")}</Link>
        </nav>
        <div className="home-header__actions">
          <LanguageSwitcher />
          <Link className="button button--primary home-header__login" href="/login">
            {t("Kirish ")}<ArrowRight size={17} aria-hidden="true" />
          </Link>
        </div>
      </header>

      <section className="home-hero page-shell" aria-labelledby="home-title">
        <div className="home-hero__copy">
          <p className="home-eyebrow"><span aria-hidden="true" /> {t(" Havaskor futbol uchun raqamli platforma")}</p>
          <h1 id="home-title">{t("Futbol ligangizni ")}<span>{t("bir joyda boshqaring")}</span></h1>
          <p className="home-hero__description">
            {t("Ligalar.uz — liga va turnirlar, jamoalar, o‘yinlar jadvali hamda natijalarni boshqarishga mo‘ljallangan qulay platforma. ")}</p>
          <div className="home-hero__actions">
            <Link className="button button--primary button--large" href="/login">
              {t("Turnir yaratish ")}<ArrowRight size={18} aria-hidden="true" />
            </Link>
            <Link className="home-text-link" href="/pricing">{t("Tariflar va narxlar")}</Link>
          </div>
          <div className="home-hero__tags" aria-label={t("Platforma bo‘limlari")}>
            <span><Trophy size={15} aria-hidden="true" /> {t(" Ligalar")}</span>
            <span><UsersRound size={15} aria-hidden="true" /> {t(" Jamoalar")}</span>
            <span><CalendarDays size={15} aria-hidden="true" /> {t(" O‘yinlar")}</span>
          </div>
        </div>

        <div className="home-visual" aria-label={t("Liga boshqaruvi namoyishi")}>
          <div className="home-visual__glow" aria-hidden="true" />
          <div className="home-visual__top">
            <span className="home-visual__logo"><Goal size={21} aria-hidden="true" /></span>
            <span><strong>Ligalar.uz</strong><small>{t("LIGA BOSHQARUVI")}</small></span>
            <span className="home-visual__dots" aria-hidden="true">•••</span>
          </div>
          <div className="home-visual__summary">
            <span className="home-visual__summary-label">{t("Yagona boshqaruv muhiti")}</span>
            <h2>{t("Liga jarayonlari bitta joyda")}</h2>
            <div className="home-visual__summary-items">
              <span><Trophy size={17} aria-hidden="true" /> {t(" Turnirlar")}</span>
              <span><UsersRound size={17} aria-hidden="true" /> {t(" Jamoalar")}</span>
              <span><CalendarDays size={17} aria-hidden="true" /> {t(" O‘yinlar jadvali")}</span>
            </div>
          </div>
        </div>
      </section>

      <section className="home-features page-shell" id="imkoniyatlar" aria-labelledby="features-title">
        <div className="home-section-heading">
          <p className="home-eyebrow">{t("Platforma imkoniyatlari")}</p>
          <h2 id="features-title">{t("Liga boshqaruvi uchun kerakli vositalar")}</h2>
          <p>{t("Musobaqa tashkilotchilari uchun asosiy jarayonlar yagona tizimda.")}</p>
        </div>
        <div className="home-feature-grid">
          {features.map(({ icon: Icon, title, description }) => (
            <article className="home-feature-card" key={title}>
              <span className="home-feature-card__icon"><Icon size={21} aria-hidden="true" /></span>
              <h3>{localize(title)}</h3>
              <p>{localize(description)}</p>
            </article>
          ))}
        </div>
      </section>

      <section className="home-about page-shell" id="loyiha-haqida" aria-labelledby="about-title">
        <div className="home-about__mark"><Goal size={28} aria-hidden="true" /></div>
        <div>
          <p className="home-eyebrow">{t("Loyiha haqida")}</p>
          <h2 id="about-title">{t("O‘zbek futboli bir joyda")}</h2>
          <p>
            {t("Ligalar.uz havaskor futbol ligalarini raqamli boshqarish uchun yaratilgan. Maqsad — tashkilotchilarga turnir ishlarini tartibga solish, jamoalarga esa o‘yinlar va natijalarni oson kuzatish imkonini berish. ")}</p>
        </div>
        <Link className="button button--primary" href="/login">
          {t("Hoziroq boshlang ")}<ArrowRight size={17} aria-hidden="true" />
        </Link>
      </section>

      <footer className="home-footer page-shell">
        <Brand compact />
        <LegalLinks t={t} />
        <p>© {new Date().getFullYear()} {t(" Ligalar.uz · Havaskor futbol ligalarini boshqarish platformasi")}</p>
      </footer>
    </main>
  );
}

// The layout's "%s | Ligalar.uz" template skips the page of its own segment, so the
// home page spells the brand out itself.
export async function generateMetadata(): Promise<Metadata> {
  const metadata = await localizeMetadata(baseMetadata);
  return { ...metadata, title: { absolute: `${String(metadata.title)} | Ligalar.uz` } };
}
