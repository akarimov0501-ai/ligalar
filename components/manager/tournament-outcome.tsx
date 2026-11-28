"use client";

import type { ReactNode } from "react";
import { Archive, ArchiveRestore, Crown, Flag, GitBranch } from "lucide-react";
import { useI18n } from "@/components/locale-provider";
import { formatTashkentDateTime } from "@/lib/date";
import type { TeamRow, Tournament } from "@/lib/supabase/types";
import { ARCHIVE_RETENTION_DAYS, formatArchiveRemaining, getArchiveDeletionTime } from "@/lib/tournament-archive";
import type { TournamentOutcome as Outcome } from "@/lib/tournament-outcome";

type TournamentOutcomeProps = {
  tournament: Tournament;
  outcome: Outcome;
  champion?: TeamRow;
  teamMap: Map<string, TeamRow>;
  hasBracket: boolean;
  canManage: boolean;
  canFinish: boolean;
  canCreateBracket: boolean;
  isSaving: boolean;
  exportButton: ReactNode;
  onRestore: () => void;
  onArchive: () => void;
  onComplete: () => void;
  onCreateBracket: () => void;
};

// The banner above the bracket: archived, finished, or ready to finish.
export function TournamentOutcome({ tournament, outcome, champion, teamMap, hasBracket, canManage, canFinish, canCreateBracket, isSaving, exportButton, onRestore, onArchive, onComplete, onCreateBracket }: TournamentOutcomeProps) {
  const { t, localize } = useI18n();
  const groupWinnersText = outcome.groupWinners.map((winner) => `${winner.groupName}: ${teamMap.get(winner.teamId)?.name ?? "—"}`).join(", ");
  const open = tournament.status === "active" || tournament.status === "draft";

  if (tournament.archived_at) {
    return (
      <section className="tournament-outcome tournament-outcome--archived" aria-label={t("Arxiv holati")}>
        <span className="tournament-outcome__icon"><Archive size={24} aria-hidden="true" /></span>
        <div className="tournament-outcome__body">
          <span className="page-eyebrow">{t("Arxivda")}</span>
          <strong>{localize(champion ? `Chempion: ${champion.name}` : tournament.name)}</strong>
          <p suppressHydrationWarning>{t("{0} da butunlay o‘chiriladi ({1}). Kerak bo‘lsa, Excel faylni yuklab oling yoki turnirni tiklang.", formatTashkentDateTime(getArchiveDeletionTime(tournament.archived_at)), t(formatArchiveRemaining(tournament.archived_at)))}</p>
        </div>
        <div className="tournament-outcome__actions">
          {exportButton}
          {canManage && <button className="button button--primary button--small" type="button" onClick={onRestore} disabled={isSaving}><ArchiveRestore size={15} aria-hidden="true" />{t(" Tiklash")}</button>}
        </div>
      </section>
    );
  }

  if (tournament.status === "completed") {
    return (
      <section className="tournament-outcome tournament-outcome--champion" aria-label={t("Turnir yakuni")}>
        <span className="tournament-outcome__icon"><Crown size={26} aria-hidden="true" /></span>
        <div className="tournament-outcome__body">
          <span className="page-eyebrow">{t("Turnir yakunlandi")}</span>
          <strong>{localize(champion ? `Chempion: ${champion.name} 🏆` : "Turnir yakunlangan")}</strong>
          <p>
            {localize(!champion && groupWinnersText ? `Guruh g‘oliblari — ${groupWinnersText}. ` : "")}
            {t("Natijalar qulflangan. Excel faylni yuklab olishingiz yoki turnirni arxivga o‘tkazishingiz mumkin: arxivda u {0} kun turadi va shu muddatda tiklash mumkin, keyin jamoalar, o‘yinlar va natijalari bilan birga butunlay o‘chiriladi.", ARCHIVE_RETENTION_DAYS)}
          </p>
        </div>
        <div className="tournament-outcome__actions">
          {exportButton}
          {canManage && <button className="button button--secondary button--small" type="button" onClick={onArchive} disabled={isSaving}><Archive size={15} aria-hidden="true" />{t(" Arxivlash")}</button>}
        </div>
      </section>
    );
  }

  if (open && outcome.finished && !hasBracket) {
    // The group stage is over but no playoff exists yet: the organizer decides between a playoff
    // and finishing now, so the table leader is not announced as champion prematurely.
    return (
      <section className="tournament-outcome tournament-outcome--ready" aria-label={t("Guruh bosqichi yakunlandi")}>
        <span className="tournament-outcome__icon"><GitBranch size={24} aria-hidden="true" /></span>
        <div className="tournament-outcome__body">
          <span className="page-eyebrow">{t(outcome.groupWinners.length > 1 ? "Guruh bosqichi yakunlandi" : "Liga bosqichi yakunlandi")}</span>
          <strong>{champion ? t("Jadval yetakchisi: {0}", champion.name) : localize(groupWinnersText ? `Guruh g‘oliblari — ${groupWinnersText}` : "Barcha o‘yinlar yakunlandi")}</strong>
          <p>{t(champion ? "Pley-off o‘tkazilsa, uni tuzing. Pley-offsiz yakunlasangiz, jadval yetakchisi chempion bo‘ladi." : "Pley-off o‘tkazilsa, uni tuzing. Pley-offsiz yakunlasangiz, chempion e’lon qilinmaydi — guruh g‘oliblari qayd etiladi.")}</p>
        </div>
        <div className="tournament-outcome__actions">
          {exportButton}
          {canFinish && <button className="button button--secondary button--small" type="button" onClick={onComplete} disabled={isSaving}><Flag size={15} aria-hidden="true" />{t(" Pley-offsiz yakunlash")}</button>}
          {canCreateBracket && <button className="button button--primary button--small" type="button" onClick={onCreateBracket} disabled={isSaving}><GitBranch size={15} aria-hidden="true" />{t(" Pley-off tuzish")}</button>}
        </div>
      </section>
    );
  }

  if (open && outcome.finished) {
    return (
      <section className="tournament-outcome tournament-outcome--ready" aria-label={t("Turnirni yakunlash")}>
        <span className="tournament-outcome__icon"><Flag size={24} aria-hidden="true" /></span>
        <div className="tournament-outcome__body">
          <span className="page-eyebrow">{t("Barcha o‘yinlar yakunlandi")}</span>
          <strong>{localize(champion ? `Chempion: ${champion.name} 🏆` : "Turnirni yakunlashga tayyor")}</strong>
          <p>
            {localize(!champion && groupWinnersText ? `Guruh g‘oliblari — ${groupWinnersText}. ` : "")}
            {t(tournament.status === "draft" ? "Turnir hali “Tayyorlov” holatida. Yakunlash uni avval boshlaydi, keyin natijalarni qulflaydi; so‘ng yuklab olish va arxivlash mumkin bo‘ladi." : "Turnirni yakunlang: natijalar qulflanadi, keyin uni yuklab olish va arxivlash mumkin bo‘ladi.")}
          </p>
        </div>
        <div className="tournament-outcome__actions">
          {exportButton}
          {canFinish && <button className="button button--primary button--small" type="button" onClick={onComplete} disabled={isSaving}><Flag size={15} aria-hidden="true" /> {t(champion ? " Turnirni yakunlash va chempionni e’lon qilish" : " Turnirni yakunlash")}</button>}
        </div>
      </section>
    );
  }

  return null;
}
