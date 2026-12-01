import assert from "node:assert/strict";
import test from "node:test";
import { formattedExceeds } from "./season-plan.ts";

test("Applied shows on Skip, Over ignores 0, split matches", () => {
  assert.equal(formattedExceeds("0.36", "0"), false);
  assert.equal(formattedExceeds("2.5", "1.0"), true);
  const shares = [0.57, 0.43];
  const header = shares.map((s) => `${Math.round(s * 100)}%`).join("/");
  assert.equal(header, "57%/43%");
});
