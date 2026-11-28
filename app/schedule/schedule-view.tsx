"use client";

import { useI18n } from "@/components/locale-provider";
import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CalendarDays, Check, ChevronRight, Download, Filter, ListOrdered, MapPin, Share2, Trophy, Users, X } from "lucide-react";
import { WorkspaceShell, type WorkspaceUser } from "@/components/workspace-shell";
import { formatTashkentDateTime, formatTashkentLongDate } from "@/lib/date";
import { useBrowserOrigin } from "@/lib/use-browser-origin";
import { getPenaltyWinnerId, getRoundLabel, summarizePlayoff } from "@/lib/bracket";
import { PlayoffBracket } from "@/components/playoff-bracket";
import { getMatchStatusLabel } from "@/lib/match-list";
import { createMatchResultShareCard, createStandingsShareCard, downloadShareCardPng, matchResultShareInput } from "@/lib/share-card";
import type { BracketNodeRow, MatchRow, TeamRow, Tournament } from "@/lib/supabase/types";
import type { WorkspaceStanding } from "@/lib/tournament-data";
import { copyText } from "@/lib/clipboard";

type ScheduleViewProps = {
  preview: boolean;
  // Organizers get a link to tournament management; viewers only watch.
  canManage?: boolean;
  user: WorkspaceUser;
  tournamentId?: string;
  organizationName: string;
  tournament: Tournament | null;
  tournaments?: readonly Tournament[];
  teams: TeamRow[];
  matches: MatchRow[];
  bracketNodes: BracketNodeRow[];
  groups: string[];
  rounds: number[];
  standingsByGroup: Record<string, WorkspaceStanding[]>;
};

function getZoneLabel(zone: WorkspaceStanding["zone"]) {
  return zone === "playoff" ? "Pley-off" : "";
}

export function ScheduleView({ preview, canManage = false, user, tournamentId, organizationName, tournament, tournaments, teams, matches, bracketNodes, groups, rounds, standingsByGroup }: ScheduleViewProps) {
  const { t, localize, locale, count } = useI18n();
  const [activeGroup, setActiveGroup] = useState(groups[0] ?? "");
  const [round, setRound] = useState<"all" | number>("all");
  const [view, setView] = useState<"table" | "fixtures">("table");
  const [shareOpen, setShareOpen] = useState(false);
  const [notice, setNotice] = useState("");
  const origin = useBrowserOrigin();
  const router = useRouter();

  const teamMap = useMemo(() => new Map(teams.map((team) => [team.id, team])), [teams]);
  // A cup that starts with the playoff has no groups: the bracket replaces the group table.
  const startsWithPlayoff = tournament?.start_stage === "playoff";
  const playoffStages = useMemo(() => startsWithPlayoff ? summarizePlayoff(bracketNodes, matches, teams) : [], [startsWithPlayoff, bracketNodes, matches, teams]);
  const playoffRounds = useMemo(() => new Set(matches.filter((match) => match.bracket_node_id).map((match) => match.round_number)), [matches]);
  const activeGroupTeamCount = teams.filter((team) => team.is_active && team.group_name === activeGroup).length;
  const groupStandings = useMemo(() => standingsByGroup[activeGroup] ?? [], [activeGroup, standingsByGroup]);
  const completedMatches = matches.filter((match) => match.status === "completed");
  // The table card describes the selected group only: its group-stage matches and its teams.
  const groupCompletedCount = completedMatches.filter((match) => !match.bracket_node_id && teamMap.get(match.home_team_id)?.group_name === activeGroup).length;
  const hasPlayoffZone = groupStandings.some((row) => row.zone === "playoff");
  const totalGoals = completedMatches.reduce((total, match) => total + match.home_score + match.away_score, 0);
  const visibleMatches = useMemo(() => matches.filter((match) => {
    const home = teamMap.get(match.home_team_id);
    const away = teamMap.get(match.away_team_id);
    const matchesGroup = startsWithPlayoff || !activeGroup || home?.group_name === activeGroup || away?.group_name === activeGroup;
    const matchesRound = round === "all" || match.round_number === round;
    return matchesGroup && matchesRound;
  }), [activeGroup, matches, round, startsWithPlayoff, teamMap]);
  // Highlights sit under the selected group's table, so like "most points" they cover that group only.
  const topTeam = useMemo(() => {
    const rows = groupStandings.filter((row) => row.played > 0);
    return [...rows].sort((first, second) => second.goalsFor - first.goalsFor || second.points - first.points)[0] ?? null;
  }, [groupStandings]);
  const bestDefense = useMemo(() => {
    // A team that has not played yet has conceded nothing but is not "the best defence".
    const rows = groupStandings.filter((row) => row.played > 0);
    return [...rows].sort((first, second) => first.goalsAgainst / first.played - second.goalsAgainst / second.played || second.points - first.points)[0] ?? null;
  }, [groupStandings]);

  function showNotice(text: string) {
    setNotice(text);
    window.setTimeout(() => setNotice(""), 2600);
  }

  async function copyLink() {
    if (await copyText(`${origin}/schedule${tournament ? `?tournament=${tournament.id}` : ""}`)) {
      showNotice("Jadval linki nusxalandi");
      setShareOpen(false);
    } else {
      showNotice("Linkni nusxalash mumkin bo‘lmadi");
    }
  }

  async function downloadStandingsPng() {
    if (!tournament || groupStandings.length === 0) {
      showNotice("PNG uchun jadval ma’lumoti yo‘q");
      return;
    }

    try {
      await downloadShareCardPng(createStandingsShareCard({
        locale,
        organizationName,
        tournamentName: tournament.name,
        season: tournament.season,
        groupName: activeGroup || "Turnir",
        rows: groupStandings.map((row) => ({
          rank: row.rank,
          name: row.name,
          shortName: row.shortName,
          crestUrl: teamMap.get(row.teamId)?.crest_url,
          played: row.played,
          wins: row.wins,
          draws: row.draws,
          losses: row.losses,
          difference: row.difference,
          points: row.points,
          zone: row.zone
        }))
      }));
      showNotice("Guruh jadvali PNG yuklandi");
    } catch {
      showNotice("PNG yaratib bo‘lmadi");
    }
  }

  async function downloadMatchPng(match: MatchRow, home?: TeamRow, away?: TeamRow) {
    if (!tournament || match.status !== "completed") return;

    try {
      await downloadShareCardPng(createMatchResultShareCard(matchResultShareInput({ locale, tournament, match, home, away })));
      showNotice("O‘yin natijasi PNG yuklandi");
    } catch {
      showNotice("PNG yaratib bo‘lmadi");
    }
  }

  if (!tournament) {
    return <WorkspaceShell active="schedule" preview={preview} user={user} tournamentId={tournamentId}><div className="empty-state empty-state--compact"><span className="empty-state__icon"><Trophy size={24} aria-hidden="true" /></span><h1 className="empty-state__title">{t("Turnir hali yaratilmagan")}</h1><p className="empty-state__description">{t("Jadval va guruhlar ko‘rinishi uchun avval turnir yarating.")}</p><Link className="button button--primary" href="/dashboard">{t("Boshqaruv paneliga o‘tish")}</Link></div></WorkspaceShell>;
  }

  return (
    <WorkspaceShell active="schedule" preview={preview} user={user} tournamentId={tournamentId ?? tournament.id} tournamentName={tournament.name} tournamentSeason={tournament.season}>
      <div className="section-page-header">
        <div><div className="page-eyebrow"><span className="status-chip status-chip--upcoming">{tournament.season} {t(" mavsumi")}</span><span>•</span><span>{organizationName}</span></div><h1 className="page-title">{t("Turnir jadvali va taqvim")}</h1><p className="page-description">{tournament.name} {t(" bo‘yicha guruhlar, o‘yinlar va joriy natijalar.")}</p></div>
        <div className="section-page-actions">{tournaments && tournaments.length > 1 && <label className="filter-select"><span className="sr-only">{t("Turnirni tanlang")}</span><select value={tournament?.id ?? ""} onChange={(event) => { if (!preview) router.push(`/schedule?tournament=${event.target.value}`); }} disabled={preview}><option value="" disabled>{t("Turnirni tanlang")}</option>{tournaments.map((item) => <option value={item.id} key={item.id}>{item.name} • {item.season}{localize(item.archived_at ? " (arxiv)" : "")}</option>)}</select></label>}{!startsWithPlayoff && <button className="button button--secondary" type="button" onClick={() => void downloadStandingsPng()} disabled={groupStandings.length === 0}><Download size={17} aria-hidden="true" /> {t(" Jadval PNG")}</button>}<button className="button button--secondary" type="button" onClick={() => setShareOpen(true)}><Share2 size={17} aria-hidden="true" /> {t(" Ulashish ")}<ChevronRight size={15} aria-hidden="true" /></button><div className="view-toggle" role="group" aria-label={t("Ko‘rinishni almashtirish")}><button className={view === "table" ? "is-active" : ""} type="button" onClick={() => setView("table")}><ListOrdered size={15} aria-hidden="true" /> {t(" Jadval")}</button><button className={view === "fixtures" ? "is-active" : ""} type="button" onClick={() => setView("fixtures")}><CalendarDays size={15} aria-hidden="true" /> {t(" Taqvim")}</button></div></div>
      </div>

      <div className="filter-bar"><div className="filter-tabs" role="tablist" aria-label={t("Guruhlar")}>{startsWithPlayoff ? <span className="form-hint">{t("Turnir pley-off tizimida o‘tadi")}</span> : groups.length > 0 ? groups.map((group) => <button className={activeGroup === group ? "is-active" : ""} type="button" role="tab" aria-selected={activeGroup === group} key={group} onClick={() => setActiveGroup(group)}>{localize(group)}</button>) : <span className="form-hint">{t("Guruhlar yo‘q")}</span>}</div><label className="filter-select"><Filter size={16} aria-hidden="true" /><span>{t("Tur:")}</span><select value={String(round)} onChange={(event) => setRound(event.target.value === "all" ? "all" : Number(event.target.value))}><option value="all">{t("Barcha turlar")}</option>{rounds.map((item) => <option value={item} key={item}>{localize(getRoundLabel(item, playoffRounds.has(item)))}</option>)}</select><ChevronRight size={15} aria-hidden="true" /></label></div>

      {notice && <div className="inline-alert dashboard-alert" role="status"><span className="state-icon"><Check size={18} aria-hidden="true" /></span><div className="state-body"><p>{localize(notice)}</p></div></div>}

      {view === "table" ? <section className="schedule-layout"><div className="schedule-main-column">{startsWithPlayoff ? <div className="data-card bracket-card schedule-table-card"><div className="data-card-header"><div className="data-card-title"><span className="data-card-icon"><Trophy size={20} aria-hidden="true" /></span><div><h2>{t("Pley-off setkasi")}</h2><p>{count(teams.filter((team) => team.is_active).length, "ta faol jamoa")}, {count(completedMatches.length, "ta yakunlangan o‘yin")}</p></div></div></div><PlayoffBracket stages={playoffStages} drawn={startsWithPlayoff} /></div> : <><div className="data-card schedule-table-card"><div className="data-card-header"><div className="data-card-title"><span className="data-card-icon"><ListOrdered size={20} aria-hidden="true" /></span><div><h2>{localize(activeGroup || "Turnir")} {t(" • Turnir Jadvali")}</h2><p>{count(activeGroupTeamCount, "ta faol jamoa")}, {count(groupCompletedCount, "ta yakunlangan o‘yin")}</p></div></div><div className="data-card-header__actions">{hasPlayoffZone && <div className="table-legend"><span><i className="legend-dot" />{t("Pley-off zonasi")}</span></div>}<button className="button button--secondary button--small" type="button" onClick={() => void downloadStandingsPng()} disabled={groupStandings.length === 0}><Download size={15} aria-hidden="true" /> PNG</button></div></div>{groupStandings.length > 0 ? <div className="standings-table-wrap"><table className="standings-table schedule-table"><caption className="sr-only">{localize(activeGroup)} {t(" bo‘yicha turnir jadvali")}</caption><thead><tr><th scope="col">#</th><th scope="col">{t("Jamoa")}</th><th scope="col">{t("O‘")}</th><th scope="col">{t("G‘")}</th><th scope="col">{t("D")}</th><th scope="col">{t("M")}</th><th scope="col" className="optional-column">{t("U")}</th><th scope="col" className="optional-column">{t("O‘T")}</th><th scope="col">{t("T/N")}</th><th scope="col" className="optional-column">{t("Forma")}</th><th scope="col">{t("Och")}</th></tr></thead><tbody>{groupStandings.map((row) => <tr key={row.teamId} data-zone={row.zone}><td className="standings-table__position"><span className={`rank-marker rank-marker--${row.zone}`} />{row.rank}</td><td><span className="standings-table__team"><span className="team-crest">{row.shortName}</span><span><strong>{row.name}</strong><small>{localize(getZoneLabel(row.zone) || row.groupName)}</small></span></span></td><td>{row.played}</td><td>{row.wins}</td><td>{row.draws}</td><td className="text-error">{row.losses}</td><td className="optional-column">{row.goalsFor}</td><td className="optional-column">{row.goalsAgainst}</td><td className={row.difference < 0 ? "text-error" : "text-primary"}>{row.difference > 0 ? `+${row.difference}` : row.difference}</td><td className="optional-column"><span className="form-guide">{row.form.map((result, index) => <span className={`form-result form-result--${result === "G" ? "win" : result === "D" ? "draw" : "loss"}`} key={`${row.teamId}-${index}`}>{localize(result)}</span>)}</span></td><td><strong>{row.points}</strong></td></tr>)}</tbody></table></div> : <div className="table-empty">{t("Bu guruh uchun jamoa yoki natija yo‘q.")}</div>}</div><div className="metric-highlight-grid"><MetricHighlight icon={<Trophy size={22} aria-hidden="true" />} label={t("Eng sermahsul jamoa")} value={topTeam?.name ?? "—"} meta={topTeam ? t("{0} ta gol", topTeam.goalsFor) : t("Ma’lumot yo‘q")} /><MetricHighlight icon={<ListOrdered size={22} aria-hidden="true" />} label={t("Eng ko‘p ochko")} value={groupStandings[0]?.name ?? "—"} meta={groupStandings[0] ? t("{0} ochko", groupStandings[0].points) : t("Ma’lumot yo‘q")} /><MetricHighlight icon={<Users size={22} aria-hidden="true" />} label={t("Eng mustahkam himoya")} value={bestDefense?.name ?? "—"} meta={bestDefense ? t("{0} ta o‘tkazilgan gol", bestDefense.goalsAgainst) : t("Ma’lumot yo‘q")} /></div></>}</div><aside className="schedule-side-column"><section className="data-card round-card"><div className="data-card-header"><div className="data-card-title"><span className="data-card-icon"><CalendarDays size={20} aria-hidden="true" /></span><h2>{round === "all" ? t("Barcha o‘yinlar") : t("{0} o‘yinlari", t(getRoundLabel(round, playoffRounds.has(round))))}</h2></div><span className="status-chip status-chip--neutral">{visibleMatches.length} {t("ta")}</span></div>{visibleMatches.length > 0 ? <div className="compact-match-list">{visibleMatches.map((match) => { const home = teamMap.get(match.home_team_id); const away = teamMap.get(match.away_team_id); return <MatchListItem key={match.id} match={match} home={home} away={away} onDownload={match.status === "completed" ? () => void downloadMatchPng(match, home, away) : undefined} />; })}</div> : <div className="table-empty">{t("Bu filtr bo‘yicha o‘yin yo‘q.")}</div>}</section><section className="data-card location-card"><h2>{t("Turnir bo‘yicha umumiy ko‘rsatkichlar")}</h2><div className="metric-highlight-grid"><MetricHighlight icon={<CalendarDays size={20} aria-hidden="true" />} label={t("Jami o‘yin")} value={String(matches.length)} meta={t("{0} ta yakunlangan", completedMatches.length)} /><MetricHighlight icon={<Trophy size={20} aria-hidden="true" />} label={t("Kiritilgan gol")} value={String(totalGoals)} meta={t("Yakunlangan o‘yinlar bo‘yicha")} /></div>{(preview || canManage) && <><p>{t("Jamoalar va o‘yinlarni boshqarish uchun turnir boshqaruvi sahifasidan foydalaning.")}</p><Link className="button button--secondary button--full" href="/manage">{t("Turnirni boshqarish")}</Link></>}</section></aside></section> : <section className="data-card fixtures-view"><div className="data-card-header"><div className="data-card-title"><span className="data-card-icon"><CalendarDays size={20} aria-hidden="true" /></span><div><h2>{localize(startsWithPlayoff ? "Pley-off" : activeGroup || "Turnir")} {t(" taqvimi")}</h2><p>{count(visibleMatches.length, "ta o‘yin")}</p></div></div></div>{visibleMatches.length > 0 ? <div className="fixture-timeline">{visibleMatches.map((match) => { const home = teamMap.get(match.home_team_id); const away = teamMap.get(match.away_team_id); return <FixtureTimelineItem key={match.id} match={match} home={home} away={away} onDownload={match.status === "completed" ? () => void downloadMatchPng(match, home, away) : undefined} />; })}</div> : <div className="table-empty">{t("Taqvim uchun o‘yinlar yo‘q.")}</div>}</section>}

      {shareOpen && <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setShareOpen(false); }}><section className="modal-card" role="dialog" aria-modal="true" aria-labelledby="share-title"><div className="modal-header"><h2 id="share-title">{t("Jadvalni ulashish")}</h2><button className="icon-button" type="button" onClick={() => setShareOpen(false)} aria-label={t("Yopish")}><X size={19} aria-hidden="true" /></button></div><p>{t("Jadval havolasini jamoangiz bilan ulashing.")}</p><div className="share-link-row"><input value={`${origin}/schedule${tournament ? `?tournament=${tournament.id}` : ""}`} readOnly aria-label={t("Ulashish havolasi")} /><button className="button button--primary button--small" type="button" onClick={copyLink}>{t("Nusxalash")}</button></div></section></div>}
    </WorkspaceShell>
  );
}

function MetricHighlight({ icon, label, value, meta }: { icon: React.ReactNode; label: string; value: string; meta: string }) {
  return <article className="metric-highlight"><span className="metric-highlight__icon">{icon}</span><div><span>{label}</span><strong>{value}</strong><small>{meta}</small></div></article>;
}

function MatchListItem({ match, home, away, onDownload }: { match: MatchRow; home?: TeamRow; away?: TeamRow; onDownload?: () => void }) {
  const { t, localize } = useI18n();
  const completed = match.status === "completed";
  const penaltyWinnerId = getPenaltyWinnerId(match);
  return <article className="compact-match"><div className="compact-match__meta"><span>{localize(formatTashkentDateTime(match.kickoff_at))}</span><span className={`status-chip ${completed ? "status-chip--upcoming" : "status-chip--neutral"}`}>{localize(getMatchStatusLabel(match.status))}</span></div><div className="compact-match__teams"><span><i>{home?.short_name ?? "?"}</i>{home?.name ?? t("Noma’lum")}{penaltyWinnerId === match.home_team_id && t(" (pen.)")}</span><strong>{localize(completed ? `${match.home_score} : ${match.away_score}` : "VS")}</strong><span>{away?.name ?? t("Noma’lum")}{penaltyWinnerId === match.away_team_id && t(" (pen.)")}<i>{away?.short_name ?? "?"}</i></span></div><div className="compact-match__footer"><div className="compact-match__venue"><MapPin size={13} aria-hidden="true" />{match.venue ?? t("Maydon ko‘rsatilmagan")}</div>{onDownload && <button className="share-png-button" type="button" onClick={onDownload} aria-label={t("O‘yin natijasini PNG yuklab olish")}><Download size={13} aria-hidden="true" /> PNG</button>}</div></article>;
}

function FixtureTimelineItem({ match, home, away, onDownload }: { match: MatchRow; home?: TeamRow; away?: TeamRow; onDownload?: () => void }) {
  const { t, localize, locale } = useI18n();
  const penaltyWinnerId = getPenaltyWinnerId(match);
  return <div className="timeline-fixture"><time>{formatTashkentLongDate(match.kickoff_at, locale)}</time><div className="timeline-fixture__teams"><span>{home?.name ?? t("Noma’lum")}{penaltyWinnerId === match.home_team_id && t(" (pen.)")}</span><strong>{localize(match.status === "completed" ? `${match.home_score} : ${match.away_score}` : "VS")}</strong><span>{away?.name ?? t("Noma’lum")}{penaltyWinnerId === match.away_team_id && t(" (pen.)")}</span></div><div className="timeline-fixture__tail"><small className="timeline-fixture__round">{localize(getRoundLabel(match.round_number, Boolean(match.bracket_node_id)))} • {match.venue ?? t("Maydon ko‘rsatilmagan")}</small>{onDownload && <button className="share-png-button" type="button" onClick={onDownload} aria-label={t("O‘yin natijasini PNG yuklab olish")}><Download size={13} aria-hidden="true" /> PNG</button>}</div></div>;
}
