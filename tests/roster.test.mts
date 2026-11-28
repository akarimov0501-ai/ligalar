import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { calculateTopScorers } from "../lib/scorers.ts";
import { describeRosterError, validatePlayerDraft } from "../lib/roster.ts";

const teams = [{ id: "t1", name: "Apex Stars" }, { id: "t2", name: "Phoenix FC" }];

describe("top scorers", () => {
  it("counts only goals, groups by team + player and ranks ties equally", () => {
    const events = [
      { team_id: "t1", player_name: "Ali", event_type: "goal" as const },
      { team_id: "t1", player_name: " ali ", event_type: "goal" as const },
      { team_id: "t2", player_name: "Vali", event_type: "goal" as const },
      { team_id: "t2", player_name: "Sami", event_type: "goal" as const },
      { team_id: "t2", player_name: "Vali", event_type: "yellow_card" as const }
    ];
    const result = calculateTopScorers(events, teams);
    assert.deepEqual(result.map((row) => [row.rank, row.playerName, row.goals]), [[1, "Ali", 2], [2, "Sami", 1], [2, "Vali", 1]]);
    assert.equal(result[0].teamName, "Apex Stars");
  });
  it("respects the limit", () => {
    const events = ["A", "B", "C"].map((name) => ({ team_id: "t1", player_name: name, event_type: "goal" as const }));
    assert.equal(calculateTopScorers(events, teams, 2).length, 2);
  });
});

describe("player validation", () => {
  it("normalizes names and accepts empty optional fields", () => {
    const result = validatePlayerDraft({ fullName: "  Jasur   Umarov ", shirtNumber: "", position: "" });
    assert.deepEqual(result, { ok: true, value: { full_name: "Jasur Umarov", shirt_number: null, position: null } });
  });
  it("rejects blank names and bad shirt numbers", () => {
    assert.equal(validatePlayerDraft({ fullName: " ", shirtNumber: "", position: "" }).ok, false);
    for (const shirtNumber of ["0", "100", "1.5", "abc"]) {
      assert.equal(validatePlayerDraft({ fullName: "Ali", shirtNumber, position: "" }).ok, false, shirtNumber);
    }
  });
  it("maps database errors to Uzbek messages", () => {
    assert.match(describeRosterError({ message: "roster_limit_reached" }), /limit/);
    assert.match(describeRosterError({ code: "23505", message: "dup" }), /band/);
  });
});
