"use client";

import { useI18n } from "@/components/locale-provider";
import { TeamCrest } from "@/components/team-crest";
import { bracketStageLabels, type PlayoffPairSummary, type PlayoffStageSummary, type PlayoffTeamSummary } from "@/lib/bracket";
import { formatTashkentDateTime } from "@/lib/date";
import { getMatchStatusLabel } from "@/lib/match-list";

// The read-only bracket for viewers: the full grid on /schedule, a compact stage list on the dashboard.
// Management actions live in components/manager/bracket-card.tsx.
export function PlayoffBracket({ stages, compact = false, drawn = false }: { stages: PlayoffStageSummary[]; compact?: boolean; drawn?: boolean }) {
  const { t, count } = useI18n();

  if (stages.length === 0) {
    return <div className="bracket-empty"><strong>{t("Pley-off hali tuzilmagan")}</strong><span>{t("Tashkilotchi juftliklarni qur’a bilan tuzgach, setka shu yerda ko‘rinadi.")}</span></div>;
  }

  if (compact) {
    return (
      <div className="playoff-list">
        {stages.map(({ stage, pairs }) => (
          <section className="playoff-list__stage" key={stage}>
            <header><span>{t(bracketStageLabels[stage])}</span><small>{count(pairs.filter((pair) => !pair.bye).length, "o‘yin")}</small></header>
            {pairs.map((pair) => <CompactPair pair={pair} key={pair.id} />)}
          </section>
        ))}
      </div>
    );
  }

  return (
    <>
      <p className="bracket-hint">{t("Keyingi bosqichlarni ko‘rish uchun o‘ngga suring →")}</p>
      <div className="bracket-scroll">
        <div className={`bracket-grid bracket-grid--${stages.length}`}>
          {stages.map(({ stage, pairs }) => (
            <section className="bracket-stage" key={stage}>
              <header><span>{t(bracketStageLabels[stage])}</span><small>{count(pairs.filter((pair) => !pair.bye).length, "o‘yin")}</small></header>
              <div className="bracket-stage__nodes">{pairs.map((pair) => <BracketPair pair={pair} key={pair.id} />)}</div>
            </section>
          ))}
        </div>
      </div>
      <ByeNote count={stages.reduce((total, { pairs }) => total + pairs.filter((pair) => pair.bye).length, 0)} drawn={drawn} />
    </>
  );
}

// Says why some teams skip the first round. `drawn`: the bracket came from a draw (a playoff-start
// cup), so the byes went to randomly drawn teams; after a group stage they go to the top seeds.
export function ByeNote({ count, drawn }: { count: number; drawn: boolean }) {
  const { t } = useI18n();
  if (count === 0) return null;
  return <p className="bracket-bye-note" role="note">{t("“Avtomatik o‘tish”: pley-off o‘rinlari (2, 4, 8 yoki 16) jamoalardan ko‘p, shuning uchun {0} ta jamoa birinchi bosqichda raqibsiz qoldi va keyingi bosqichga o‘ynamasdan o‘tdi.", count)} {t(drawn ? "Bu jamoalar qur’a bilan aniqlangan." : "Bu imkoniyat guruh jadvalida eng yuqori o‘rinni egallagan jamoalarga beriladi.")}</p>;
}

function BracketPair({ pair }: { pair: PlayoffPairSummary }) {
  const { t, localize } = useI18n();
  return (
    <article className="bracket-node">
      <div className="bracket-node__slot">#{pair.slot}</div>
      <TeamLine team={pair.home} score={pair.homeScore} pair={pair} />
      <TeamLine team={pair.away} score={pair.awayScore} pair={pair} />
      <footer>
        {pair.status
          ? <><span className={`status-chip ${pair.status === "completed" ? "status-chip--upcoming" : "status-chip--neutral"}`}>{localize(getMatchStatusLabel(pair.status))}</span>{pair.kickoffAt && pair.status !== "completed" && <small className="bracket-node__waiting">{formatTashkentDateTime(pair.kickoffAt)}</small>}</>
          : <span className="bracket-node__waiting">{t(pair.bye ? "Keyingi bosqichga o‘tdi" : pair.home && pair.away ? "Sana belgilanmagan" : "G‘olib kutilmoqda")}</span>}
      </footer>
    </article>
  );
}

function TeamLine({ team, score, pair }: { team: PlayoffTeamSummary | null; score: number | null; pair: PlayoffPairSummary }) {
  const { t } = useI18n();
  const name = team?.name ?? t(pair.bye ? "Avtomatik o‘tish" : "Aniqlanadi");
  const isWinner = Boolean(team && pair.winnerId === team.id);
  return (
    <div className={`bracket-node__team${isWinner ? " is-winner" : ""}`}>
      <TeamCrest name={name} shortName={team?.shortName ?? (pair.bye ? "—" : "?")} small />
      <strong>{name}{isWinner && pair.penalties && t(" (pen.)")}</strong>
      {score !== null && <b>{score}</b>}
    </div>
  );
}

function CompactPair({ pair }: { pair: PlayoffPairSummary }) {
  const { t } = useI18n();
  const side = (team: PlayoffTeamSummary | null) => <span className={team && pair.winnerId === team.id ? "is-winner" : undefined}>{team?.name ?? t(pair.bye ? "Avtomatik o‘tish" : "Aniqlanadi")}{team && pair.winnerId === team.id && pair.penalties && t(" (pen.)")}</span>;
  return (
    <div className="playoff-list__pair">
      {side(pair.home)}
      <strong>{pair.homeScore !== null && pair.awayScore !== null ? `${pair.homeScore} : ${pair.awayScore}` : t("vs")}</strong>
      {side(pair.away)}
    </div>
  );
}
