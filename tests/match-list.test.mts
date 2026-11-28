import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { countExpectedMatches, filterMatches, findNextOpenMatch, listMatchStages, matchStageKey, sortMatchesByKickoff } from "../lib/match-list.ts";
import { parseScorerNames } from "../lib/scorers.ts";
import type { MatchRow, MatchStatus } from "../lib/supabase/types.ts";

function match(id: string, round: number, kickoff: string, status: MatchStatus = "scheduled", playoff = false): MatchRow {
  return { id, organization_id: "o", tournament_id: "t", home_team_id: `${id}-home`, away_team_id: `${id}-away`, kickoff_at: kickoff, status, home_score: 0, away_score: 0, venue: null, referee_id: null, minute: null, round_number: round, bracket_node_id: playoff ? `node-${id}` : null, winner_team_id: null, created_at: "", updated_at: "" };
}

const schedule = [
  match("final", 93, "2026-10-12T15:00:00.000Z", "scheduled", true),
  match("r2", 2, "2026-10-10T13:00:00.000Z", "completed"),
  match("r1b", 1, "2026-10-09T14:00:00.000Z"),
  match("r1a", 1, "2026-10-09T13:00:00.000Z", "completed"),
  match("semi", 92, "2026-10-11T13:00:00.000Z", "live", true),
  match("r3", 3, "2026-10-11T13:00:00.000Z", "cancelled")
];

describe("match list", () => {
  it("keeps group rounds and playoff stages apart, groups first", () => {
    assert.equal(matchStageKey(match("a", 92, "")), "g92");
    assert.equal(matchStageKey(match("b", 92, "", "scheduled", true)), "p92");
    assert.deepEqual(listMatchStages(schedule), [
      { key: "g1", label: "1-tur" },
      { key: "g2", label: "2-tur" },
      { key: "g3", label: "3-tur" },
      { key: "p92", label: "Yarim final" },
      { key: "p93", label: "Final" }
    ]);
  });

  it("sorts by kickoff and keeps a stable order for the same time", () => {
    assert.deepEqual(sortMatchesByKickoff(schedule).map((item) => item.id), ["r1a", "r1b", "r2", "r3", "semi", "final"]);
  });

  it("filters by stage, result status and team name", () => {
    const names = new Map([["r1b-home", "Phoenix FC"], ["r1b-away", "Apex Stars"]]);
    assert.deepEqual(filterMatches(schedule, { stage: "g1", status: "all", query: "" }, names).map((item) => item.id), ["r1b", "r1a"]);
    assert.deepEqual(filterMatches(schedule, { stage: "all", status: "open", query: "" }, names).map((item) => item.id), ["final", "r1b", "semi"]);
    assert.deepEqual(filterMatches(schedule, { stage: "all", status: "completed", query: "" }, names).map((item) => item.id), ["r2", "r1a"]);
    assert.deepEqual(filterMatches(schedule, { stage: "all", status: "all", query: "  apex " }, names).map((item) => item.id), ["r1b"]);
  });

  it("finds the next match waiting for a result, wrapping around and skipping finished ones", () => {
    const ordered = sortMatchesByKickoff(schedule);
    assert.equal(findNextOpenMatch(ordered, "r1a")?.id, "r1b");
    assert.equal(findNextOpenMatch(ordered, "r1b")?.id, "semi");
    assert.equal(findNextOpenMatch(ordered, "final")?.id, "r1b");
    assert.equal(findNextOpenMatch([match("only", 1, "2026-10-09T13:00:00.000Z")], "only"), null);
    assert.equal(findNextOpenMatch(ordered, "missing")?.id, "r1b");
  });
});

describe("parseScorerNames", () => {
  it("returns one name per goal and drops empty entries", () => {
    assert.deepEqual(parseScorerNames(" Jasur,  Jasur ,Aziz  Karimov,, "), ["Jasur", "Jasur", "Aziz Karimov"]);
    assert.deepEqual(parseScorerNames("Ali; Vali\nGani"), ["Ali", "Vali", "Gani"]);
    assert.deepEqual(parseScorerNames("   "), []);
  });
});

describe("expected match count", () => {
  const team = (group_name: string, is_active = true) => ({ group_name, is_active });
  const played = (status: MatchStatus, playoff = false) => ({ status, bracket_node_id: playoff ? "node" : null });
  const node = (stage: "quarterfinal" | "semifinal" | "final", home: string | null, away: string | null) => ({ stage, home_team_id: home, away_team_id: away });
  const sixTeams = Array.from({ length: 6 }, () => team("A guruhi"));

  it("counts the whole round robin, not only the matches created so far", () => {
    // One hand-added match played before the draw: 1/15, not 1/1.
    assert.equal(countExpectedMatches({ status: "draft", startStage: "group", teams: sixTeams, matches: [played("completed")], bracketNodes: [] }), 15);
    // Two groups of three and four, a withdrawn team left out: 3 + 6.
    const groups = [...Array.from({ length: 3 }, () => team("A guruhi")), ...Array.from({ length: 4 }, () => team("B guruhi")), team("B guruhi", false)];
    assert.equal(countExpectedMatches({ status: "active", startStage: "group", teams: groups, matches: [], bracketNodes: [] }), 9);
  });

  it("never counts fewer than the matches created and ignores cancelled ones", () => {
    const matches = [...Array.from({ length: 16 }, () => played("scheduled")), played("cancelled")];
    assert.equal(countExpectedMatches({ status: "active", startStage: "group", teams: sixTeams, matches, bracketNodes: [] }), 16);
  });

  it("adds the playoff pairs once the bracket exists, without the byes", () => {
    // 6 teams in 8 slots: two quarterfinal byes, so 2 + 2 + 1 playoff matches.
    const bracket = [node("quarterfinal", "a", null), node("quarterfinal", "b", "c"), node("quarterfinal", "d", "e"), node("quarterfinal", "f", null), node("semifinal", "a", null), node("semifinal", "f", null), node("final", null, null)];
    const matches = [...Array.from({ length: 15 }, () => played("completed")), played("scheduled", true)];
    assert.equal(countExpectedMatches({ status: "active", startStage: "group", teams: sixTeams, matches, bracketNodes: bracket }), 20);
  });

  it("counts one match per eliminated team in a playoff-start cup", () => {
    assert.equal(countExpectedMatches({ status: "draft", startStage: "playoff", teams: Array.from({ length: 7 }, () => team("A guruhi")), matches: [], bracketNodes: [] }), 6);
  });

  it("counts what was played once the tournament is completed", () => {
    assert.equal(countExpectedMatches({ status: "completed", startStage: "group", teams: sixTeams, matches: [played("completed"), played("completed"), played("cancelled")], bracketNodes: [] }), 2);
  });
});
