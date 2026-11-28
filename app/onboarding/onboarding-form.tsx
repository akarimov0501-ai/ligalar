"use client";

import { useI18n } from "@/components/locale-provider";
import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { AlertCircle, Building2, CheckCircle2, Hash, Send } from "lucide-react";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";

type OnboardingFormProps = {
  configured: boolean;
  email: string;
  fullName: string;
};

type Notice = {
  type: "error" | "success" | "info";
  text: string;
} | null;

const slugPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const slugMinLength = 3;
const slugMaxLength = 63;
const nameMaxLength = 120;

function buildSlug(value: string) {
  return value
    .replace(/[\u02BB\u02BC\u2018\u2019']/g, "'")
    .toLowerCase()
    .replace(/o'/g, "o")
    .replace(/g'/g, "g")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+/, "")
    .replace(/-+$/, "")
    .slice(0, slugMaxLength)
    .replace(/-+$/, "");
}

export function OnboardingForm({ configured, email, fullName }: OnboardingFormProps) {
  const { t, localize } = useI18n();
  const router = useRouter();
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [slugEdited, setSlugEdited] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [notice, setNotice] = useState<Notice>(null);

  function redirectToDashboard() {
    router.replace("/dashboard");
    router.refresh();
  }

  function updateName(value: string) {
    setName(value);
    if (!slugEdited) {
      setSlug(buildSlug(value));
    }
    setNotice(null);
  }

  function updateSlug(value: string) {
    setSlugEdited(true);
    setSlug(value);
    setNotice(null);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const organizationName = name.trim();
    const organizationSlug = slug.trim().toLowerCase();

    if (!organizationName) {
      setNotice({ type: "error", text: "Tashkilot nomini kiriting." });
      return;
    }

    if (organizationName.length > nameMaxLength) {
      setNotice({ type: "error", text: `Tashkilot nomi ${nameMaxLength} ta belgidan oshmasligi kerak.` });
      return;
    }

    if (!organizationSlug) {
      setNotice({ type: "error", text: "Tashkilot slug'ini kiriting." });
      return;
    }

    if (organizationSlug.length < slugMinLength || organizationSlug.length > slugMaxLength) {
      setNotice({ type: "error", text: `Slug ${slugMinLength}–${slugMaxLength} ta belgidan iborat bo‘lishi kerak.` });
      return;
    }

    if (!slugPattern.test(organizationSlug)) {
      setNotice({ type: "error", text: "Slug faqat kichik harflar, raqam va ajratuvchi chiziqchadan (-) iborat bo‘lishi kerak." });
      return;
    }

    if (!configured) {
      setNotice({ type: "error", text: "Supabase environment o‘zgaruvchilari sozlanmagan." });
      return;
    }

    setIsSubmitting(true);

    try {
      const supabase = createSupabaseBrowserClient();
      const { data: userData, error: userError } = await supabase.auth.getUser();

      if (userError || !userData.user) {
        setNotice({ type: "error", text: "Sessiya muddati tugagan. Qayta kiring." });
        return;
      }

      const { data: membership, error: membershipError } = await supabase
        .from("organization_members")
        .select("organization_id")
        .eq("user_id", userData.user.id)
        .eq("status", "active")
        .limit(1)
        .maybeSingle();

      if (membershipError) {
        setNotice({ type: "error", text: "Tashkilot holatini tekshirib bo‘lmadi. Qayta urinib ko‘ring." });
        return;
      }

      if (membership) {
        setNotice({ type: "info", text: "Siz allaqachon tashkilotga a’zosiz. Boshqaruv paneli ochilmoqda..." });
        redirectToDashboard();
        return;
      }

      const { error: createError } = await supabase.rpc("create_organization", {
        organization_name: organizationName,
        organization_slug: organizationSlug
      });

      if (createError) {
        const reason = createError.message.toLowerCase();
        if (reason.includes("already_has_organization")) {
          setNotice({ type: "info", text: "Siz allaqachon tashkilotga a’zosiz. Boshqaruv paneli ochilmoqda..." });
          redirectToDashboard();
          return;
        }

        if (reason.includes("captain_cannot_be_organization_member")) {
          setNotice({ type: "error", text: "Siz jamoa sardorisiz. Sardor hisobi bilan tashkilot yaratib bo‘lmaydi — boshqa hisobdan foydalaning." });
          return;
        }

        if (reason.includes("slug")) {
          setNotice({ type: "error", text: "Bu slug allaqachon band. Boshqa slug kiriting." });
          return;
        }

        if (reason.includes("name")) {
          setNotice({ type: "error", text: "Tashkilot nomi qabul qilinmadi." });
          return;
        }

        if (reason.includes("authentication")) {
          setNotice({ type: "error", text: "Sessiya muddati tugagan. Qayta kiring." });
          return;
        }

        setNotice({ type: "error", text: "Tashkilotni yaratib bo‘lmadi. Keyinroq qayta urinib ko‘ring." });
        return;
      }

      setNotice({ type: "success", text: "Tashkilot yaratildi. Boshqaruv paneli ochilmoqda..." });
      redirectToDashboard();
    } catch {
      setNotice({ type: "error", text: "Tashkilotni yaratib bo‘lmadi. Qayta urinib ko‘ring." });
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <>
      <div className="tournament-create-intro">
        <span className="tournament-create-intro__icon"><Building2 size={20} aria-hidden="true" /></span>
        <div>
          <strong>{t("Turnir tashkiloti ma’lumotlari")}</strong>
          <p>{t("Shu tashkilot hisobingizga admin roli bilan biriktiriladi. Keyin turnir, jamoa va o‘yinlarni qo‘shasiz.")}</p>
        </div>
      </div>

      <form className="auth-form" method="post" onSubmit={handleSubmit}>
        <div className="form-field">
          <label className="form-label" htmlFor="organization-name">{t("Tashkilot nomi")}</label>
          <div className="input-shell">
            <span className="input-shell__icon"><Building2 size={19} aria-hidden="true" /></span>
            <input
              className="form-control"
              id="organization-name"
              name="organization_name"
              type="text"
              value={name}
              onChange={(event) => updateName(event.target.value)}
              placeholder={t("Masalan: Toshkent Havaskor Ligasi")}
              autoComplete="organization"
              maxLength={nameMaxLength}
              required
              disabled={isSubmitting}
            />
          </div>
          <span className="form-hint">{localize(fullName ? `${fullName} hisobingiz uchun tashkilot yaratilmoqda.` : "Hisobingiz uchun tashkilot nomini kiriting.")}</span>
        </div>

        <div className="form-field">
          <label className="form-label" htmlFor="organization-slug">{t("Slug")}</label>
          <div className="input-shell">
            <span className="input-shell__icon"><Hash size={19} aria-hidden="true" /></span>
            <input
              className="form-control"
              id="organization-slug"
              name="organization_slug"
              type="text"
              value={slug}
              onChange={(event) => updateSlug(event.target.value)}
              placeholder="toshkent-liga"
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              minLength={slugMinLength}
              maxLength={slugMaxLength}
              required
              disabled={isSubmitting}
            />
          </div>
          <span className="form-hint">{t("Faqat kichik harflar, raqam va chiziqcha (-). Nomi o‘zgarganda avtomatik yangilanadi.")}</span>
        </div>

        {email && <p className="form-hint">{t("Tashkilot ")}{email} {t(" hisobiga biriktiriladi.")}</p>}

        {notice && (
          <div className={`inline-alert${notice.type === "error" ? " inline-alert--error" : ""}`} role={notice.type === "error" ? "alert" : "status"} aria-live="polite">
            <span className="state-icon">{notice.type === "error" ? <AlertCircle size={18} aria-hidden="true" /> : <CheckCircle2 size={18} aria-hidden="true" />}</span>
            <div className="state-body"><p>{localize(notice.text)}</p></div>
          </div>
        )}

        <button className="button button--primary button--large button--full" type="submit" disabled={isSubmitting}>
          {isSubmitting ? <><span className="spinner" aria-hidden="true" /> {t(" Yaratilmoqda...")}</> : <><Send size={18} aria-hidden="true" /> {t(" Tashkilotni yaratish")}</>}
        </button>
      </form>
    </>
  );
}
