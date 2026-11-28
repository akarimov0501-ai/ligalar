import type { Metadata, Viewport } from "next";
import { Plus_Jakarta_Sans } from "next/font/google";
import { getServerI18n, localizeMetadata } from "@/lib/i18n/server";
import { SITE_NAME, SITE_URL } from "@/lib/seo";
import { LocaleProvider } from "@/components/locale-provider";
import { ConfirmProvider } from "@/components/confirm-dialog";
import { PwaRegister } from "@/components/pwa-register";
import "./styles/base.css";
import "./styles/components.css";
import "./styles/login.css";
import "./styles/home.css";
import "./styles/dashboard.css";
import "./styles/dashboard-polish.css";
import "./styles/mobile-nav.css";
import "./styles/bracket.css";
import "./styles/page-common.css";
import "./styles/schedule.css";
import "./styles/modals.css";
import "./styles/manage.css";
import "./styles/admin.css";
import "./styles/responsive-secondary.css";
import "./styles/share.css";
import "./styles/legal.css";
import "./styles/brand-and-home.css";
import "./styles/layout-fixes.css";
import "./styles/locale.css";

const plusJakartaSans = Plus_Jakarta_Sans({
  subsets: ["latin"],
  display: "swap",
  variable: "--font-plus-jakarta"
});

const baseMetadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: {
    default: "Ligalar.uz",
    template: "%s | Ligalar.uz"
  },
  description: "Havaskor futbol ligalarini raqamli boshqarish tizimi",
  applicationName: SITE_NAME,
  openGraph: {
    title: "Ligalar.uz",
    description: "Havaskor futbol ligalarini raqamli boshqarish tizimi"
  },
  twitter: {
    card: "summary_large_image",
    title: "Ligalar.uz",
    description: "Havaskor futbol ligalarini raqamli boshqarish tizimi"
  },
  robots: {
    index: true,
    follow: true
  }
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  colorScheme: "light",
  themeColor: "#166534"
};

export const generateMetadata = () => localizeMetadata(baseMetadata);

export default async function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const { locale } = await getServerI18n();
  return (
    <html lang={locale} className={plusJakartaSans.variable}>
      <body><LocaleProvider initialLocale={locale}><ConfirmProvider>{children}</ConfirmProvider><PwaRegister /></LocaleProvider></body>
    </html>
  );
}
