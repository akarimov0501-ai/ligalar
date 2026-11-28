import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { getSafeNextPath } from "../lib/redirects.ts";

describe("authentication return paths", () => {
  it("preserves a protected destination and its query after MFA", () => {
    assert.equal(getSafeNextPath("/manage?tournament=abc"), "/manage?tournament=abc");
    assert.equal(getSafeNextPath("/schedule"), "/schedule");
    assert.equal(getSafeNextPath("/admin"), "/admin");
  });
  it("rejects MFA loops, external URLs and encoded URL separators", () => {
    for (const path of ["/mfa", "/mfa?next=/mfa", "//example.com", "/manage%5c%5cexample.com", "/manage/../../login", "/dashboard%0aLocation:evil"]) {
      assert.equal(getSafeNextPath(path), "/dashboard", path);
    }
  });
});
