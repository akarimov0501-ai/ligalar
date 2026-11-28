import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { buildInviteLink, buildTelegramShareUrl, describeRedeemStatus, formatInviteCode, isValidInviteCode, normalizeInviteCode } from "../lib/invite-code.ts";

describe("invite codes", () => {
  it("normalizes what people type", () => {
    assert.equal(normalizeInviteCode(" abcde - fgh23 "), "ABCDEFGH23");
    assert.equal(formatInviteCode("abcdefgh23"), "ABCDE-FGH23");
    assert.equal(formatInviteCode("abc"), "ABC");
  });

  it("accepts only the unambiguous alphabet", () => {
    assert.equal(isValidInviteCode("ABCDE-FGH23"), true);
    assert.equal(isValidInviteCode("ABCDE-FGH2O"), false);
    assert.equal(isValidInviteCode("ABCDE-FGH21"), false);
    assert.equal(isValidInviteCode("ABCDEFGH2"), false);
  });

  it("builds join and Telegram share links", () => {
    const link = buildInviteLink("https://example.com", "abcdefgh23");
    assert.equal(link, "https://example.com/join?code=ABCDE-FGH23");
    assert.equal(buildTelegramShareUrl(link, "Kod"), "https://t.me/share/url?url=https%3A%2F%2Fexample.com%2Fjoin%3Fcode%3DABCDE-FGH23&text=Kod");
  });

  it("explains redeem failures", () => {
    assert.match(describeRedeemStatus("not_found"), /topilmadi/);
    assert.match(describeRedeemStatus("unexpected"), /qayta urinib/);
  });
});
