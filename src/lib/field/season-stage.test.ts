import assert from "node:assert/strict";
import test from "node:test";
import { blankField, normalizeDoc } from "./doc.ts";
import { applyOp } from "./ops.ts";
import { planYieldChip } from "./plan-basis.ts";
import { fieldStage, stageSetOp } from "./phenology.ts";
import { makeBlockSample } from "./sample.ts";
import { freshVarietal } from "./season.ts";
import type { FieldDoc, Op } from "./types.ts";

function step(doc: FieldDoc | null, op: Op): FieldDoc {
  const next = applyOp(doc, op);
  if (!next.ok) throw new Error(next.reason);
  return next.doc;
}

test("sample field has one stage, and a new season starts at Dormant without moving the old one", () => {
  const doc = makeBlockSample("2026-11-09T15:00:00.000Z");
  assert.equal(fieldStage(doc, 2026), "Bloom");
  const veraison = step(doc, stageSetOp(doc, 2026, "Veraison", "2026-08-01T00:00:00.000Z"));
  const harvest = step(veraison, stageSetOp(veraison, 2026, "Harvest", "2026-09-01T00:00:00.000Z"));
  const next = step(harvest, stageSetOp(harvest, 2027, "Dormant", "2027-01-02T00:00:00.000Z"));
  assert.equal(fieldStage(next, 2026), "Harvest");
  assert.equal(fieldStage(next, 2027), "Dormant");
  const reloaded = normalizeDoc(next);
  assert.equal(fieldStage(reloaded, 2026), "Harvest");
  assert.equal(reloaded.seasonView, 2027);
});

test("a harvest in the viewed season shows as Yield that season", () => {
  const seed = blankField({
    id: "f", name: "Block", rows: 1, vinesPerRow: 1, vineFt: 6, rowFt: 10, headlandFt: 0,
    lat: 34, lon: -120, elevationFt: 100, weatherZip: "93446", timezone: "America/Los_Angeles", property: "Ranch", now: "2026-06-01T12:00:00.000Z",
  });
  let doc = step(null, { id: "c", fieldId: "f", type: "field.create", doc: seed, baseVersion: 0 });
  doc = step(doc, { id: "v", fieldId: "f", type: "varietal.create", baseVersion: 0, varietal: freshVarietal({ id: "cab", name: "Cabernet", color: "#7a1f2b" }), cells: [] });
  const quiet = { soilRetestYears: null };
  assert.equal(planYieldChip(doc, "field", 2026, quiet).name, "Yield 2025");
  assert.equal(planYieldChip(doc, "field", 2026, quiet).sub, "not saved");
  doc.harvests = [{ id: "h", date: "2026-09-10", varietalId: "cab", tons: 1.4, plantedAcres: 0.5, plantedVines: 20, note: "night pick" }];
  const chip = planYieldChip(doc, "field", 2026, quiet);
  assert.equal(chip.name, "Yield 2026");
  assert.equal(chip.sub, "1.4 t");
  assert.equal(planYieldChip(doc, "field", 2027, quiet).name, "Yield 2026");
  assert.equal(planYieldChip(doc, "field", 2027, quiet).sub, "1.4 t");
  doc.harvests.push({ id: "field", date: "2026-09-20", varietalId: "", tons: 2.6, plantedAcres: 1.8, plantedVines: 80 });
  assert.equal(planYieldChip(doc, "field", 2026, quiet).sub, "1.4 t");
  assert.equal(planYieldChip(doc, "cab", 2026, quiet).sub, "1.4 t");
  assert.equal(planYieldChip(doc, "field", 2027, quiet).sub, "1.4 t");
});
