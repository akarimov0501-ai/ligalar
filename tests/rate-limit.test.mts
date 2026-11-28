import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createRateLimiter, getClientIp } from "../lib/rate-limit.ts";

describe("createRateLimiter", () => {
  it("blocks after the limit and reopens when the window ends", () => {
    const check = createRateLimiter({ limit: 2, windowMs: 60_000 });
    assert.deepEqual(check("ip", 0), { allowed: true });
    assert.deepEqual(check("ip", 1_000), { allowed: true });
    assert.deepEqual(check("ip", 2_000), { allowed: false, retryAfterSeconds: 58 });
    assert.deepEqual(check("other", 2_000), { allowed: true });
    assert.deepEqual(check("ip", 60_000), { allowed: true });
  });

  it("stays bounded in memory", () => {
    const check = createRateLimiter({ limit: 1, windowMs: 60_000, maxKeys: 2 });
    check("a", 0);
    check("b", 0);
    check("c", 0);
    assert.deepEqual(check("a", 0), { allowed: true });
  });
});

describe("getClientIp", () => {
  it("uses the first forwarded address", () => {
    assert.equal(getClientIp(new Headers({ "x-forwarded-for": "1.2.3.4, 10.0.0.1" })), "1.2.3.4");
    assert.equal(getClientIp(new Headers({ "x-real-ip": "5.6.7.8" })), "5.6.7.8");
    assert.equal(getClientIp(new Headers()), "unknown");
  });
});
