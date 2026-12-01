import assert from "node:assert/strict";
import test from "node:test";
import { BABY_N_OZ, babyLb } from "./baby-block.ts";
import { regionAcres } from "./budget.ts";
import { blankField } from "./doc.ts";
import { cellAcres, displayAcres, fieldAcres, laneBandAcres, SQ_FT_PER_ACRE } from "./math.ts";
import { planYieldChip } from "./plan-basis.ts";
import { freshVarietal } from "./season.ts";
import {
  migrateYieldDoc,
  parseYieldText,
  planFact,
  PROVISIONAL_N_LB_PER_AC,
  seasonTable,
  WSU_REMOVAL_LB_PER_US_TON,
} from "./season-plan.ts";
import type { FieldDoc } from "./types.ts";

const quiet = { soilRetestYears: null };

function grid(rows: number, vines: number, headland = 12): FieldDoc {
  const doc = blankField({
    id: "f", name: "Block", rows, vinesPerRow: vines, vineFt: 6, rowFt: 10, headlandFt: headland,
    lat: 33.4, lon: -112, weatherZip: "85001", now: "2026-11-08T12:00:00.000Z",
  });
  doc.states = Array.from({ length: rows * vines }, () => "live" as const);
  return doc;
}

function figure(rows: number, vines: number, planted: number, headland = 12): number {
  const cell = (6 * 10) / SQ_FT_PER_ACRE;
  const bare = (rows * 10 * vines * 6) / SQ_FT_PER_ACRE;
  const head = ((rows * 10 + 2 * headland) * (vines * 6 + 2 * headland)) / SQ_FT_PER_ACRE;
  return planted * cell + Math.max(0, head - bare);
}

test("yield parser accepts 4.5 and 4,5 and refuses junk", () => {
  assert.deepEqual(parseYieldText("4.5"), { ok: true, tons: 4.5 });
  assert.deepEqual(parseYieldText("4,5"), { ok: true, tons: 4.5 });
  assert.equal(parseYieldText("").ok, false);
  assert.equal(parseYieldText("-1").ok, false);
  assert.equal(parseYieldText("abc").ok, false);
  assert.equal(parseYieldText("1.").ok, false);
});

test("yield migration keeps the newest stamp and leaves the old key", () => {
  const doc = grid(1, 1, 0);
  doc.varietals = [freshVarietal({ id: "cab", name: "Cabernet", color: "#7a1f2b" })];
  doc.varietalIds = ["cab"];
  const key = `${doc.id}|2026|cab`;
  const legacy = { [key]: 4 };
  const next = migrateYieldDoc(doc, legacy, [
    { key, tons: 3, savedAt: "2026-01-01T00:00:00.000Z" },
    { key, tons: 4.5, savedAt: "2026-02-01T00:00:00.000Z" },
  ], "2026-03-01T00:00:00.000Z");
  assert.equal(next.varietals[0]?.lastYield?.["2026"]?.tons, 4.5);
  assert.equal(next.yieldMigrated, true);
  assert.equal(legacy[key], 4);
  const bare = grid(1, 1, 0);
  const fieldKey = `${bare.id}|2026|field`;
  const field = migrateYieldDoc(bare, { [fieldKey]: 6 }, [], "2026-03-01T00:00:00.000Z");
  assert.equal(field.lastYield?.["2026"]?.tons, 6);
  assert.equal(field.varietals.length, 0);
});

test("the yield chip reads a typed tons value", () => {
  const doc = grid(1, 1, 0);
  doc.yieldMigrated = true;
  doc.varietals = [freshVarietal({ id: "cab", name: "Cabernet", color: "#7a1f2b" })];
  doc.varietals[0]!.lastYield = { "2026": { tons: 4.5, savedAt: "2026-02-01T00:00:00.000Z" } };
  doc.varietalIds = ["cab"];
  const chip = planYieldChip(doc, "cab", 2026, quiet);
  assert.equal(chip.name, "Yield 2025");
  assert.equal(chip.sub, "4.5 t");
});

test("mature N follows a known yield and stays at the starter when none is known", () => {
  const n = WSU_REMOVAL_LB_PER_US_TON.N;
  assert.equal(n, 2.8);
  const noTest = (tons: number) => planFact({ nutrient: "N", crop: "wine", own: null, level: null, from: null, yieldTons: tons, yieldLabel: "typed", yieldKnown: true });
  assert.equal(noTest(4.5).lbPerAc, 4.5 * n);
  assert.equal(noTest(6).lbPerAc, 6 * n);
  assert.equal(noTest(4.5).basis, "Crop says · fruit removal");
  const low = (tons: number) => planFact({ nutrient: "N", crop: "wine", own: null, level: "Low", from: "tissue", yieldTons: tons, yieldLabel: "typed", yieldKnown: true });
  assert.equal(low(4.5).lbPerAc, 20);
  assert.equal(low(6).lbPerAc, 20);
  assert.equal(low(3).lbPerAc, 20);
  assert.equal(low(3).basis, "Petiole says Low · 20 lb/ac");
  assert.equal(low(3).source, "test");
  const fine = planFact({ nutrient: "N", crop: "wine", own: null, level: "Fine", from: "tissue", yieldTons: 4.5, yieldLabel: "typed", yieldKnown: true });
  assert.equal(fine.lbPerAc, 4.5 * n);
  const none = planFact({ nutrient: "N", crop: "wine", own: null, level: null, from: null, yieldTons: 3, yieldLabel: "start", yieldKnown: false });
  assert.equal(none.lbPerAc, PROVISIONAL_N_LB_PER_AC);
  const own = planFact({ nutrient: "N", crop: "wine", own: 7, level: null, from: null, yieldTons: 6, yieldLabel: "typed", yieldKnown: true });
  assert.equal(own.lbPerAc, 7);
  assert.equal(planFact({ nutrient: "P", crop: "wine", own: null, level: null, from: null, yieldTons: 6, yieldLabel: "typed", yieldKnown: true }).lbPerAc, 6 * WSU_REMOVAL_LB_PER_US_TON.P);
});

test("a baby block ignores yield on N P K and Mg", () => {
  const doc = grid(1, 2, 0);
  doc.acresOverride = 1;
  const baby = freshVarietal({ id: "cab", name: "Cabernet", color: "#7a1f2b" });
  baby.ageClass = { cls: "baby1", from: 2026 };
  doc.varietals = [baby];
  doc.varietalIds = ["cab", "cab"];
  doc.states = ["live", "live"];
  doc.yieldMigrated = true;
  const at = (tons: number) => {
    doc.varietals[0]!.lastYield = { "2026": { tons, savedAt: "2026-01-01T00:00:00.000Z" } };
    const rows = seasonTable(doc, "cab", 2026);
    const field = seasonTable(doc, "field", 2026);
    const pick = (list: typeof rows, nutrient: string) => list.find((row) => row.nutrient === nutrient)!.plannedLb;
    return { rows, field, n: pick(rows, "N"), p: pick(rows, "P"), k: pick(rows, "K"), mg: pick(rows, "Mg"), fn: pick(field, "N"), fmg: pick(field, "Mg") };
  };
  const low = at(4);
  const high = at(6);
  assert.equal(low.n, babyLb(BABY_N_OZ.baby1, 2));
  assert.equal(low.p, 0);
  assert.equal(low.k, 0);
  assert.equal(low.mg, 0);
  assert.equal(high.n, low.n);
  assert.equal(high.p, low.p);
  assert.equal(high.k, low.k);
  assert.equal(high.mg, low.mg);
  assert.equal(high.fn, low.fn);
  assert.equal(high.fmg, low.fmg);
});

test("young cells take baby1 nitrogen and no yield removal", () => {
  const doc = grid(1, 6, 0);
  doc.acresOverride = 1;
  doc.states = ["live", "baby", "baby", "baby", "baby", "baby"];
  doc.plantedSeason = { "1": 2026, "2": 2026, "3": 2026, "4": 2026, "5": 2026 };
  doc.yieldMigrated = true;
  doc.lastYield = { "2026": { tons: 4, savedAt: "2026-01-01T00:00:00.000Z" } };
  const low = seasonTable(doc, "field", 2026).find((row) => row.nutrient === "N")!;
  doc.lastYield = { "2026": { tons: 6, savedAt: "2026-01-01T00:00:00.000Z" } };
  const high = seasonTable(doc, "field", 2026).find((row) => row.nutrient === "N")!;
  const young = babyLb(BABY_N_OZ.baby1, 5);
  const cell = cellAcres(doc.vineFt, doc.rowFt);
  const mature = 1 - 5 * cell;
  assert.ok(Math.abs((low.plannedLb ?? 0) - (mature * 4 * 2.8 + young)) < 1e-6);
  assert.ok(Math.abs((high.plannedLb ?? 0) - (mature * 6 * 2.8 + young)) < 1e-6);
  assert.notEqual(low.plannedLb, high.plannedLb);
  const mg = seasonTable({ ...doc, lastYield: { "2026": { tons: 4, savedAt: "2026-01-01T00:00:00.000Z" } } }, "field", 2026).find((row) => row.nutrient === "Mg")!;
  assert.ok(Math.abs((mg.plannedLb ?? 0) - mature * 4 * WSU_REMOVAL_LB_PER_US_TON.Mg) < 1e-6);
});

test("display acres are the field grid plus the headland lane", () => {
  const doc = grid(10, 20, 12);
  doc.states = Array.from({ length: 200 }, (_, index) => (index < 13 ? "live" : "vacant"));
  const shown = displayAcres(doc);
  assert.equal(shown.override, false);
  assert.ok(Math.abs(shown.acres - figure(10, 20, 200)) < 1e-9);
  assert.ok(Math.abs(shown.acres - (fieldAcres(doc) + laneBandAcres(doc))) < 1e-9);
  doc.states[0] = "vacant";
  assert.ok(Math.abs(displayAcres(doc).acres - shown.acres) < 1e-9);
  doc.states[0] = "black";
  const blacked = displayAcres(doc).acres;
  assert.ok(Math.abs((shown.acres - blacked) - cellAcres(6, 10)) < 1e-9);
  doc.acresOverride = 2.5;
  assert.deepEqual(displayAcres(doc), { acres: 2.5, override: true });
  const keys = ["1:1", "1:2"];
  doc.states = Array.from({ length: 200 }, () => "live" as const);
  doc.varietalIds = doc.states.map((_, index) => (index < 2 ? "cab" : ""));
  doc.varietals = [freshVarietal({ id: "cab", name: "Cabernet", color: "#7a1f2b" })];
  doc.acresOverride = null;
  const share = regionAcres(doc, keys);
  assert.ok(Math.abs(share - 2 * cellAcres(doc.vineFt, doc.rowFt)) < 1e-9);
});
