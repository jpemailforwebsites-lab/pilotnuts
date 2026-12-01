import assert from "node:assert/strict";
import test from "node:test";
import { advanceSheetFor, advanceWithoutDate, budbreakPlan, harvestPlan, heavyPickHint } from "./advance-mark.ts";
import { seasonOf } from "./budget.ts";
import { setStage, stageOf } from "./budget-stage.ts";
import { blankField } from "./doc.ts";
import { applyOp } from "./ops.ts";
import { testChips } from "./plan-basis.ts";
import { freshVarietal } from "./season.ts";
import type { FieldDoc, Op, PhenoEntry } from "./types.ts";

const TODAY = "2026-03-18";
const NOW = "2026-03-18T15:00:00.000Z";

function step(doc: FieldDoc | null, op: Op): FieldDoc {
  const next = applyOp(doc, op);
  if (!next.ok) throw new Error(`${op.type}: ${next.reason}`);
  return next.doc;
}

function field(lat = 34): FieldDoc {
  const seed = blankField({
    id: "f", name: "Block", rows: 2, vinesPerRow: 2, vineFt: 6, rowFt: 10, headlandFt: 0,
    lat, lon: -120, elevationFt: 100, weatherZip: "93446", timezone: "America/Los_Angeles", property: "Ranch", now: "2026-03-01T12:00:00.000Z",
  });
  let doc = step(null, { id: "create", fieldId: "f", type: "field.create", doc: seed, baseVersion: 0 });
  doc = step(doc, {
    id: "va", fieldId: "f", type: "varietal.create", baseVersion: 0,
    varietal: freshVarietal({ id: "cab", name: "Cabernet", color: "#7a1f2b" }),
    cells: [{ r: 1, v: 1, before: "" }],
  });
  doc = step(doc, {
    id: "vb", fieldId: "f", type: "varietal.create", baseVersion: 0,
    varietal: freshVarietal({ id: "ps", name: "Petite Syrah", color: "#c45b8a" }),
    cells: [{ r: 1, v: 2, before: "" }],
  });
  return doc;
}

function budbreak(doc: FieldDoc, varietalId: string, date: string, id: string): FieldDoc {
  const entry: PhenoEntry = { id, varietalId, kind: "budbreak", date, note: "" };
  return step(doc, { id: `op-${id}`, fieldId: doc.id, type: "pheno.upsert", baseVersion: doc.version, entry });
}

test("advancing to Budbreak or Harvest opens a sheet; set back does not", () => {
  assert.equal(advanceSheetFor("Dormant", "Budbreak"), "budbreak");
  assert.equal(advanceSheetFor("Veraison", "Harvest"), "harvest");
  assert.equal(advanceSheetFor("Budbreak", "Shoot"), null);
  assert.equal(advanceSheetFor("Harvest", "Veraison"), null);
  assert.equal(advanceSheetFor("Budbreak", "Dormant"), null);
});

test("budbreak upsert is one per varietal per season, and only the advanced varietal moves", () => {
  let doc = field();
  doc = budbreak(doc, "cab", "2025-03-12", "last");
  const plan = budbreakPlan(doc, "cab", [
    { varietalId: "cab", date: TODAY },
    { varietalId: "ps", date: "2026-03-21" },
  ], 2026, ["new-cab", "new-ps"]);
  assert.equal(plan.stageVarietalId, "cab");
  assert.deepEqual(plan.entries.map((entry) => entry.varietalId), ["cab", "ps"]);
  for (const entry of plan.entries) doc = budbreak(doc, entry.varietalId, entry.date, entry.id);
  const again = budbreakPlan(doc, "cab", [{ varietalId: "cab", date: "2026-03-22" }], 2026, ["newer"]);
  assert.equal(again.entries[0].id, plan.entries[0].id);
  doc = budbreak(doc, "cab", again.entries[0].date, again.entries[0].id);
  const cab = doc.phenology.filter((entry) => entry.varietalId === "cab" && entry.kind === "budbreak");
  assert.deepEqual(cab.map((entry) => entry.date).sort(), ["2025-03-12", "2026-03-22"]);
  assert.equal(cab.filter((entry) => seasonOf(entry.date, doc.lat) === 2026).length, 1);
  assert.equal(doc.phenology.filter((entry) => entry.varietalId === "ps" && entry.kind === "budbreak").length, 1);
  const bare = advanceWithoutDate("cab");
  assert.deepEqual(bare.entries, []);
  assert.equal(bare.stageVarietalId, "cab");
  const moved = setStage(doc, plan.stageVarietalId, "Budbreak", TODAY, NOW);
  assert.ok(moved && moved.type === "varietal.patch" && moved.varietal.id === "cab");
  doc = step(doc, moved!);
  assert.equal(stageOf(doc, "cab"), "Budbreak");
  assert.equal(stageOf(doc, "ps"), "Dormant");
});

test("a southern season does not replace the other season in the same calendar year", () => {
  let doc = field(-34);
  doc = budbreak(doc, "cab", "2026-01-10", "early");
  doc = budbreak(doc, "cab", "2026-09-02", "spring");
  const rows = doc.phenology.filter((entry) => entry.varietalId === "cab" && entry.kind === "budbreak");
  assert.equal(rows.length, 2);
  doc = budbreak(doc, "cab", "2026-09-18", "spring-2");
  const after = doc.phenology.filter((entry) => entry.varietalId === "cab" && entry.kind === "budbreak");
  assert.deepEqual(after.map((entry) => entry.date).sort(), ["2026-01-10", "2026-09-18"]);
  assert.equal(after.find((entry) => entry.date === "2026-09-18")?.id, "spring");
});

test("two devices' budbreaks for different varietals both stay", () => {
  let doc = field();
  doc = budbreak(doc, "cab", TODAY, "cab-bb");
  doc = budbreak(doc, "ps", "2026-03-21", "ps-bb");
  assert.equal(doc.phenology.length, 2);
});

test("harvest save writes marked tons and skip writes nothing; next season Yield reads them", () => {
  const doc = field();
  const plan = harvestPlan(doc, "cab", [{ varietalId: "cab", date: "2026-09-10", tons: 2.1 }], 2026, ["h1"]);
  assert.equal(plan.stageVarietalId, "cab");
  assert.equal(plan.records.length, 1);
  assert.equal(plan.records[0].tons, 2.1);
  assert.equal(plan.records[0].date, "2026-09-10");
  assert.ok(plan.records[0].plantedAcres >= 0);
  assert.equal(Number.isInteger(plan.records[0].plantedVines), true);
  const skipped = harvestPlan(doc, "cab", [], 2026, []);
  assert.deepEqual(skipped.records, []);
  const saved = step(doc, { id: "h", fieldId: doc.id, type: "harvest.upsert", baseVersion: doc.version, record: plan.records[0] });
  const replaced = harvestPlan(saved, "cab", [{ varietalId: "cab", date: "2026-09-12", tons: 1.4 }], 2026, ["other"]);
  assert.equal(replaced.records[0].id, "h1");
  const next = step(saved, { id: "h2", fieldId: saved.id, type: "harvest.upsert", baseVersion: saved.version, record: replaced.records[0] });
  assert.equal(next.harvests.length, 1);
  assert.equal(next.harvests[0].tons, 1.4);
  const other = step(next, {
    id: "h3", fieldId: next.id, type: "harvest.upsert", baseVersion: next.version,
    record: harvestPlan(next, "ps", [{ varietalId: "ps", date: "2026-09-20", tons: 1.6 }], 2026, ["h-ps"]).records[0],
  });
  assert.equal(other.harvests.length, 2);
  const yieldChip = testChips(other, "cab", 2027, { soilRetestYears: null }).find((chip) => chip.id === "yield");
  assert.equal(yieldChip?.name, "Yield 2026");
  assert.equal(yieldChip?.sub, "1.4 t");
  assert.equal(heavyPickHint({ tons: 2, plantedAcres: 0.1, plantedVines: 10 }), "check entry");
  assert.equal(heavyPickHint({ tons: 0.01, plantedAcres: 1, plantedVines: 100 }), "");
});
