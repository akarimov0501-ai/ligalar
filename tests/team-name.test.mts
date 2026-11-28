import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { suggestShortName } from "../lib/team-name.ts";

describe("suggestShortName", () => {
  it("takes the first three letters of the first meaningful word", () => {
    assert.equal(suggestShortName("Chilonzor FC"), "CHI");
    assert.equal(suggestShortName("FC Bunyodkor"), "BUN");
    assert.equal(suggestShortName("  yunusobod yulduzi "), "YUN");
    assert.equal(suggestShortName("G‘alaba FC"), "GAL");
    assert.equal(suggestShortName("Олимп"), "ОЛИ");
  });

  it("falls back to a generic word or nothing", () => {
    assert.equal(suggestShortName("FC"), "FC");
    assert.equal(suggestShortName("   "), "");
    assert.equal(suggestShortName("A"), "A");
  });

  it("picks a free short name when the suggestion is taken", () => {
    assert.equal(suggestShortName("Test 02", ["TES"]), "T02");
    assert.equal(suggestShortName("Paxtakor 2", ["pax"]), "PA2");
    assert.equal(suggestShortName("Real Sociedad", ["REA"]), "RS");
    assert.equal(suggestShortName("Test 02", ["TES", "T02"]), "TES2");
    assert.equal(suggestShortName("Chilonzor FC", ["TES"]), "CHI");
  });
});
