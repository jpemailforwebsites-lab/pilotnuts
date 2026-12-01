import assert from "node:assert/strict";
import test from "node:test";
import { blankField, checkFieldShape, expandField } from "./doc.ts";
import { applyOp } from "./ops.ts";
import { planVarietalParts } from "./plan-basis.ts";
import { freshVarietal } from "./season.ts";
import { cellsForRows, rowRangeClash } from "./varietal-rows.ts";
import type { FieldDoc, Op } from "./types.ts";

const now = "2026-06-01T12:00:00.000Z";

function field(rows: number, vines: number): FieldDoc {
  return blankField({
    id: "f", name: "East", rows, vinesPerRow: vines, vineFt: 6, rowFt: 10, headlandFt: 0,
    lat: 34, lon: -120, elevationFt: 100, weatherZip: "93446", timezone: "America/Los_Angeles", property: "Ranch", now,
  });
}

function step(doc: FieldDoc | null, op: Op): FieldDoc {
  const next = applyOp(doc, op);
  if (!next.ok) throw new Error(next.reason);
  return next.doc;
}

test("a field may be 1 to 600 rows and 1 to 600 vines", () => {
  const small = field(1, 1);
  assert.equal(checkFieldShape(small).ok, true);
  const wide = field(600, 600);
  assert.equal(checkFieldShape(wide).ok, true);
  const over = expandField(wide, { top: 0, bottom: 1, start: 0, end: 0 });
  assert.equal(over.ok, false);
  const tall = field(601, 1);
  const shape = checkFieldShape(tall);
  assert.equal(shape.ok, false);
  if (!shape.ok) assert.match(shape.reason, /1 to 600/);
});

test("varietals take their own rows, and plan acres add up to the field", () => {
  let doc = field(4, 2);
  for (let i = 0; i < doc.states.length; i += 1) doc.states[i] = "live";
  doc = step(null, { id: "c", fieldId: "f", type: "field.create", doc, baseVersion: 0 });
  const cab = freshVarietal({ id: "cab", name: "Cabernet", color: "#7a1f2b" });
  const syrah = freshVarietal({ id: "syrah", name: "Syrah", color: "#6e7f99" });
  cab.targets = { ...cab.targets, brixLo: 24, brixHi: 26 };
  syrah.targets = { ...syrah.targets, brixLo: 23, brixHi: 25 };
  assert.equal(rowRangeClash(doc, 1, 2), null);
  doc = step(doc, { id: "va", fieldId: "f", type: "varietal.create", baseVersion: 0, varietal: cab, cells: cellsForRows(doc, 1, 2) });
  assert.match(rowRangeClash(doc, 2, 3) ?? "", /overlap/);
  assert.equal(rowRangeClash(doc, 3, 4), null);
  doc = step(doc, { id: "vb", fieldId: "f", type: "varietal.create", baseVersion: 0, varietal: syrah, cells: cellsForRows(doc, 3, 4) });
  const plan = planVarietalParts(doc);
  assert.deepEqual(plan.parts.map((part) => part.name), ["Cabernet", "Syrah"]);
  assert.match(plan.parts[0]!.target, /24/);
  assert.match(plan.parts[1]!.target, /23/);
  const sum = plan.parts.reduce((total, part) => total + part.acres, 0);
  assert.ok(Math.abs(sum - plan.fieldAcres) < 1e-9);
  assert.ok(plan.parts[0]!.acres > 0 && plan.parts[1]!.acres > 0);
  assert.ok(Math.abs(plan.parts[0]!.acres + plan.parts[1]!.acres - plan.fieldAcres) < 1e-6);
});
