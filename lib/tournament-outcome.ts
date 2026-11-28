// Relative .ts imports keep this module runnable under `node --test`.
import { calculateGroupStandings } from "./standings.ts";
import type { BracketNodeRow, Match, Team } from "@/lib/supabase/types";

export type GroupWinner = { groupName: string; teamId: string };

export type TournamentOutcome = {
  // Every scheduled match is decided (and the playoff final, if there is a bracket).
  finished: boolean;
  championTeamId: string | null;
  groupWinners: GroupWinner[];
};

export function getTournamentOutcome(teams: Team[], matches: Match[], bracketNodes: Pick<BracketNodeRow, "id" | "stage">[]): TournamentOutcome {
  const playable = matches.filter((match) => match.status !== "cancelled");
  const allDecided = playable.length > 0 && playable.every((match) => match.status === "completed");

  const groups = Array.from(new Set(teams.filter((team) => team.is_active !== false).map((team) => team.group_name))).sort((a, b) => a.localeCompare(b));
  const groupWinners = allDecided
    ? groups.flatMap((groupName) => {
        const leader = calculateGroupStandings(teams, matches, groupName)[0];
        return leader && leader.played > 0 ? [{ groupName, teamId: leader.teamId }] : [];
      })
    : [];

  const finalNode = bracketNodes.find((node) => node.stage === "final");
  if (finalNode) {
    const finalMatch = matches.find((match) => match.bracket_node_id === finalNode.id);
    const finalDecided = finalMatch?.status === "completed";
    return {
      finished: allDecided && finalDecided,
      championTeamId: finalDecided ? finalMatch.winner_team_id ?? decidedWinner(finalMatch) : null,
      groupWinners
    };
  }

  return {
    finished: allDecided,
    championTeamId: allDecided && groupWinners.length === 1 ? groupWinners[0].teamId : null,
    groupWinners
  };
}

function decidedWinner(match: Match) {
  if (match.home_score > match.away_score) return match.home_team_id;
  if (match.away_score > match.home_score) return match.away_team_id;
  return null;
}
