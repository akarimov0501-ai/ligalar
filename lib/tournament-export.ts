import { getI18n } from "./i18n/translate.ts";
import type { Locale } from "./i18n/locale";
// Relative .ts imports keep this module runnable under `node --test`.
import { bracketStageLabels, getRoundLabel, summarizePlayoff } from "./bracket.ts";
import { formatTashkentDateTime } from "./date.ts";
import { playerPositionLabels } from "./roster.ts";
import { calculateTopScorers } from "./scorers.ts";
import { calculateGroupStandings } from "./standings.ts";
import { getTournamentOutcome } from "./tournament-outcome.ts";
import type { BracketNodeRow, MatchEvent, MatchRow, MatchStatus, Player, TeamRow, Tournament } from "@/lib/supabase/types";
import type { XlsxSheet } from "@/lib/xlsx";

export type TournamentExportInput = {
  locale?: Locale;
  organizationName: string;
  tournament: Tournament;
  teams: TeamRow[];
  matches: MatchRow[];
  bracketNodes: BracketNodeRow[];
  events: MatchEvent[];
  players: Player[];
  exportedAt?: Date;
};

const tournamentStatusLabels: Record<Tournament["status"], string> = {
  draft: "Tayyorlov",
  active: "Faol",
  completed: "Yakunlangan"
};

const matchStatusLabels: Record<MatchStatus, string> = {
  scheduled: "Rejalashtirilgan",
  live: "Jonli",
  halftime: "Tanaffus",
  completed: "Yakunlangan",
  cancelled: "Bekor qilingan"
};

const eventLabels: Record<MatchEvent["event_type"], string> = {
  goal: "Gol",
  yellow_card: "Sariq kartochka",
  red_card: "Qizil kartochka",
  substitution: "Almashtirish",
  note: "Izoh"
};

export function buildTournamentExportSheets(input: TournamentExportInput): XlsxSheet[] {
  const { tournament, teams, matches, bracketNodes, events, players } = input;
  const { t } = getI18n(input.locale ?? "uz");
  const teamName = new Map(teams.map((team) => [team.id, team.name]));
  const nameOf = (teamId: string | null | undefined) => (teamId ? teamName.get(teamId) ?? t("Noma’lum") : "");
  const outcome = getTournamentOutcome(teams, matches, bracketNodes);
  const completed = matches.filter((match) => match.status === "completed");
  const matchById = new Map(matches.map((match) => [match.id, match]));
  const groups = Array.from(new Set(teams.map((team) => team.group_name))).sort((a, b) => a.localeCompare(b));

  const summary: XlsxSheet = {
    name: t("Turnir"),
    rows: [
      [t("Ma’lumot"), t("Qiymat")],
      [t("Tashkilot"), input.organizationName],
      [t("Turnir"), tournament.name],
      [t("Mavsum"), tournament.season],
      [t("Holat"), t(tournamentStatusLabels[tournament.status])],
      [t("Boshlanish"), tournament.start_date ?? ""],
      [t("Tugash"), tournament.end_date ?? ""],
      [t("Chempion"), outcome.championTeamId ? nameOf(outcome.championTeamId) : ""],
      ...outcome.groupWinners.map((winner): [string, string] => [t("{0} g‘olibi", winner.groupName), nameOf(winner.teamId)]),
      [t("Jamoalar soni"), teams.length],
      [t("O‘yinlar soni"), matches.filter((match) => match.status !== "cancelled").length],
      [t("Yakunlangan o‘yinlar"), completed.length],
      [t("Jami gollar"), completed.reduce((total, match) => total + match.home_score + match.away_score, 0)],
      [t("Eksport vaqti"), formatTashkentDateTime(input.exportedAt ?? new Date())]
    ]
  };

  // A cup that starts with the playoff has no group table: its bracket takes that sheet's place.
  const playoff: XlsxSheet = {
    name: t("Pley-off"),
    rows: [
      [t("Bosqich"), "#", t("Mezbon"), t("Mezbon gol"), t("Mehmon gol"), t("Mehmon"), t("G‘olib")],
      ...summarizePlayoff(bracketNodes, matches, teams).flatMap(({ stage, pairs }) => pairs.map((pair) => [
        t(bracketStageLabels[stage]), pair.slot, pair.home?.name ?? "", pair.homeScore ?? "", pair.awayScore ?? "", pair.away?.name ?? (pair.bye ? t("Avtomatik o‘tish") : ""),
        pair.winnerId ? `${nameOf(pair.winnerId)}${pair.penalties ? t(" (pen.)") : ""}` : ""
      ]))
    ]
  };

  const standings: XlsxSheet = {
    name: t("Guruh jadvali"),
    rows: [
      [t("Guruh"), "#", t("Jamoa"), t("O‘"), t("G‘"), t("D"), t("M"), t("Urilgan"), t("O‘tkazilgan"), t("T/N"), t("Ochko")],
      ...groups.flatMap((group) => calculateGroupStandings(teams, matches, group).map((row) => [
        group, row.rank, row.name, row.played, row.wins, row.draws, row.losses, row.goalsFor, row.goalsAgainst, row.difference, row.points
      ]))
    ]
  };

  const matchRows: XlsxSheet = {
    name: t("O‘yinlar"),
    rows: [
      [t("Tur / bosqich"), t("Sana (Toshkent)"), t("Mezbon"), t("Mezbon gol"), t("Mehmon gol"), t("Mehmon"), t("Holat"), t("Maydon"), t("G‘olib")],
      ...[...matches]
        .sort((a, b) => Date.parse(a.kickoff_at) - Date.parse(b.kickoff_at))
        .map((match) => {
          const played = match.status !== "scheduled" && match.status !== "cancelled";
          return [
            t(getRoundLabel(match.round_number, Boolean(match.bracket_node_id))),
            formatTashkentDateTime(match.kickoff_at),
            nameOf(match.home_team_id),
            played ? match.home_score : "",
            played ? match.away_score : "",
            nameOf(match.away_team_id),
            t(matchStatusLabels[match.status]),
            match.venue ?? "",
            nameOf(match.winner_team_id)
          ];
        })
    ]
  };

  const scorers: XlsxSheet = {
    name: t("To‘purarlar"),
    rows: [
      ["#", t("Futbolchi"), t("Jamoa"), t("Gol")],
      ...calculateTopScorers(events, teams, Number.MAX_SAFE_INTEGER).map((row) => [row.rank, row.playerName, row.teamName, row.goals])
    ]
  };

  const protocol: XlsxSheet = {
    name: t("Protokol"),
    rows: [
      [t("O‘yin"), t("Daqiqa"), t("Hodisa"), t("Jamoa"), t("Futbolchi"), t("Izoh")],
      ...[...events]
        .sort((a, b) => {
          const first = matchById.get(a.match_id);
          const second = matchById.get(b.match_id);
          return (first ? Date.parse(first.kickoff_at) : 0) - (second ? Date.parse(second.kickoff_at) : 0)
            || (a.minute ?? 999) - (b.minute ?? 999)
            || a.created_at.localeCompare(b.created_at);
        })
        .map((event) => {
          const match = matchById.get(event.match_id);
          return [
            match ? `${nameOf(match.home_team_id)} – ${nameOf(match.away_team_id)}` : "",
            event.minute,
            t(eventLabels[event.event_type]),
            nameOf(event.team_id),
            event.player_name,
            event.note ?? ""
          ];
        })
    ]
  };

  const rosters: XlsxSheet = {
    name: t("Tarkiblar"),
    rows: [
      [t("Jamoa"), t("Raqam"), t("Futbolchi"), t("Pozitsiya")],
      ...[...players]
        .sort((a, b) => nameOf(a.team_id).localeCompare(nameOf(b.team_id)) || (a.shirt_number ?? 100) - (b.shirt_number ?? 100) || a.full_name.localeCompare(b.full_name))
        .map((player) => [nameOf(player.team_id), player.shirt_number, player.full_name, player.position ? t(playerPositionLabels[player.position]) : ""])
    ]
  };

  const teamSheet: XlsxSheet = {
    name: t("Jamoalar"),
    rows: [
      [t("Jamoa"), t("Qisqartma"), t("Guruh"), t("Holat")],
      ...teams.map((team) => [team.name, team.short_name, team.group_name, team.is_active ? t("Faol") : t("Arxiv")])
    ]
  };

  return [summary, tournament.start_stage === "playoff" ? playoff : standings, matchRows, scorers, protocol, rosters, teamSheet];
}

export function tournamentExportFilename(tournament: Pick<Tournament, "name" | "season">) {
  const slug = `${tournament.name}-${tournament.season}`
    .toLocaleLowerCase("uz")
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60) || "turnir";
  return `ligalar-${slug}.xlsx`;
}
