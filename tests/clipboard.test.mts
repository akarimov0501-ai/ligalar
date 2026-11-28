import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { copyText } from "../lib/clipboard.ts";

// A minimal stand-in for the DOM pieces copyText touches.
function fakeDocument(execResult: boolean | "throw") {
  const calls: string[] = [];
  const body = {
    appendChild(node: { value: string }) {
      calls.push(`append:${node.value}`);
    }
  };
  const document = {
    body,
    activeElement: null,
    createElement() {
      return {
        value: "",
        style: {},
        setAttribute() {},
        focus() {},
        select() {},
        setSelectionRange() {},
        remove() {
          calls.push("remove");
        }
      };
    },
    execCommand(command: string) {
      calls.push(`exec:${command}`);
      if (execResult === "throw") throw new Error("not supported");
      return execResult;
    }
  };
  return { document: document as unknown as Document, calls };
}

describe("copyText", () => {
  it("uses the Clipboard API when it works", async () => {
    const written: string[] = [];
    const { document, calls } = fakeDocument(true);
    const ok = await copyText("ABCDE-FGH23", { navigator: { clipboard: { writeText: async (text) => { written.push(text); } } }, document });
    assert.equal(ok, true);
    assert.deepEqual(written, ["ABCDE-FGH23"]);
    assert.deepEqual(calls, []);
  });

  it("falls back to execCommand when the Clipboard API refuses the write", async () => {
    const { document, calls } = fakeDocument(true);
    const refuse = async () => { throw new DOMException("Write permission denied.", "NotAllowedError"); };
    const ok = await copyText("ABCDE-FGH23", { navigator: { clipboard: { writeText: refuse } }, document });
    assert.equal(ok, true);
    assert.deepEqual(calls, ["append:ABCDE-FGH23", "exec:copy", "remove"]);
  });

  it("falls back to execCommand when there is no Clipboard API", async () => {
    const { document, calls } = fakeDocument(true);
    assert.equal(await copyText("ABCDE-FGH23", { navigator: {}, document }), true);
    assert.deepEqual(calls, ["append:ABCDE-FGH23", "exec:copy", "remove"]);
  });

  it("reports failure when both ways fail", async () => {
    const refuse = async () => { throw new Error("denied"); };
    for (const execResult of [false, "throw"] as const) {
      const { document, calls } = fakeDocument(execResult);
      assert.equal(await copyText("ABCDE-FGH23", { navigator: { clipboard: { writeText: refuse } }, document }), false);
      assert.equal(calls.at(-1), "remove");
    }
    assert.equal(await copyText("ABCDE-FGH23", { navigator: {} }), false);
  });
});
