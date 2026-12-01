import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { harvestPlan } from "./advance-mark.ts";
import { blankField, normalizeDoc } from "./doc.ts";
import { harvestView } from "./harvest-view.ts";
import { applyOp } from "./ops.ts";
import { planYieldChip } from "./plan-basis.ts";
import { freshVarietal, normalizeHarvests } from "./season.ts";
import type { FieldDoc, Op } from "./types.ts";

function step(doc: FieldDoc | null, op: Op): FieldDoc {
  const next = applyOp(doc, op);
  if (!next.ok) throw new Error(`${op.type}: ${next.reason}`);
  return next.doc;
}

function field(): FieldDoc {
  const seed = blankField({
    id: "f", name: "Block", rows: 2, vinesPerRow: 2, vineFt: 6, rowFt: 10, headlandFt: 0,
    lat: 34, lon: -120, elevationFt: 100, weatherZip: "93446", timezone: "America/Los_Angeles", property: "Ranch", now: "2026-10-01T12:00:00.000Z",
  });
  let doc = step(null, { id: "create", fieldId: "f", type: "field.create", doc: seed, baseVersion: 0 });
  doc = step(doc, {
    id: "va", fieldId: "f", type: "varietal.create", baseVersion: 0,
    varietal: freshVarietal({ id: "cab", name: "Cabernet", color: "#7a1f2b" }),
    cells: [{ r: 1, v: 1, before: "" }],
  });
  return doc;
}

test("brix and note normalize, and an older pick stays without them", () => {
  const older = normalizeHarvests([{ id: "old", date: "2026-09-10", varietalId: "cab", tons: 1.4, plantedAcres: 0.5, plantedVines: 20 }]);
  assert.equal(older.length, 1);
  assert.equal(Object.hasOwn(older[0], "brixTenths"), false);
  assert.equal(older[0].note, undefined);
  const kept = normalizeHarvests([{
    id: "new", date: "2026-10-08", varietalId: "cab", tons: 2.1, plantedAcres: 1, plantedVines: 10,
    brixTenths: 246, note: "night",
  }]);
  assert.equal(kept[0].brixTenths, 246);
  assert.equal(kept[0].note, "night");
  const dropped = normalizeHarvests([{
    id: "bad", date: "2026-10-08", varietalId: "cab", tons: 2.1, plantedAcres: 1, plantedVines: 10,
    brixTenths: 401, note: "kept",
  }]);
  assert.equal(Object.hasOwn(dropped[0], "brixTenths"), false);
  assert.equal(dropped[0].note, "kept");
  const doc = field();
  doc.harvests = older;
  const round = normalizeDoc(doc);
  assert.equal(Object.hasOwn(round.harvests[0], "brixTenths"), false);
  assert.equal(round.harvests[0].tons, 1.4);
});

test("a plan pick stores one record, shows read-only, and carries to next season's yield", () => {
  const doc = field();
  const plan = harvestPlan(doc, "cab", [{
    varietalId: "cab", date: "2026-10-08", tons: 2.1, brixTenths: 246, note: "night",
  }], 2026, ["h1"]);
  assert.equal(plan.records.length, 1);
  assert.equal(plan.records[0].brixTenths, 246);
  const saved = step(doc, { id: "h", fieldId: doc.id, type: "harvest.upsert", baseVersion: doc.version, record: plan.records[0] });
  assert.equal(saved.harvests.length, 1);
  assert.equal(saved.harvests[0].tons, 2.1);
  assert.equal(saved.harvests[0].brixTenths, 246);
  assert.equal(saved.harvests[0].note, "night");
  saved.harvests[0].plantedAcres = 9;
  saved.harvests[0].plantedVines = 11;
  const edited = harvestPlan(saved, "cab", [{
    varietalId: "cab", date: "2026-10-09", tons: 2.2, brixTenths: 250, note: "day",
  }], 2026, ["other"]);
  assert.equal(edited.records[0].id, saved.harvests[0].id);
  assert.equal(edited.records[0].plantedAcres, 9);
  assert.equal(edited.records[0].plantedVines, 11);
  const chip = planYieldChip(saved, "cab", 2027, { soilRetestYears: null });
  assert.equal(chip.name, "Yield 2026");
  assert.equal(chip.sub, "2.1 t");
  const view = harvestView(saved, "field", 2026);
  const fieldChip = planYieldChip(saved, "field", 2027, { soilRetestYears: null });
  assert.equal(view.total, fieldChip.sub);
  assert.equal(view.total, "2.1 t");
  assert.equal(view.carry, "Carries to 2027 Plan");
  assert.equal(view.groups[0].name, "Cabernet");
  assert.equal(view.groups[0].picks[0].brix, "24.6");
  assert.equal(view.groups[0].picks[0].tons, "2.1");
  assert.equal(view.groups[0].picks[0].note, "night");
  const bare = harvestView({ ...saved, harvests: [{ ...saved.harvests[0], brixTenths: undefined, note: undefined }] }, "cab", 2026);
  assert.equal(bare.groups[0].picks[0].brix, "—");
  assert.equal(bare.groups[0].picks[0].note, "—");
  const rejected = applyOp(doc, {
    id: "bad", fieldId: doc.id, type: "harvest.upsert", baseVersion: doc.version,
    record: { ...plan.records[0], id: "bad", brixTenths: 401 },
  });
  assert.equal(rejected.ok, false);
});

test("an empty season is a dash, and data and field harvest paths do not write", () => {
  const view = harvestView(field(), "field", 2026);
  assert.equal(view.total, "—");
  assert.equal(view.groups.length, 0);
  const quiet = [
    "../../components/field/data-landing.tsx",
    "../../components/field/harvest-sheet.tsx",
    "../../components/field/season-panel.tsx",
    "../../components/field/screens.tsx",
    "../../components/field/focus.tsx",
    "../../components/field/book-pages.tsx",
  ];
  for (const path of quiet) {
    const src = readFileSync(new URL(path, import.meta.url), "utf8");
    assert.equal(src.includes("harvest.upsert"), false, path);
    assert.equal(src.includes("harvest.delete"), false, path);
  }
  for (const path of ["../../components/field/harvest-record.tsx", "../../components/field/advance-sheets.tsx"]) {
    const src = readFileSync(new URL(path, import.meta.url), "utf8");
    assert.equal(src.includes("harvest.upsert"), true, path);
    assert.equal(src.includes("harvest.delete"), true, path);
  }
});
