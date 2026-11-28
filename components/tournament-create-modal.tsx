"use client";

import { DateEcho } from "@/components/date-echo";
import { useI18n } from "@/components/locale-provider";
import { useEffect, useState, type FormEvent } from "react";
import { AlertCircle, CalendarDays, Save, Trophy, X } from "lucide-react";
import { ARCHIVE_RETENTION_DAYS } from "@/lib/tournament-archive";
import type { TeamEntryMode, TournamentStartStage } from "@/lib/supabase/types";

export type TournamentDraft = {
  name: string;
  season: string;
  startDate: string;
  endDate: string;
  teamEntryMode: TeamEntryMode;
  startStage: TournamentStartStage;
};

type TournamentCreateModalProps = {
  preview: boolean;
  // Amateur plans archive the league's completed tournaments on creation.
  archivesFinished?: boolean;
  serverError: string | null;
  isSubmitting: boolean;
  onClose: () => void;
  onClearError: () => void;
  onSubmit: (values: TournamentDraft) => Promise<void>;
};

const initialValues: TournamentDraft = {
  name: "",
  season: String(new Date().getFullYear()),
  startDate: "",
  endDate: "",
  teamEntryMode: "organizer",
  startStage: "group"
};

export function TournamentCreateModal({ preview, archivesFinished = false, serverError, isSubmitting, onClose, onClearError, onSubmit }: TournamentCreateModalProps) {
  const { t, localize } = useI18n();
  const [values, setValues] = useState<TournamentDraft>(initialValues);
  const [validationError, setValidationError] = useState<string | null>(null);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape" && !isSubmitting) {
        onClose();
      }
    }

    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [isSubmitting, onClose]);

  function updateValue<Key extends keyof TournamentDraft>(key: Key, value: TournamentDraft[Key]) {
    setValues((current) => ({ ...current, [key]: value }));
    setValidationError(null);
    onClearError();
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const name = values.name.trim();
    const season = values.season.trim();

    if (!name || !season || !values.startDate || !values.endDate) {
      setValidationError("Turnir nomi, mavsum va sanalar to‘ldirilishi shart.");
      return;
    }

    if (![values.startDate, values.endDate].every((date) => /^\d{4}-\d{2}-\d{2}$/.test(date))) {
      setValidationError("Sanani to‘g‘ri kiriting: yil 4 xonali bo‘lsin.");
      return;
    }

    if (values.endDate < values.startDate) {
      setValidationError("Tugash sanasi boshlanish sanasidan oldin bo‘lmasligi kerak.");
      return;
    }

    setValidationError(null);
    await onSubmit({ ...values, name, season });
  }

  const displayedError = validationError ?? serverError;

  return (
    <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !isSubmitting) onClose(); }}>
      <section className="modal-card tournament-create-modal" role="dialog" aria-modal="true" aria-labelledby="tournament-create-title">
        <div className="modal-header">
          <h2 id="tournament-create-title">{t("Yangi turnir yaratish")}</h2>
          <button className="icon-button" type="button" onClick={onClose} aria-label={t("Yopish")} disabled={isSubmitting}><X size={19} aria-hidden="true" /></button>
        </div>

        <div className="tournament-create-intro">
          <span className="tournament-create-intro__icon"><Trophy size={20} aria-hidden="true" /></span>
          <div><strong>{t("Turnir ma’lumotlarini kiriting")}</strong><p>{t("Turnir nomi, mavsumi va sanalarini belgilang. Jamoalar va o‘yinlarni keyin qo‘shishingiz mumkin.")}</p></div>
        </div>

        <form className="tournament-create-form" onSubmit={handleSubmit}>
          <div className="form-field">
            <label className="form-label" htmlFor="tournament-name">{t("Turnir nomi")}</label>
            <input className="form-control" id="tournament-name" value={values.name} onChange={(event) => updateValue("name", event.target.value)} placeholder={t("Masalan: Toshkent IT Cup 2026")} maxLength={160} autoComplete="off" required disabled={isSubmitting} />
            <span className="form-hint">{t("Jamoalar va o‘yinlar shu nom orqali bog‘lanadi.")}</span>
          </div>

          <div className="form-field">
            <label className="form-label" htmlFor="tournament-season">{t("Mavsum")}</label>
            <input className="form-control" id="tournament-season" value={values.season} onChange={(event) => updateValue("season", event.target.value)} placeholder={t("Masalan: 2026")} maxLength={80} autoComplete="off" required disabled={isSubmitting} />
          </div>

          <div className="tournament-date-grid">
            <div className="form-field">
              <label className="form-label" htmlFor="tournament-start-date"><CalendarDays size={15} aria-hidden="true" /> {t(" Boshlanish sanasi")}</label>
              <input className="form-control" id="tournament-start-date" type="date" max="9999-12-31" value={values.startDate} onChange={(event) => updateValue("startDate", event.target.value)} required disabled={isSubmitting} />
              <DateEcho value={values.startDate} />
            </div>
            <div className="form-field">
              <label className="form-label" htmlFor="tournament-end-date"><CalendarDays size={15} aria-hidden="true" /> {t(" Tugash sanasi")}</label>
              <input className="form-control" id="tournament-end-date" type="date" min={values.startDate || undefined} max="9999-12-31" value={values.endDate} onChange={(event) => updateValue("endDate", event.target.value)} required disabled={isSubmitting} />
              <DateEcho value={values.endDate} />
            </div>
          </div>

          <fieldset className="tournament-status-fieldset">
            <legend>{t("Turnir qayerdan boshlanadi")}</legend>
            <div className="tournament-status-options">
              <label className={`tournament-status-option${values.startStage === "group" ? " is-selected" : ""}`}>
                <input type="radio" name="tournament-start-stage" value="group" checked={values.startStage === "group"} onChange={() => updateValue("startStage", "group")} disabled={isSubmitting} />
                <span><strong>{t("Guruh bosqichidan")}</strong><small>{t("Qur’a guruhlarni tuzadi, keyin xohlasangiz pley-off")}</small></span>
              </label>
              <label className={`tournament-status-option${values.startStage === "playoff" ? " is-selected" : ""}`}>
                <input type="radio" name="tournament-start-stage" value="playoff" checked={values.startStage === "playoff"} onChange={() => updateValue("startStage", "playoff")} disabled={isSubmitting} />
                <span><strong>{t("Pley-offdan")}</strong><small>{t("Kubok: jamoalar darhol chiqib ketish juftliklariga bo‘linadi")}</small></span>
              </label>
            </div>
          </fieldset>


          <p className="form-hint">{t("Turnir yaratilgach ikkita kod beriladi: sardorlar kodi (har sardor jamoasini o‘zi tuzadi) va kuzatuvchilar kodi (faqat ko‘rish). Sardorlar jamoani turnir boshlanguncha tuzadi.")}</p>

          {archivesFinished && <p className="form-hint">{t("Yangi turnir yaratilganda yakunlangan turnirlar arxivga o‘tadi va {0} kundan keyin o‘chiriladi. Kerak bo‘lsa, avval ularning Excel faylini yuklab oling.", ARCHIVE_RETENTION_DAYS)}</p>}

          {preview && <p className="tournament-preview-hint">{t("Preview rejimida turnir faqat ushbu ekranda namoyon bo‘ladi va Supabase’ga yozilmaydi.")}</p>}
          {displayedError && <div className="tournament-form-error" role="alert"><AlertCircle size={17} aria-hidden="true" /><span>{localize(displayedError)}</span></div>}

          <div className="modal-actions tournament-create-actions">
            <button className="button button--secondary" type="button" onClick={onClose} disabled={isSubmitting}>{t("Bekor qilish")}</button>
            <button className="button button--primary" type="submit" disabled={isSubmitting}><Save size={16} aria-hidden="true" /> {localize(isSubmitting ? "Saqlanmoqda..." : preview ? "Preview’da yaratish" : "Turnirni yaratish")}</button>
          </div>
        </form>
      </section>
    </div>
  );
}
