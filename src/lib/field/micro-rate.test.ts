import assert from "node:assert/strict";
import test from "node:test";

function clean(n: number): string {
  const rounded = Math.round(n * 100) / 100;
  if (Number.isInteger(rounded)) return String(rounded);
  return rounded.toFixed(2).replace(/0+$/, "").replace(/\.$/, "");
}
function applyShows(plan: { lbPerAc: number; unit: string }): string {
  if (plan.unit === "lb/100 gal") return `${clean(plan.lbPerAc)} lb/100 gal`;
  return `${clean(plan.lbPerAc)} lb/ac`;
}

test("Apply shows the rounded Plan fact in its unit", () => {
  assert.equal(applyShows({ lbPerAc: 2.4999999999999996, unit: "lb/100 gal" }), "2.5 lb/100 gal");
  assert.equal(applyShows({ lbPerAc: 9.999999999999998, unit: "lb/ac" }), "10 lb/ac");
  assert.equal(applyShows({ lbPerAc: 4.5, unit: "lb/ac" }), "4.5 lb/ac");
});
