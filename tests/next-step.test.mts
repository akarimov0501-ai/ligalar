import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { getNextStep, type NextStepInput } from "../lib/next-step.ts";
import type { BracketNodeRow, MatchRow, MatchStatus } from "../lib/supabase/types.ts";

function match(id: string, kickoff: string, status: MatchStatus = "scheduled", nodeId: string | null = null): MatchRow {
  return { id, organization_id: "o", tournament_id: "t", home_team_id: `${id}-home`, away_team_id: `${id}-away`, kickoff_at: kickoff, status, home_score: 0, away_score: 0, venue: null, referee_id: null, minute: null, round_number: nodeId ? 92 : 1, bracket_node_id: nodeId, winner_team_id: null, created_at: "", updated_at: "" };
}

function node(id: string, stage: BracketNodeRow["stage"], slot: number, teams: [string | null, string | null]): BracketNodeRow {
  return { id, organization_id: "o", tournament_id: "t", stage, slot_number: slot, home_team_id: teams[0], away_team_id: teams[1], next_node_id: null, next_slot: null, created_at: "", updated_at: "" };
}

const base: NextStepInput = { status: "draft", startStage: "group", startDate: "2026-10-12", activeTeamCount: 8, matches: [], bracketNodes: [], finished: false };

describe("getNextStep", () => {
  it("walks a new tournament from teams to the schedule and the start", () => {
    assert.deepEqual(getNextStep({ ...base, activeTeamCount: 1 }), { key: "add_teams", step: 1, teamCount: 1 });
    assert.deepEqual(getNextStep({ ...base, startDate: null }), { key: "set_dates", step: 2 });
    assert.deepEqual(getNextStep(base), { key: "draw", step: 2 });
    assert.deepEqual(getNextStep({ ...base, matches: [match("m1", "2026-10-12T13:00:00Z")] }), { key: "start", step: 3 });
  });

  it("sends a playoff-start cup to the bracket draw, then to the start and the playoff dates", () => {
    const cup: NextStepInput = { ...base, startStage: "playoff" };
    assert.deepEqual(getNextStep({ ...cup, activeTeamCount: 1 }), { key: "add_teams", step: 1, teamCount: 1 });
    assert.deepEqual(getNextStep({ ...cup, startDate: null }), { key: "set_dates", step: 2 });
    assert.deepEqual(getNextStep(cup), { key: "bracket", step: 2 });
    const nodes = [node("final", "final", 1, [null, null]), node("s1", "semifinal", 1, ["a", "d"]), node("s2", "semifinal", 2, ["b", "c"])];
    assert.deepEqual(getNextStep({ ...cup, bracketNodes: nodes }), { key: "start", step: 3 });
    const scheduled = getNextStep({ ...cup, status: "active", bracketNodes: nodes });
    assert.equal(scheduled?.key === "schedule_playoff" && scheduled.node.id, "s1");
  });

  it("points to the earliest group match still waiting for a result", () => {
    const matches = [match("late", "2026-10-15T13:00:00Z"), match("done", "2026-10-11T13:00:00Z", "completed"), match("early", "2026-10-12T13:00:00Z"), match("off", "2026-10-10T13:00:00Z", "cancelled")];
    const step = getNextStep({ ...base, status: "active", matches });
    assert.equal(step?.key, "results");
    assert.equal(step?.key === "results" && step.match.id, "early");
    assert.equal(step?.key === "results" && step.pendingCount, 2);
  });

  it("dates every pair of a playoff stage, then asks for its results, then the next stage", () => {
    const nodes = [node("final", "final", 1, [null, null]), node("s1", "semifinal", 1, ["a", "d"]), node("s2", "semifinal", 2, ["b", "c"])];
    const groupDone = match("g", "2026-10-11T13:00:00Z", "completed");
    const step = (matches: MatchRow[], bracket = nodes) => getNextStep({ ...base, status: "active", matches: [groupDone, ...matches], bracketNodes: bracket });
    const first = step([]);
    assert.equal(first?.key === "schedule_playoff" && first.node.id, "s1");
    const second = step([match("semi1", "2026-10-13T13:00:00Z", "scheduled", "s1")]);
    assert.equal(second?.key === "schedule_playoff" && second.node.id, "s2");
    const results = step([match("semi1", "2026-10-13T13:00:00Z", "scheduled", "s1"), match("semi2", "2026-10-13T15:00:00Z", "scheduled", "s2")]);
    assert.equal(results?.key === "playoff_results" && results.match.id, "semi1");
    const withFinalists = nodes.map((item) => item.id === "final" ? { ...item, home_team_id: "a", away_team_id: "b" } : item);
    const final = step([match("semi1", "2026-10-13T13:00:00Z", "completed", "s1"), match("semi2", "2026-10-13T15:00:00Z", "completed", "s2")], withFinalists);
    assert.equal(final?.key === "schedule_playoff" && final.node.id, "final");
  });

  it("stays quiet once the outcome panel takes over or the tournament is completed", () => {
    assert.equal(getNextStep({ ...base, status: "active", finished: true, matches: [match("g", "2026-10-11T13:00:00Z", "completed")] }), null);
    assert.equal(getNextStep({ ...base, status: "completed" }), null);
  });
});
