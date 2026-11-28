import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { withTournament } from "../lib/tournament-link.ts";

describe("withTournament", () => {
  it("adds the tournament to a plain path", () => {
    assert.equal(withTournament("/manage", "abc"), "/manage?tournament=abc");
  });

  it("keeps existing parameters and the hash", () => {
    assert.equal(withTournament("/manage?result=m1", "abc"), "/manage?result=m1&tournament=abc");
    assert.equal(withTournament("/schedule#table", "abc"), "/schedule?tournament=abc#table");
  });

  it("leaves the link alone without a tournament", () => {
    assert.equal(withTournament("/manage", null), "/manage");
    assert.equal(withTournament("/schedule", undefined), "/schedule");
  });
});
