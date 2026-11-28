"use client";

import { GitBranch, RotateCcw } from "lucide-react";
import { useI18n } from "@/components/locale-provider";
import { GuardedButton } from "@/components/manager/guarded-button";
import { ByeNote } from "@/components/playoff-bracket";
import { TeamCrest } from "@/components/team-crest";
import { bracketStageLabels, countBracketMatches, getPenaltyWinnerId, isByeNode } from "@/lib/bracket";
import { getMatchStatusLabel, isOpenMatch } from "@/lib/match-list";
import type { BracketNodeRow, BracketStage, MatchRow, TeamRow } from "@/lib/supabase/types";

type BracketCardProps = {
  bracketNodes: BracketNodeRow[];
  matches: MatchRow[];
  teamMap: Map<string, TeamRow>;
  // The tournament has no group stage: the bracket is drawn from all teams.
  startsWithPlayoff: boolean;
  canEdit: boolean;
  canReset: boolean;
  isSaving: boolean;
  disabledReason?: string;
  onBlocked: (reason: string) => void;
  onCreate: () => void;
  onReset: () => void;
  onScheduleMatch: (node: BracketNodeRow) => void;
  onEditMatch: (match: MatchRow) => void;
  onOpenResult: (match: MatchRow) => void;
  onRestoreMatch: (match: MatchRow) => void;
};

const stageOrder: BracketStage[] = ["round_of_16", "quarterfinal", "semifinal", "final"];

export function BracketCard({ bracketNodes, matches, teamMap, startsWithPlayoff, canEdit, canReset, isSaving, disabledReason, onBlocked, onCreate, onReset, onScheduleMatch, onEditMatch, onOpenResult, onRestoreMatch }: BracketCardProps) {
  const { t, count } = useI18n();
  const matchByNode = new Map(matches.filter((match) => match.bracket_node_id).map((match) => [match.bracket_node_id!, match] as const));
  const stages = stageOrder
    .map((stage) => ({ stage, nodes: bracketNodes.filter((node) => node.stage === stage).sort((a, b) => a.slot_number - b.slot_number) }))
    .filter(({ nodes }) => nodes.length > 0);
  const openGroupMatchCount = matches.filter((match) => !match.bracket_node_id && isOpenMatch(match)).length;

  return (
    <section className="data-card bracket-card" aria-labelledby="bracket-title">
      <div className="data-card-header">
        <div className="data-card-title">
          <span className="data-card-icon"><GitBranch size={20} aria-hidden="true" /></span>
          <div>
            <h2 id="bracket-title">{t("Pley-off")}</h2>
            <p>{t("Yarim final, final va boshqa chiqib ketish o‘yinlari")}</p>
          </div>
        </div>
        {bracketNodes.length === 0
          ? <GuardedButton className="button button--secondary button--small" reason={disabledReason} onBlocked={onBlocked} onClick={onCreate} disabled={isSaving}><GitBranch size={15} aria-hidden="true" /> {t(" Pley-off tuzish")}</GuardedButton>
          : (
            <div className="bracket-card__actions">
              <span className="status-chip status-chip--upcoming">{count(countBracketMatches(bracketNodes), "o‘yin")}</span>
              {canReset && <button className="button button--ghost button--small" type="button" onClick={onReset} disabled={isSaving} title={t("Pley-off o‘yinlari boshlanguncha juftliklarni qaytadan tanlash mumkin")}><RotateCcw size={15} aria-hidden="true" />{t(" Qayta tuzish")}</button>}
            </div>
          )}
      </div>
      {bracketNodes.length === 0 ? (
        <div className="bracket-empty">
          <strong>{t("Pley-off hali tuzilmagan")}</strong>
          <span>{t(startsWithPlayoff ? "Turnir pley-offdan boshlanadi: 2, 4, 8 yoki 16 ta jamoa qur’a bilan juftliklarga bo‘linadi." : "Guruh bosqichi tugagach, jadvaldagi o‘rinlar bo‘yicha 2, 4, 8 yoki 16 ta jamoa pley-offga chiqadi.")}</span>
          {canEdit && openGroupMatchCount > 0 && <span className="bracket-empty__reason">{t("Guruh bosqichida {0} ta o‘yin yakunlanmagan — pley-off tuzish uchun avval ularning natijasini kiriting.", openGroupMatchCount)}</span>}
        </div>
      ) : (
        <>
          <p className="bracket-hint">{t("Keyingi bosqichlarni ko‘rish uchun o‘ngga suring →")}</p>
          <div className="bracket-scroll">
            <div className={`bracket-grid bracket-grid--${stages.length}`}>
              {stages.map(({ stage, nodes }) => (
                <section className="bracket-stage" key={stage}>
                  <header>
                    <span>{t(bracketStageLabels[stage])}</span>
                    <small>{count(countBracketMatches(nodes, bracketNodes), "o‘yin")}</small>
                  </header>
                  <div className="bracket-stage__nodes">
                    {nodes.map((node) => (
                      <BracketNode key={node.id} node={node} bye={isByeNode(node, bracketNodes)} home={node.home_team_id ? teamMap.get(node.home_team_id) : null} away={node.away_team_id ? teamMap.get(node.away_team_id) : null} match={matchByNode.get(node.id)} canEdit={canEdit} isSaving={isSaving} onSchedule={onScheduleMatch} onEdit={onEditMatch} onOpenResult={onOpenResult} onRestore={onRestoreMatch} />
                    ))}
                  </div>
                </section>
              ))}
            </div>
          </div>
          <ByeNote count={bracketNodes.filter((node) => isByeNode(node, bracketNodes)).length} drawn={startsWithPlayoff} />
        </>
      )}
    </section>
  );
}

type BracketNodeProps = {
  node: BracketNodeRow;
  // The team had no opponent in the first round and is already in the next stage.
  bye: boolean;
  home?: TeamRow | null;
  away?: TeamRow | null;
  match?: MatchRow;
  canEdit: boolean;
  isSaving: boolean;
  onSchedule: (node: BracketNodeRow) => void;
  onEdit: (match: MatchRow) => void;
  onOpenResult: (match: MatchRow) => void;
  onRestore: (match: MatchRow) => void;
};

function BracketNode({ node, bye, home, away, match, canEdit, isSaving, onSchedule, onEdit, onOpenResult, onRestore }: BracketNodeProps) {
  const { t, localize } = useI18n();
  const penaltyWinnerId = match ? getPenaltyWinnerId(match) : null;
  return (
    <article className="bracket-node">
      <div className="bracket-node__slot">#{node.slot_number}</div>
      <div className="bracket-node__team">
        <TeamCrest name={home?.name ?? t("Aniqlanadi")} shortName={home?.short_name ?? "?"} crestUrl={home?.crest_url} small />
        <strong>{home?.name ?? t("Aniqlanadi")}{penaltyWinnerId && penaltyWinnerId === node.home_team_id && t(" (pen.)")}</strong>
        {match?.status === "completed" && <b>{match.home_score}</b>}
      </div>
      <div className="bracket-node__team">
        <TeamCrest name={away?.name ?? t(bye ? "Avtomatik o‘tish" : "Aniqlanadi")} shortName={away?.short_name ?? (bye ? "—" : "?")} crestUrl={away?.crest_url} small />
        <strong>{away?.name ?? t(bye ? "Avtomatik o‘tish" : "Aniqlanadi")}{penaltyWinnerId && penaltyWinnerId === node.away_team_id && t(" (pen.)")}</strong>
        {match?.status === "completed" && <b>{match.away_score}</b>}
      </div>
      <footer>
        {match ? (
          <>
            <span className={`status-chip ${match.status === "completed" ? "status-chip--upcoming" : "status-chip--neutral"}`}>{localize(getMatchStatusLabel(match.status))}</span>
            {match.status === "cancelled"
              ? <button className="button button--ghost button--small" type="button" onClick={() => onRestore(match)} disabled={!canEdit || isSaving}>{t("Tiklash")}</button>
              : <button className="button button--ghost button--small" type="button" onClick={() => match.status === "completed" ? onOpenResult(match) : onEdit(match)} disabled={!canEdit}>{localize(match.status === "completed" ? "Natija" : "Tahrirlash")}</button>}
          </>
        ) : bye
          ? <span className="bracket-node__waiting">{t("Keyingi bosqichga o‘tdi")}</span>
          : home && away
          ? <button className="button button--secondary button--small" type="button" onClick={() => onSchedule(node)} disabled={!canEdit}>{t("O‘yinni rejalashtirish")}</button>
          : <span className="bracket-node__waiting">{t("G‘olib kutilmoqda")}</span>}
      </footer>
    </article>
  );
}
