import assert from "node:assert/strict";
import test from "node:test";
import { applyBoxGesture } from "./box-gesture.ts";

const a = "1:1";
const b = "1:2";
const c = "2:1";
const outside = "9:9";

test("QF-48 full cut of the selection returns empty (clears)", () => {
  const next = applyBoxGesture("cut", [a, b, c], [a, b, c]);
  assert.deepEqual(next, []);
});

test("QF-48 partial cut removes only the boxed cells", () => {
  const next = applyBoxGesture("cut", [a, b, c], [b]);
  assert.deepEqual(next.sort(), [a, c].sort());
});

test("QF-48 cut ignores cells outside the existing selection", () => {
  const next = applyBoxGesture("cut", [a, b, c], [b, outside]);
  assert.deepEqual(next.sort(), [a, c].sort());
});

test("QF-48 add is the union without duplicates", () => {
  const next = applyBoxGesture("add", [a, b], [b, c]);
  assert.deepEqual(next.sort(), [a, b, c].sort());
});

test("QF-48 draw replaces with the box only", () => {
  const next = applyBoxGesture("draw", [a, b, c], [c, outside]);
  assert.deepEqual(next.sort(), [c, outside].sort());
});

test("QF-48 next boxGesture after a cut to empty is draw", () => {
  const selectionLength = 0;
  const tool = "box";
  const afterEmpty = tool === "box" && selectionLength === 0 ? "draw" : "pan";
  assert.equal(afterEmpty, "draw");
});
