import assert from "node:assert/strict";
import test from "node:test";
import { tallyField } from "./math.ts";
import { movePreGateOps, PRE_GATE_REASON, countsTowardWaiting } from "./pre-gate-queue.ts";
import { allowTestSignIn, showTestSignInButton } from "./preview-sign-in.ts";
import { testEditorField } from "./test-editor-field.ts";
import type { Op } from "./types.ts";
import type { RejectedEdit } from "../sync/local.ts";

test("published host never allows test sign-in", () => {
  assert.equal(allowTestSignIn({ host: "jdp1133.grok.me", forwardedHost: null, deployed: false }), false);
  assert.equal(allowTestSignIn({ host: "jdp1133.grok.me", forwardedHost: "x.grok-sandbox.com", deployed: false }), false);
  assert.equal(allowTestSignIn({ host: "127.0.0.1:8080", forwardedHost: "jdp1133.grok.me", deployed: false }), false);
  assert.equal(allowTestSignIn({ host: "preview.grok-sandbox.com", forwardedHost: null, deployed: false }), true);
  assert.equal(allowTestSignIn({ host: "preview.grok-sandbox.com", forwardedHost: null, deployed: true }), false);
  assert.equal(allowTestSignIn({ host: "127.0.0.1:8080", forwardedHost: null, deployed: false }), true);
  assert.equal(allowTestSignIn({ host: "127.0.0.1:8080", forwardedHost: null, deployed: true }), false);
  assert.equal(showTestSignInButton("jdp1133.grok.me"), false);
  assert.equal(showTestSignInButton("preview.grok-sandbox.com"), true);
  assert.equal(showTestSignInButton("127.0.0.1"), true);
});

test("test editor starts on a copy of Field N", () => {
  const doc = testEditorField("2026-10-06");
  assert.equal(doc.name, "Field N");
  assert.notEqual(doc.id, "field-n-sample");
  const tally = tallyField(doc);
  assert.equal(tally.live, 1033);
  assert.equal(tally.dead, 437);
  assert.equal(tally.baby, 192);
  assert.equal(tally.vacant, 1093);
});

test("pre-gate queue moves to rejected once", () => {
  const op: Op = {
    id: "old-1",
    fieldId: "field-n-sample",
    type: "paint",
    baseVersion: 0,
    cells: [{ r: 1, v: 1, state: "dead", before: "live" }],
  };
  const local: { ops: Op[]; rejected: RejectedEdit[]; paused: boolean } = { ops: [op], rejected: [], paused: false };
  const once = movePreGateOps(local, false);
  assert.equal(once.swept, true);
  assert.equal(once.state.ops.length, 0);
  assert.equal(once.state.rejected.length, 1);
  assert.equal(once.state.rejected[0].reason, PRE_GATE_REASON);
  assert.equal(countsTowardWaiting(PRE_GATE_REASON), false);
  const again = movePreGateOps({ ...once.state, ops: [op] }, true);
  assert.equal(again.state.ops.length, 1);
});
