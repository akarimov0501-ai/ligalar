"use client";

import { Ban, CalendarDays, Download, Goal, Pencil, Plus, RotateCcw, Trophy } from "lucide-react";
import { useI18n } from "@/components/locale-provider";
import { GuardedButton } from "@/components/manager/guarded-button";
import { MatchFilters } from "@/components/manager/match-filters";
import { getPenaltyWinnerId, getRoundLabel } from "@/lib/bracket";
import { formatTashkentDateTime } from "@/lib/date";
import { getMatchStatusLabel, isOpenMatch, type MatchFilter, type MatchStage } from "@/lib/match-list";
import type { MatchRow, TeamRow } from "@/lib/supabase/types";

type MatchActions = {
  canEdit: boolean;
  isSaving: boolean;
  onEdit: (match: MatchRow) => void;
  onEvents: (match: MatchRow) => void;
  onResult: (match: MatchRow) => void;
  onCancel: (match: MatchRow) => void;
  onRestore: (match: MatchRow) => void;
  // Saves a played match's result card as PNG.
  onDownload: (match: MatchRow) => void;
};

type MatchesCardProps = MatchActions & {
  matches: MatchRow[];
  // The matches left after the filter, in kickoff order.
  visibleMatches: MatchRow[];
  stages: MatchStage[];
  filter: MatchFilter;
  onFilterChange: (filter: MatchFilter) => void;
  teamMap: Map<string, TeamRow>;
  addDisabledReason?: string;
  onBlocked: (reason: string) => void;
  onAdd: () => void;
};

export function MatchesCard({ matches, visibleMatches, stages, filter, onFilterChange, teamMap, addDisabledReason, onBlocked, onAdd, ...actions }: MatchesCardProps) {
  const { t } = useI18n();
  return (
    <section className="data-card management-card" aria-labelledby="matches-management-title">
      <div className="data-card-header">
        <div className="data-card-title">
          <span className="data-card-icon"><CalendarDays size={20} aria-hidden="true" /></span>
          <div>
            <h2 id="matches-management-title">{t("O‘yinlar")}</h2>
            <p>{t("Reja, natija va bekor qilish")}</p>
          </div>
        </div>
        <GuardedButton className="button button--secondary button--small" reason={addDisabledReason} onBlocked={onBlocked} onClick={onAdd}><Plus size={15} aria-hidden="true" /> {t(" Qo‘shish")}</GuardedButton>
      </div>
      {matches.length > 0 && <MatchFilters stages={stages} matches={matches} filter={filter} showSearch={matches.length > 8} onChange={onFilterChange} />}
      {matches.length > 0 && visibleMatches.length === 0 ? <div className="table-empty">{t("Bu filtr bo‘yicha o‘yin yo‘q.")}</div> : matches.length > 0 ? (
        <div className="standings-table-wrap">
          <table className="standings-table management-table match-management-table">
            <caption className="sr-only">{t("Turnir o‘yinlari")}</caption>
            <thead>
              <tr><th scope="col">{t("Vaqt")}</th><th scope="col">{t("O‘yin")}</th><th scope="col">{t("Natija")}</th><th scope="col">{t("Holat")}</th><th scope="col">{t("Amal")}</th></tr>
            </thead>
            <tbody>
              {visibleMatches.map((match) => <MatchTableRow key={match.id} match={match} home={teamMap.get(match.home_team_id)} away={teamMap.get(match.away_team_id)} {...actions} />)}
            </tbody>
          </table>
        </div>
      ) : <div className="table-empty">{t("Hali o‘yin rejalashtirilmagan.")}</div>}
    </section>
  );
}

function MatchTableRow({ match, home, away, canEdit, isSaving, onEdit, onEvents, onResult, onCancel, onRestore, onDownload }: MatchActions & { match: MatchRow; home?: TeamRow; away?: TeamRow }) {
  const { t, localize } = useI18n();
  const penaltyWinnerId = getPenaltyWinnerId(match);
  return (
    <tr>
      <td>
        <span className="match-time-cell">
          <strong>{localize(formatTashkentDateTime(match.kickoff_at))}</strong>
          <small>{localize(getRoundLabel(match.round_number, Boolean(match.bracket_node_id)))}</small>
        </span>
      </td>
      <td>
        <span className="match-teams-cell">
          <span>{home?.short_name ?? "?"}</span>
          <strong>{home?.name ?? t("Noma’lum")}{penaltyWinnerId === match.home_team_id && t(" (pen.)")}</strong>
          <em>{t("vs")}</em>
          <span>{away?.short_name ?? "?"}</span>
          <strong>{away?.name ?? t("Noma’lum")}{penaltyWinnerId === match.away_team_id && t(" (pen.)")}</strong>
        </span>
      </td>
      <td><strong className="score-cell">{localize(match.status !== "scheduled" && match.status !== "cancelled" ? `${match.home_score} : ${match.away_score}` : "—")}</strong></td>
      <td><span className={`status-chip ${match.status === "completed" ? "status-chip--upcoming" : match.status === "cancelled" ? "status-chip--live" : "status-chip--neutral"}`}>{localize(getMatchStatusLabel(match.status))}</span></td>
      <td>
        <div className="table-actions">
          <button className="icon-button" type="button" onClick={() => onEdit(match)} disabled={!canEdit || match.status === "completed"} aria-label={t("O‘yin rejasini tahrirlash")} title={t("O‘yin rejasini tahrirlash")}><Pencil size={16} aria-hidden="true" /><span className="action-label">{t("Tahrir")}</span></button>
          <button className="icon-button" type="button" onClick={() => onEvents(match)} disabled={!canEdit} aria-label={t("Gol va kartochkalarni tahrirlash")} title={t("Gol va kartochkalarni tahrirlash")}><Goal size={16} aria-hidden="true" /><span className="action-label">{t("Gollar")}</span></button>
          <button className={`icon-button${isOpenMatch(match) ? " is-primary-action" : ""}`} type="button" onClick={() => onResult(match)} disabled={!canEdit || match.status === "cancelled"} aria-label={t("O‘yin natijasini kiritish")} title={t("O‘yin natijasini kiritish")}><Trophy size={16} aria-hidden="true" /><span className="action-label">{t("Natija")}</span></button>
          {match.status !== "cancelled" && match.status !== "completed" && !match.bracket_node_id && <button className="icon-button" type="button" onClick={() => onCancel(match)} disabled={!canEdit || isSaving} aria-label={t("O‘yinni bekor qilish")} title={t("O‘yinni bekor qilish")}><Ban size={16} aria-hidden="true" /><span className="action-label">{t("Bekor qilish")}</span></button>}
          {match.status === "completed" && <button className="icon-button" type="button" onClick={() => onDownload(match)} aria-label={t("Natijani PNG yuklash")} title={t("Natijani PNG yuklash")}><Download size={16} aria-hidden="true" /></button>}
          {match.status === "cancelled" && <button className="icon-button" type="button" onClick={() => onRestore(match)} disabled={!canEdit || isSaving} aria-label={t("O‘yinni tiklash")} title={t("O‘yinni tiklash")}><RotateCcw size={16} aria-hidden="true" /><span className="action-label">{t("Tiklash")}</span></button>}
        </div>
      </td>
    </tr>
  );
}
