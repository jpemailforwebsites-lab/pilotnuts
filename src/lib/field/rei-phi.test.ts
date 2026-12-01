import assert from "node:assert/strict";
import test from "node:test";
import { normalizeReiPhi } from "./rei-phi.ts";

test("the product record normalizes a missing rainFreeHours to null", () => {
  const row = normalizeReiPhi({ reiHours: 24, phiDays: 0 });
  assert.equal(row.rainFreeHours, null);
  assert.equal(row.reiHours, 24);
  assert.equal(row.phiDays, 0);
});
