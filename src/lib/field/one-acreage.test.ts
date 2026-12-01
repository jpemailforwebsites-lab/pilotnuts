import assert from "node:assert/strict";
import test from "node:test";
import { blankField } from "./doc.ts";
import { displayAcres, planAcres, plantedAcres } from "./math.ts";
import { scopeSummary } from "./season-plan.ts";
import { theoryAcres } from "./plan-basis.ts";
import { labelShareAcres } from "./budget.ts";

const AT = "2026-11-15T12:00:00.000Z";

function sampleField(override: number | null = null) {
  const doc = blankField({
    id: "one",
    name: "One Acreage",
    rows: 10,
    vinesPerRow: 10,
    vineFt: 6,
    rowFt: 10,
    headlandFt: 12,
    lat: 38.0,
    lon: -122.0,
    weatherZip: "95448",
    now: AT,
  });
  // 50 planted vines out of 100 spots
  doc.states = Array.from({ length: 100 }, (_, i) => (i < 50 ? "live" : "vacant"));
  if (override != null) doc.acresOverride = override;
  return doc;
}

test("one acreage everywhere: Field, Plan and Apply use the same value", () => {
  const doc = sampleField();
  const shown = displayAcres(doc);
  assert.equal(shown.override, false);
  assert.ok(shown.acres > plantedAcres(doc)); // includes perimeter lane
  // Field
  assert.equal(planAcres(doc), shown.acres);
  // Plan scope
  assert.equal(scopeSummary(doc, "field").acres, shown.acres);
  // Apply / theory
  assert.equal(theoryAcres(doc, "field"), shown.acres);
  assert.equal(labelShareAcres(doc, "field"), shown.acres);
});

test("own acreage replaces the estimate everywhere", () => {
  const doc = sampleField(2.5);
  const shown = displayAcres(doc);
  assert.equal(shown.override, true);
  assert.equal(shown.acres, 2.5);
  assert.equal(planAcres(doc), 2.5);
  assert.equal(scopeSummary(doc, "field").acres, 2.5);
  assert.equal(theoryAcres(doc, "field"), 2.5);
  // no planted-only figure
  assert.notEqual(planAcres(doc), plantedAcres(doc));
});
