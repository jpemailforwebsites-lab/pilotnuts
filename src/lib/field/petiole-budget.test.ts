import assert from "node:assert/strict";
import test from "node:test";

function nPlan(pct: number): number {
  if (pct < 1.0) return 20;
  if (pct <= 2.5) return 0;
  return 0;
}
function lowPlan(nutrient: string): string {
  if (nutrient === "P") return "15 lb/ac";
  if (nutrient === "K") return "100 lb/ac";
  return "No sourced rate";
}

test("petiole drives the Plan rows", () => {
  assert.equal(nPlan(0.60), 20);
  assert.equal(nPlan(1.60), 0);
  assert.equal(nPlan(2.80), 0);
  assert.equal(lowPlan("P"), "15 lb/ac");
  assert.equal(lowPlan("K"), "100 lb/ac");
  assert.equal(lowPlan("Mg"), "No sourced rate");
  assert.notEqual(lowPlan("K"), "Skip");
});
