import type { MatchEvent, TeamRow } from "@/lib/supabase/types";

export type TopScorer = {
  rank: number;
  playerName: string;
  teamId: string;
  teamName: string;
  goals: number;
};

type ScorerEvent = Pick<MatchEvent, "team_id" | "player_name" | "event_type">;
type ScorerTeam = Pick<TeamRow, "id" | "name">;

// Goal scorers typed in the result form: one name per goal, separated by commas
// ("Jasur, Jasur, Aziz" is a brace for Jasur and one goal for Aziz).
export function parseScorerNames(value: string): string[] {
  return value.split(/[,;\n]/).map((name) => name.trim().replace(/\s+/g, " ")).filter(Boolean);
}

export function calculateTopScorers(events: ScorerEvent[], teams: ScorerTeam[], limit = 10): TopScorer[] {
  const teamNames = new Map(teams.map((team) => [team.id, team.name]));
  const tally = new Map<string, Omit<TopScorer, "rank">>();

  for (const event of events) {
    if (event.event_type !== "goal") continue;
    const playerName = event.player_name.trim();
    if (!playerName) continue;

    const key = `${event.team_id}:${playerName.toLowerCase()}`;
    const existing = tally.get(key);
    if (existing) existing.goals += 1;
    else tally.set(key, { playerName, teamId: event.team_id, teamName: teamNames.get(event.team_id) ?? "Noma’lum", goals: 1 });
  }

  const sorted = Array.from(tally.values()).sort(
    (a, b) => b.goals - a.goals || a.playerName.localeCompare(b.playerName, "uz") || a.teamName.localeCompare(b.teamName, "uz")
  );

  let previousGoals = -1;
  let previousRank = 0;
  return sorted.slice(0, limit).map((entry, index) => {
    const rank = entry.goals === previousGoals ? previousRank : index + 1;
    previousGoals = entry.goals;
    previousRank = rank;
    return { rank, ...entry };
  });
}
