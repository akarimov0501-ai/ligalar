// Relative .ts imports keep this module runnable under `node --test`.
import { countBracketMatches, getRoundLabel } from "./bracket.ts";
import { countRoundRobin } from "./draw.ts";
import type { BracketNodeRow, MatchRow, TeamRow, TournamentStartStage, TournamentStatus } from "@/lib/supabase/types";

type ListedMatch = Pick<MatchRow, "id" | "status" | "round_number" | "bracket_node_id" | "kickoff_at" | "home_team_id" | "away_team_id">;

// While a match is open its score follows the protocol (record_match_event / delete_match_event).
export function isOpenMatch(match: Pick<MatchRow, "status">) {
  return match.status === "scheduled" || match.status === "live" || match.status === "halftime";
}

export function getMatchStatusLabel(status: MatchRow["status"]) {
  if (status === "completed") return "Yakunlangan";
  if (status === "live") return "Jonli";
  if (status === "halftime") return "Tanaffus";
  if (status === "cancelled") return "Bekor qilingan";
  return "Rejalashtirilgan";
}

// Group rounds and playoff stages are both stored as round numbers (playoffs use 90+),
// so the key also says which kind it is.
export function matchStageKey(match: Pick<MatchRow, "round_number" | "bracket_node_id">) {
  return `${match.bracket_node_id ? "p" : "g"}${match.round_number}`;
}

export type MatchStage = { key: string; label: string };

// Group rounds first, then the playoff stages, each in round order.
export function listMatchStages(matches: ListedMatch[]): MatchStage[] {
  const stages = new Map<string, { roundNumber: number; isPlayoff: boolean }>();
  for (const match of matches) stages.set(matchStageKey(match), { roundNumber: match.round_number, isPlayoff: Boolean(match.bracket_node_id) });
  return Array.from(stages.entries())
    .sort(([, first], [, second]) => Number(first.isPlayoff) - Number(second.isPlayoff) || first.roundNumber - second.roundNumber)
    .map(([key, stage]) => ({ key, label: getRoundLabel(stage.roundNumber, stage.isPlayoff) }));
}

export function sortMatchesByKickoff<T extends ListedMatch>(matches: T[]): T[] {
  return [...matches].sort((first, second) => first.kickoff_at.localeCompare(second.kickoff_at) || matchStageKey(first).localeCompare(matchStageKey(second)) || first.id.localeCompare(second.id));
}

export type MatchStatusFilter = "all" | "open" | "completed";

export type MatchFilter = {
  stage: string;
  status: MatchStatusFilter;
  query: string;
};

export function filterMatches<T extends ListedMatch>(matches: T[], filter: MatchFilter, teamNames: Map<string, string>): T[] {
  const query = filter.query.trim().toLocaleLowerCase();
  return matches.filter((match) => {
    if (filter.stage !== "all" && matchStageKey(match) !== filter.stage) return false;
    if (filter.status === "open" && !isOpenMatch(match)) return false;
    if (filter.status === "completed" && match.status !== "completed") return false;
    if (!query) return true;
    const names = `${teamNames.get(match.home_team_id) ?? ""} ${teamNames.get(match.away_team_id) ?? ""}`.toLocaleLowerCase();
    return names.includes(query);
  });
}

// The next match waiting for a result after `currentId` in list order, wrapping around.
export function findNextOpenMatch<T extends ListedMatch>(ordered: T[], currentId: string): T | null {
  const start = ordered.findIndex((match) => match.id === currentId);
  for (let step = 1; step <= ordered.length; step += 1) {
    const candidate = ordered[(Math.max(start, 0) + step) % ordered.length];
    if (candidate.id !== currentId && isOpenMatch(candidate)) return candidate;
  }
  return null;
}

export type ExpectedMatchesInput = {
  status: TournamentStatus;
  startStage: TournamentStartStage;
  teams: Array<Pick<TeamRow, "group_name" | "is_active">>;
  matches: Array<Pick<MatchRow, "status" | "bracket_node_id">>;
  bracketNodes: Array<Pick<BracketNodeRow, "stage" | "home_team_id" | "away_team_id">>;
};

// Matches the tournament is expected to play, for the progress bar. The matches created so far can
// be fewer (one match added by hand before the draw would read 1/1, 100%), so until the playoff is
// built the group stage counts as a single round robin of the active teams in their groups, and a
// playoff-start cup as one match per eliminated team. A completed tournament counts what was played.
export function countExpectedMatches({ status, startStage, teams, matches, bracketNodes }: ExpectedMatchesInput) {
  const counted = matches.filter((match) => match.status !== "cancelled");
  if (status === "completed") return counted.length;
  const groupMatches = counted.filter((match) => !match.bracket_node_id).length;
  const playoffMatches = counted.length - groupMatches;
  const activeTeams = teams.filter((team) => team.is_active !== false);
  let expectedGroup = 0;
  let expectedPlayoff = 0;
  if (bracketNodes.length > 0) expectedPlayoff = countBracketMatches(bracketNodes);
  else if (startStage === "playoff") expectedPlayoff = Math.max(0, activeTeams.length - 1);
  else {
    const groupSizes = new Map<string, number>();
    for (const team of activeTeams) groupSizes.set(team.group_name, (groupSizes.get(team.group_name) ?? 0) + 1);
    expectedGroup = countRoundRobin([...groupSizes.values()]).matches;
  }
  return Math.max(groupMatches, expectedGroup) + Math.max(playoffMatches, expectedPlayoff);
}
