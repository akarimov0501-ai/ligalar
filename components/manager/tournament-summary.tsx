"use client";

import type { ReactNode } from "react";
import { Flag, Pencil, Trash2, Trophy } from "lucide-react";
import { useI18n } from "@/components/locale-provider";
import { TournamentStatusSteps } from "@/components/manager/tournament-status-steps";
import type { MatchRow, Tournament } from "@/lib/supabase/types";

type TournamentSummaryProps = {
  tournament: Tournament;
  finished: boolean;
  activeTeamCount: number;
  matches: MatchRow[];
  canEdit: boolean;
  canManage: boolean;
  canDelete: boolean;
  isSaving: boolean;
  exportButton: ReactNode;
  onStart: () => void;
  onEdit: () => void;
  onDelete: () => void;
};

export function TournamentSummary({ tournament, finished, activeTeamCount, matches, canEdit, canManage, canDelete, isSaving, exportButton, onStart, onEdit, onDelete }: TournamentSummaryProps) {
  const { t, localize, unit } = useI18n();
  return (
    <section className="management-summary">
      <div className="management-summary__identity">
        <span className="management-summary__icon"><Trophy size={22} aria-hidden="true" /></span>
        <div>
          <span className="page-eyebrow">{t("Joriy turnir")}</span>
          <h2>{tournament.name}</h2>
          <p>{tournament.season}{localize(tournament.archived_at ? " • Arxivda" : "")}</p>
          <TournamentStatusSteps status={tournament.status} />
        </div>
        <div className="management-summary__actions">
          {tournament.status === "draft" && !finished && canEdit && (
            <button className="button button--primary button--small" type="button" onClick={onStart} disabled={isSaving}><Flag size={15} aria-hidden="true" />{t(" Turnirni boshlash")}</button>
          )}
          <button className="button button--secondary button--small" type="button" onClick={onEdit} disabled={!canManage}><Pencil size={15} aria-hidden="true" /> {t(" Tahrirlash")}</button>
          {exportButton}
          {canDelete && (
            <button className="button button--danger-ghost button--small" type="button" onClick={onDelete} disabled={isSaving}><Trash2 size={15} aria-hidden="true" />{t(" Turnirni o‘chirish")}</button>
          )}
        </div>
      </div>
      <div className="management-summary__stats">
        <div><strong>{activeTeamCount}</strong><span>{unit(activeTeamCount, "faol jamoa")}</span></div>
        <div><strong>{matches.length}</strong><span>{unit(matches.length, "o‘yin")}</span></div>
        <div><strong>{localize(matches.filter((match) => match.status === "completed").length)}</strong><span>{t("yakunlangan")}</span></div>
      </div>
    </section>
  );
}
