"use client";

import { useState, type FormEvent } from "react";
import { CalendarDays, MapPin } from "lucide-react";
import { DateEcho } from "@/components/date-echo";
import { useI18n } from "@/components/locale-provider";
import { ManagerActions, ManagerModal } from "@/components/manager/manager-modal";
import type { MatchDraft } from "@/components/manager/types";
import { MAX_GROUP_ROUND, bracketStageLabels, bracketStageRound } from "@/lib/bracket";
import { formatDateOnly, isKickoffWithinTournament, isoToTashkentDateTimeInput, tashkentDateTimeInputToIso, tournamentKickoffBounds } from "@/lib/date";
import type { BracketNodeRow, MatchRow, TeamRow } from "@/lib/supabase/types";

export function MatchModal({ match, bracketNode, teams, startDate, endDate, suggestedKickoff, isSaving, error, onEdit, onClose, onSubmit }: { match?: MatchRow; bracketNode?: BracketNodeRow; teams: TeamRow[]; startDate: string | null; endDate: string | null; suggestedKickoff: string; isSaving: boolean; error: string | null; onEdit: () => void; onClose: () => void; onSubmit: (values: MatchDraft) => Promise<void> }) {
  const { t, localize } = useI18n();
  const [values, setValues] = useState<MatchDraft>({ id: match?.id, homeTeamId: match?.home_team_id ?? bracketNode?.home_team_id ?? teams[0]?.id ?? "", awayTeamId: match?.away_team_id ?? bracketNode?.away_team_id ?? teams[1]?.id ?? "", kickoffAt: match ? isoToTashkentDateTimeInput(match.kickoff_at) : suggestedKickoff, roundNumber: match?.round_number ?? (bracketNode ? bracketStageRound[bracketNode.stage] : 1), venue: match?.venue ?? "", bracketNodeId: match?.bracket_node_id ?? bracketNode?.id ?? null });
  const [validationError, setValidationError] = useState<string | null>(null);
  const [kickoffError, setKickoffError] = useState<string | null>(null);
  const kickoffBounds = tournamentKickoffBounds(startDate, endDate);
  // Mirrors the database rule (match_outside_tournament_dates), shown before the organizer picks a day.
  const allowedRange = startDate || endDate ? `${formatDateOnly(startDate) || "…"} – ${formatDateOnly(endDate) || "…"}` : null;

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!values.homeTeamId || !values.awayTeamId || values.homeTeamId === values.awayTeamId) {
      setValidationError("Ikkita turli faol jamoani tanlang.");
      return;
    }
    if (!values.kickoffAt) {
      setKickoffError("O‘yin vaqtini tanlang.");
      return;
    }
    if (!tashkentDateTimeInputToIso(values.kickoffAt)) {
      setKickoffError("O‘yin vaqtini to‘g‘ri kiriting: yil 4 xonali bo‘lsin.");
      return;
    }
    if (!isKickoffWithinTournament(values.kickoffAt, startDate, endDate)) {
      setKickoffError(t("O‘yin vaqti turnir sanalari oralig‘ida bo‘lishi kerak: {0}.", allowedRange ?? ""));
      return;
    }
    setValidationError(null);
    setKickoffError(null);
    // A playoff match always carries its stage's reserved round; group rounds stay below it.
    await onSubmit({ ...values, roundNumber: bracketNode ? bracketStageRound[bracketNode.stage] : Math.min(MAX_GROUP_ROUND, Math.max(1, Math.floor(values.roundNumber))) });
  }

  function handleChange() {
    setValidationError(null);
    setKickoffError(null);
    onEdit();
  }

  const displayedError = validationError ?? error;
  return <ManagerModal title={t(match ? "O‘yin rejasini tahrirlash" : "O‘yin qo‘shish")} onClose={onClose}><form className="manager-form" onSubmit={handleSubmit} onChange={handleChange} noValidate><div className="manager-form__row"><div className="form-field"><label className="form-label" htmlFor="match-home-team">{t("Mezbon jamoa")}</label><select className="form-control" id="match-home-team" value={values.homeTeamId} onChange={(event) => setValues((current) => ({ ...current, homeTeamId: event.target.value }))} disabled={isSaving || Boolean(match) || Boolean(bracketNode)} required><option value="">{t("Jamoani tanlang")}</option>{teams.map((team) => <option value={team.id} key={team.id}>{team.name}</option>)}</select></div><div className="form-field"><label className="form-label" htmlFor="match-away-team">{t("Mehmon jamoa")}</label><select className="form-control" id="match-away-team" value={values.awayTeamId} onChange={(event) => setValues((current) => ({ ...current, awayTeamId: event.target.value }))} disabled={isSaving || Boolean(match) || Boolean(bracketNode)} required><option value="">{t("Jamoani tanlang")}</option>{teams.filter((team) => team.id !== values.homeTeamId).map((team) => <option value={team.id} key={team.id}>{team.name}</option>)}</select></div></div><div className="manager-form__row"><div className="form-field"><label className="form-label" htmlFor="match-kickoff"><CalendarDays size={15} aria-hidden="true" /> {t(" O‘yin vaqti")}</label><input className="form-control" id="match-kickoff" type="datetime-local" min={kickoffBounds.min} max={kickoffBounds.max} value={values.kickoffAt} onChange={(event) => setValues((current) => ({ ...current, kickoffAt: event.target.value }))} required aria-invalid={Boolean(kickoffError)} aria-describedby="match-kickoff-hint" disabled={isSaving} /><DateEcho value={values.kickoffAt} withTime />{kickoffError ? <p className="field-error" id="match-kickoff-hint" role="alert">{localize(kickoffError)}</p> : allowedRange && <p className="form-hint" id="match-kickoff-hint">{t("Ruxsat etilgan oraliq: {0}", allowedRange)}</p>}</div><div className="form-field"><label className="form-label" htmlFor="match-round">{t(bracketNode ? "Bosqich" : "Tur")}</label>{bracketNode ? <input className="form-control" id="match-round" value={localize(bracketStageLabels[bracketNode.stage])} readOnly disabled /> : <input className="form-control" id="match-round" type="number" min={1} max={MAX_GROUP_ROUND} value={values.roundNumber} onChange={(event) => setValues((current) => ({ ...current, roundNumber: Number(event.target.value) }))} required disabled={isSaving} />}</div></div>{bracketNode && <p className="form-hint">{t("Pley-off bosqichi: ")}<strong>{localize(bracketStageLabels[bracketNode.stage])}</strong>{t(". Jamoalar pley-off juftligidan olinadi.")}{!match && values.kickoffAt === suggestedKickoff && suggestedKickoff && t(" Vaqt turnirning oxirgi o‘yinidan keyin taklif qilindi — kerak bo‘lsa o‘zgartiring.")}</p>}<div className="form-field"><label className="form-label" htmlFor="match-venue"><MapPin size={15} aria-hidden="true" /> {t(" Maydon")}</label><input className="form-control" id="match-venue" value={values.venue} onChange={(event) => setValues((current) => ({ ...current, venue: event.target.value }))} placeholder={t("Masalan: IT Park Arena")} maxLength={200} disabled={isSaving} /></div>{displayedError && <div className="manager-form__error" role="alert">{localize(displayedError)}</div>}<ManagerActions isSaving={isSaving} onClose={onClose} submitLabel={t(match ? "Rejani saqlash" : "O‘yinni rejalashtirish")} /></form></ManagerModal>;
}
