"use client";

import { useState, type FormEvent } from "react";
import { DateEcho } from "@/components/date-echo";
import { useI18n } from "@/components/locale-provider";
import { ManagerActions, ManagerModal } from "@/components/manager/manager-modal";
import { tournamentStatusLabels } from "@/components/manager/tournament-status-steps";
import type { TournamentDraft } from "@/components/manager/types";
import type { Tournament } from "@/lib/supabase/types";

// Mirrors guard_tournament_lifecycle: draft -> active -> completed, never backwards.
const allowedStatusTransitions: Record<Tournament["status"], Tournament["status"][]> = {
  // A draft is started with “Turnirni boshlash”, which checks the teams first.
  draft: ["draft"],
  active: ["active", "completed"],
  completed: ["completed"]
};

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

// The start stage stays editable until the schedule or the bracket exists (guard_tournament_start_stage_change).
export function TournamentModal({ tournament, startStageLocked, isSaving, error, onEdit, onClose, onSubmit }: { tournament: Tournament | null; startStageLocked: boolean; isSaving: boolean; error: string | null; onEdit: () => void; onClose: () => void; onSubmit: (values: TournamentDraft) => Promise<void> }) {
  const { t, localize } = useI18n();
  const [values, setValues] = useState<TournamentDraft>({ name: tournament?.name ?? "", season: tournament?.season ?? "", startDate: tournament?.start_date ?? "", endDate: tournament?.end_date ?? "", status: tournament?.status ?? "draft", startStage: tournament?.start_stage ?? "group" });
  const [validationError, setValidationError] = useState<string | null>(null);

  if (!tournament) return null;

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const name = values.name.trim();
    const season = values.season.trim();
    if (!name || !season || !values.startDate || !values.endDate) {
      setValidationError("Turnir nomi, mavsum va sanalar to‘ldirilishi shart.");
      return;
    }
    if (!DATE_PATTERN.test(values.startDate) || !DATE_PATTERN.test(values.endDate)) {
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

  const displayedError = validationError ?? error;
  const allowedStatuses = allowedStatusTransitions[tournament.status];
  return <ManagerModal title={t("Turnirni tahrirlash")} onClose={onClose}><form className="manager-form" onSubmit={handleSubmit} onChange={() => { setValidationError(null); onEdit(); }}><div className="form-field"><label className="form-label" htmlFor="edit-tournament-name">{t("Turnir nomi")}</label><input className="form-control" id="edit-tournament-name" value={values.name} onChange={(event) => setValues((current) => ({ ...current, name: event.target.value }))} maxLength={160} required disabled={isSaving} /></div><div className="manager-form__row"><div className="form-field"><label className="form-label" htmlFor="edit-tournament-season">{t("Mavsum")}</label><input className="form-control" id="edit-tournament-season" value={values.season} onChange={(event) => setValues((current) => ({ ...current, season: event.target.value }))} maxLength={80} required disabled={isSaving} /></div><div className="form-field"><label className="form-label" htmlFor="edit-tournament-status">{t("Holat")}</label><select className="form-control" id="edit-tournament-status" value={values.status} onChange={(event) => setValues((current) => ({ ...current, status: event.target.value as Tournament["status"] }))} disabled={isSaving || allowedStatuses.length < 2}>{allowedStatuses.map((status) => <option value={status} key={status}>{localize(tournamentStatusLabels[status])}</option>)}</select>{tournament.status === "completed" && <p className="form-hint">{t("Yakunlangan turnirni qayta faol qilib bo‘lmaydi.")}</p>}{tournament.status === "draft" && <p className="form-hint">{t("Turnir “Turnirni boshlash” tugmasi bilan boshlanadi.")}</p>}</div></div><div className="manager-form__row"><div className="form-field"><label className="form-label" htmlFor="edit-tournament-start">{t("Boshlanish")}</label><input className="form-control" id="edit-tournament-start" type="date" max="9999-12-31" value={values.startDate} onChange={(event) => setValues((current) => ({ ...current, startDate: event.target.value }))} required disabled={isSaving} /><DateEcho value={values.startDate} /></div><div className="form-field"><label className="form-label" htmlFor="edit-tournament-end">{t("Tugash")}</label><input className="form-control" id="edit-tournament-end" type="date" min={values.startDate || undefined} max="9999-12-31" value={values.endDate} onChange={(event) => setValues((current) => ({ ...current, endDate: event.target.value }))} required disabled={isSaving} /><DateEcho value={values.endDate} /></div></div><div className="form-field"><label className="form-label" htmlFor="edit-tournament-start-stage">{t("Turnir qayerdan boshlanadi")}</label><select className="form-control" id="edit-tournament-start-stage" value={values.startStage} onChange={(event) => setValues((current) => ({ ...current, startStage: event.target.value as Tournament["start_stage"] }))} disabled={isSaving || startStageLocked}><option value="group">{t("Guruh bosqichidan")}</option><option value="playoff">{t("Pley-offdan")}</option></select>{startStageLocked && <p className="form-hint">{t("O‘yin jadvali yoki pley-off tuzilgan, boshlanish bosqichini o‘zgartirib bo‘lmaydi.")}</p>}</div>{displayedError && <div className="manager-form__error" role="alert">{localize(displayedError)}</div>}<ManagerActions isSaving={isSaving} onClose={onClose} submitLabel={t("Turnirni saqlash")} /></form></ManagerModal>;
}
