"use client";

import { useI18n } from "@/components/locale-provider";
import { ShieldCheck } from "lucide-react";

// The logo mark sits on a white tile everywhere: the ball's white panels are see-through.
function BrandMark() {
  // eslint-disable-next-line @next/next/no-img-element -- a small static logo; next/image adds nothing here
  return <img className="brand-mark__image" src="/brand/ligalar-mark.png" alt="" width={256} height={256} decoding="async" />;
}

type BrandProps = {
  tone?: "light" | "dark" | "inverse";
  compact?: boolean;
};

export function Brand({ tone = "light", compact = false }: BrandProps) {
  const { t } = useI18n();
  if (tone === "inverse") {
    return (
      <div className="login-brand">
        <span className="login-brand__mark" aria-hidden="true">
          <BrandMark />
        </span>
        <span>
          <span className="login-brand__name">Ligalar.uz</span>
          {!compact && <span className="login-brand__kicker">{t("O‘zbek futboli bir joyda")}</span>}
        </span>
        {!compact && <ShieldCheck size={16} aria-hidden="true" className="brand-shield" />}
      </div>
    );
  }

  if (tone === "dark") {
    return (
      <div className="sidebar__brand">
        <span className="sidebar__logo" aria-hidden="true">
          <BrandMark />
        </span>
        <span>
          <span className="sidebar__brand-name">Ligalar.uz</span>
          {!compact && <span className="sidebar__brand-caption">{t("Boshqaruv markazi")}</span>}
        </span>
      </div>
    );
  }

  return (
    <div className="brand">
      <span className="brand-mark" aria-hidden="true">
        <BrandMark />
      </span>
      <span>
        <span className="brand-name">Ligalar.uz</span>
        {!compact && <span className="brand-caption">{t("Turnirlarni boshqarish")}</span>}
      </span>
    </div>
  );
}
