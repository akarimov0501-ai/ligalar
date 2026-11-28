import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { calculateGroupStandings } from "../lib/standings.ts";
import type { Match, Team } from "../lib/supabase/types.ts";

function team(id: string, name: string, active = true): Team {
  return {
    id,
    organization_id: "org-1",
    tournament_id: "tournament-1",
    name,
    short_name: name.slice(0, 3).toUpperCase(),
    group_name: "A guruhi",
    crest_url: null,
    is_active: active,
    created_at: "2026-01-01T00:00:00.000Z"
  };
}

function match(id: string, homeTeamId: string, awayTeamId: string, homeScore: number, awayScore: number): Match {
  return {
    id,
    organization_id: "org-1",
    tournament_id: "tournament-1",
    home_team_id: homeTeamId,
    away_team_id: awayTeamId,
    kickoff_at: "2026-09-01T12:00:00.000Z",
    status: "completed",
    home_score: homeScore,
    away_score: awayScore,
    venue: null,
    referee_id: null,
    minute: null,
    created_at: "2026-09-01T00:00:00.000Z"
  };
}

describe("calculateGroupStandings", () => {
  it("uses goal difference before goals scored when points are equal", () => {
    const teams = [team("a", "Alpha"), team("b", "Bravo"), team("c", "Charlie")];
    const matches = [
      match("m1", "a", "c", 4, 0),
      match("m2", "b", "c", 6, 5)
    ];

    const standings = calculateGroupStandings(teams, matches, "A guruhi");

    assert.equal(standings[0].teamId, "a");
    assert.equal(standings[0].points, 3);
    assert.equal(standings[0].difference, 4);
    assert.equal(standings[0].goalsFor, 4);
    assert.equal(standings[1].teamId, "b");
    assert.equal(standings[1].points, 3);
    assert.equal(standings[1].difference, 1);
    assert.equal(standings[1].goalsFor, 6);
  });

  it("keeps historical results against archived teams without showing the archived team", () => {
    const teams = [team("a", "Alpha"), team("b", "Bravo", false), team("c", "Charlie")];
    const matches = [
      match("m1", "a", "b", 2, 0),
      match("m2", "a", "c", 1, 1)
    ];

    const standings = calculateGroupStandings(teams, matches, "A guruhi");
    const alpha = standings.find((row) => row.teamId === "a");

    assert.deepEqual(standings.map((row) => row.teamId).sort(), ["a", "c"]);
    assert.ok(alpha);
    assert.equal(alpha.played, 2);
    assert.equal(alpha.wins, 1);
    assert.equal(alpha.draws, 1);
    assert.equal(alpha.goalsFor, 3);
    assert.equal(alpha.goalsAgainst, 1);
    assert.equal(alpha.difference, 2);
    assert.equal(alpha.points, 4);
  });

  it("ignores completed playoff matches", () => {
    const teams = [team("a", "Alpha"), team("b", "Bravo")];
    const playoff = { ...match("final", "a", "b", 2, 1), bracket_node_id: "node-final" };

    const standings = calculateGroupStandings(teams, [playoff], "A guruhi");

    assert.equal(standings[0].played, 0);
    assert.equal(standings[1].played, 0);
    assert.equal(standings[0].points, 0);
    assert.equal(standings[1].points, 0);
  });

  it("ignores unfinished matches", () => {
    const teams = [team("a", "Alpha"), team("b", "Bravo")];
    const scheduled = {
      ...match("m1", "a", "b", 9, 0),
      status: "scheduled" as const
    };

    const standings = calculateGroupStandings(teams, [scheduled], "A guruhi");

    assert.equal(standings[0].played, 0);
    assert.equal(standings[1].played, 0);
    assert.equal(standings[0].points, 0);
    assert.equal(standings[1].points, 0);
  });

  it("splits teams level on points and goals by their match against each other, not by name", () => {
    const teams = [team("a", "Alpha"), team("b", "Bravo"), team("c", "Charlie"), team("d", "Delta")];
    const matches = [
      match("1", "b", "a", 1, 0),
      match("2", "a", "c", 2, 1),
      match("3", "a", "d", 1, 1),
      match("4", "b", "c", 1, 1),
      match("5", "d", "b", 2, 1),
      match("6", "c", "d", 0, 0)
    ];
    // Alpha and Bravo: 4 points, 3:3 each; Bravo won their match.
    assert.deepEqual(calculateGroupStandings(teams, matches, "A guruhi").map((row) => row.name), ["Delta", "Bravo", "Alpha", "Charlie"]);
  });
});
