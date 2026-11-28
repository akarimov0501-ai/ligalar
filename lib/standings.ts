import type { Match, Team } from "@/lib/supabase/types";

export type CalculatedStanding = {
  teamId: string;
  rank: number;
  name: string;
  shortName: string;
  groupName: string;
  played: number;
  wins: number;
  draws: number;
  losses: number;
  goalsFor: number;
  goalsAgainst: number;
  difference: number;
  points: number;
  form: Array<"G" | "D" | "M">;
};

export function calculateGroupStandings(teams: Team[], matches: Match[], groupName: string): CalculatedStanding[] {
  const groupTeams = teams.filter((team) => team.group_name === groupName);
  const activeTeamIds = new Set(
    groupTeams.filter((team) => team.is_active !== false).map((team) => team.id)
  );

  const rows = new Map(
    groupTeams.map((team) => [
      team.id,
      {
        teamId: team.id,
        rank: 0,
        name: team.name,
        shortName: team.short_name,
        groupName: team.group_name,
        played: 0,
        wins: 0,
        draws: 0,
        losses: 0,
        goalsFor: 0,
        goalsAgainst: 0,
        difference: 0,
        points: 0,
        form: [] as Array<"G" | "D" | "M">
      }
    ])
  );

  const completedMatches = matches
    .filter((match) => match.status === "completed" && !match.bracket_node_id)
    .sort((first, second) => new Date(first.kickoff_at).getTime() - new Date(second.kickoff_at).getTime());

  completedMatches.forEach((match) => {
    const home = rows.get(match.home_team_id);
    const away = rows.get(match.away_team_id);
    if (!home || !away) return;

    home.played += 1;
    away.played += 1;
    home.goalsFor += match.home_score;
    home.goalsAgainst += match.away_score;
    away.goalsFor += match.away_score;
    away.goalsAgainst += match.home_score;

    const homeResult = match.home_score > match.away_score ? "G" : match.home_score < match.away_score ? "M" : "D";
    const awayResult = homeResult === "G" ? "M" : homeResult === "M" ? "G" : "D";
    home.form.push(homeResult);
    away.form.push(awayResult);

    if (homeResult === "G") {
      home.wins += 1;
      away.losses += 1;
      home.points += 3;
    } else if (awayResult === "G") {
      away.wins += 1;
      home.losses += 1;
      away.points += 3;
    } else {
      home.draws += 1;
      away.draws += 1;
      home.points += 1;
      away.points += 1;
    }
  });

  const activeRows = Array.from(rows.values())
    .filter((row) => activeTeamIds.has(row.teamId))
    .map((row) => ({
      ...row,
      difference: row.goalsFor - row.goalsAgainst,
      form: row.form.slice(-5)
    }));

  activeRows.sort((first, second) => {
    if (second.points !== first.points) return second.points - first.points;
    if (second.difference !== first.difference) return second.difference - first.difference;
    return second.goalsFor - first.goalsFor;
  });

  // Teams level on points, goal difference and goals scored are split by the matches between
  // them (points, goal difference, goals scored in those games); only then by name.
  for (let start = 0; start < activeRows.length;) {
    let end = start + 1;
    const lead = activeRows[start];
    while (end < activeRows.length && activeRows[end].points === lead.points && activeRows[end].difference === lead.difference && activeRows[end].goalsFor === lead.goalsFor) end += 1;
    if (end - start > 1) {
      const tied = activeRows.slice(start, end);
      const record = headToHead(new Set(tied.map((row) => row.teamId)), completedMatches);
      tied.sort((first, second) => {
        const a = record.get(first.teamId)!;
        const b = record.get(second.teamId)!;
        if (b.points !== a.points) return b.points - a.points;
        if (b.goalsFor - b.goalsAgainst !== a.goalsFor - a.goalsAgainst) return (b.goalsFor - b.goalsAgainst) - (a.goalsFor - a.goalsAgainst);
        if (b.goalsFor !== a.goalsFor) return b.goalsFor - a.goalsFor;
        return first.name.localeCompare(second.name);
      });
      activeRows.splice(start, tied.length, ...tied);
    }
    start = end;
  }

  activeRows.forEach((row, index) => {
    row.rank = index + 1;
  });

  return activeRows;
}

// Points and goals of each tied team in the matches among the tied teams only.
function headToHead(teamIds: Set<string>, matches: Match[]) {
  const record = new Map(Array.from(teamIds, (teamId) => [teamId, { points: 0, goalsFor: 0, goalsAgainst: 0 }]));
  for (const match of matches) {
    if (!teamIds.has(match.home_team_id) || !teamIds.has(match.away_team_id)) continue;
    const home = record.get(match.home_team_id)!;
    const away = record.get(match.away_team_id)!;
    home.goalsFor += match.home_score;
    home.goalsAgainst += match.away_score;
    away.goalsFor += match.away_score;
    away.goalsAgainst += match.home_score;
    if (match.home_score > match.away_score) home.points += 3;
    else if (match.away_score > match.home_score) away.points += 3;
    else {
      home.points += 1;
      away.points += 1;
    }
  }
  return record;
}
