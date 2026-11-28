import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { getI18n } from "../lib/i18n/translate.ts";
import { getCodeSignOutWarning, signOutAndReleaseSeats } from "../lib/sign-out.ts";

function fakeClient(rpc: (name: string) => Promise<unknown>) {
  const calls: string[] = [];
  const client = {
    rpc: (name: string) => {
      calls.push(name);
      return rpc(name);
    },
    auth: {
      signOut: async () => {
        calls.push("signOut");
        return { error: null };
      }
    }
  };
  return { calls, client: client as never };
}

describe("code-only sign-out", () => {
  it("reminds captains and staff of their personal code", () => {
    assert.deepEqual(getCodeSignOutWarning({ code: "ABCDEFGH23", kind: "captain" }), ["Qayta kirish uchun shaxsiy kodingiz kerak bo‘ladi: {0}. Chiqasizmi?", "ABCDE-FGH23"]);
    assert.equal(getCodeSignOutWarning({ code: "ABCDEFGH23", kind: "staff" })[1], "ABCDE-FGH23");
    assert.match(getI18n("ru").t(...getCodeSignOutWarning({ code: "ABCDEFGH23", kind: "captain" })), /личный код: ABCDE-FGH23/);
  });

  it("tells viewers that their seat is freed", () => {
    const [message, ...params] = getCodeSignOutWarning({ code: "ABCDEFGH23", kind: "viewer" });
    assert.match(message, /bo‘shatiladi/);
    assert.equal(params.length, 0);
    assert.deepEqual(getCodeSignOutWarning(undefined), [message]);
  });

  it("releases seats only for code-only sessions and always signs out", async () => {
    const { calls, client } = fakeClient(async () => ({ error: null }));
    await signOutAndReleaseSeats(client, true);
    await signOutAndReleaseSeats(client, false);
    assert.deepEqual(calls, ["release_my_invite_seats", "signOut", "signOut"]);
  });

  it("still signs out when freeing the seat fails", async () => {
    const { calls, client } = fakeClient(async () => {
      throw new Error("offline");
    });
    await signOutAndReleaseSeats(client, true);
    assert.deepEqual(calls, ["release_my_invite_seats", "signOut"]);
  });
});
