import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { listManageTabs, manageTabSearch, resolveManageTab } from "../lib/manage-tabs.ts";

describe("listManageTabs", () => {
  it("shows the playoff and codes sections only when they apply", () => {
    assert.deepEqual(listManageTabs({ showPlayoff: true, showCodes: true }), ["overview", "teams", "matches", "playoff", "codes"]);
    assert.deepEqual(listManageTabs({ showPlayoff: false, showCodes: true }), ["overview", "teams", "matches", "codes"]);
    assert.deepEqual(listManageTabs({ showPlayoff: true, showCodes: false }), ["overview", "teams", "matches", "playoff"]);
  });
});

describe("resolveManageTab", () => {
  const available = listManageTabs({ showPlayoff: false, showCodes: true });

  it("keeps a tab that is shown", () => {
    assert.equal(resolveManageTab("matches", available), "matches");
    assert.equal(resolveManageTab("codes", available), "codes");
  });

  it("falls back to the overview for a missing, unknown or hidden tab", () => {
    assert.equal(resolveManageTab(undefined, available), "overview");
    assert.equal(resolveManageTab("", available), "overview");
    assert.equal(resolveManageTab("stats", available), "overview");
    assert.equal(resolveManageTab("playoff", available), "overview");
  });
});

describe("manageTabSearch", () => {
  it("sets the tab and keeps the tournament", () => {
    assert.equal(manageTabSearch("?tournament=abc", "teams"), "?tournament=abc&tab=teams");
    assert.equal(manageTabSearch("?tournament=abc&tab=teams", "matches"), "?tournament=abc&tab=matches");
  });

  it("drops the parameter for the overview", () => {
    assert.equal(manageTabSearch("?tournament=abc&tab=teams", "overview"), "?tournament=abc");
    assert.equal(manageTabSearch("?tab=codes", "overview"), "");
  });
});
