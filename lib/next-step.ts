// Relative .ts imports keep this module runnable under `node --test`.
import { isOpenMatch } from "./match-list.ts";
import type { BracketNodeRow, MatchRow, TournamentStartStage, TournamentStatus } from "@/lib/supabase/types";

// The organizer's path through a tournament, shown as numbered steps on /manage.
export const organizerSteps = ["Jamoalar", "O‘yin jadvali", "Boshlash", "Natijalar", "Pley-off", "Yakunlash"] as const;

export type NextStep =
  | { key: "add_teams"; step: 1; teamCount: number }
  | { key: "set_dates"; step: 2 }
  | { key: "draw"; step: 2 }
  | { key: "bracket"; step: 2 }
  | { key: "start"; step: 3 }
  | { key: "results"; step: 4; match: MatchRow; pendingCount: number }
  | { key: "schedule_playoff"; step: 5; node: BracketNodeRow }
  | { key: "playoff_results"; step: 5; match: MatchRow };

export type NextStepInput = {
  status: TournamentStatus;
  // A playoff-start tournament draws its bracket instead of a group schedule.
  startStage: TournamentStartStage;
  startDate: string | null;
  activeTeamCount: number;
  matches: MatchRow[];
  bracketNodes: BracketNodeRow[];
  // getTournamentOutcome().finished: the tournament is ready to be completed (or to get a playoff).
  finished: boolean;
};

function byKickoff(first: MatchRow, second: MatchRow) {
  return Date.parse(first.kickoff_at) - Date.parse(second.kickoff_at);
}

// The single most useful action for the organizer right now, or null when there is nothing to
// prompt (completed tournament, or the outcome panel already offers the finish/playoff choice).
export function getNextStep(input: NextStepInput): NextStep | null {
  if (input.status === "completed" || input.finished) return null;
  const playable = input.matches.filter((match) => match.status !== "cancelled");

  if (playable.length === 0 && input.bracketNodes.length === 0) {
    if (input.activeTeamCount < 2) return input.status === "draft" ? { key: "add_teams", step: 1, teamCount: input.activeTeamCount } : null;
    if (!input.startDate) return { key: "set_dates", step: 2 };
    return input.startStage === "playoff" ? { key: "bracket", step: 2 } : { key: "draw", step: 2 };
  }
  if (input.status === "draft") return { key: "start", step: 3 };

  const openGroupMatches = playable.filter((match) => !match.bracket_node_id && isOpenMatch(match)).sort(byKickoff);
  if (openGroupMatches.length > 0) return { key: "results", step: 4, match: openGroupMatches[0], pendingCount: openGroupMatches.length };

  const scheduledNodes = new Set(playable.filter((match) => match.bracket_node_id).map((match) => match.bracket_node_id));
  const stageOrder = ["round_of_16", "quarterfinal", "semifinal", "final"];
  const readyNode = [...input.bracketNodes]
    .sort((first, second) => stageOrder.indexOf(first.stage) - stageOrder.indexOf(second.stage) || first.slot_number - second.slot_number)
    .find((node) => node.home_team_id && node.away_team_id && !scheduledNodes.has(node.id));
  const openPlayoffMatch = playable.filter((match) => match.bracket_node_id && isOpenMatch(match)).sort(byKickoff)[0];
  // Pairs of the current stage get a date first (both semifinals are usually set together), then results.
  const nodeStage = new Map(input.bracketNodes.map((item) => [item.id, item.stage]));
  const openStage = openPlayoffMatch ? stageOrder.indexOf(nodeStage.get(openPlayoffMatch.bracket_node_id ?? "") ?? "final") : Infinity;
  if (readyNode && stageOrder.indexOf(readyNode.stage) <= openStage) return { key: "schedule_playoff", step: 5, node: readyNode };
  if (openPlayoffMatch) return { key: "playoff_results", step: 5, match: openPlayoffMatch };
  return null;
}
