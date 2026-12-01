import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { blankField, normalizeDoc } from "./doc.ts";
import { applyOp } from "./ops.ts";
import { freshVarietal } from "./season.ts";
import { B_YEAR_G_PER_AC, capView, pendingOpens } from "./caps.ts";
import { SQ_FT_PER_ACRE } from "./math.ts";
import { DISPLAY_STAGES } from "./phenology.ts";
import { theoryAcres } from "./plan-basis.ts";
import { seasonScopeFigures } from "./nutrient-ledger.ts";
import { PLAN_NUTRIENTS, seasonTable, stageLine } from "./season-plan.ts";
import { DEFAULT_DRIP, MAP_COLORS, type FieldDoc, type WaterRun, type WaterTest } from "./types.ts";
import {
  irrigationCredit,
  nitrogenLeftAfterWater,
  displayedNitrogenLeft,
  waterBoronLines,
  GAL_PER_ACRE_INCH,
  G_PER_PPM_ACRE_INCH,
} from "./water-credit.ts";
import {
  addDays,
  rateOn,
  runGallons,
  valveAreaFt2,
  valveFlow,
  varietalRateFace,
} from "./water.ts";

const DAY = "2026-07-08";

function block(): FieldDoc {
  const doc = blankField({
    id: "f", name: "Block", rows: 1, vinesPerRow: 4, vineFt: 5, rowFt: 8, headlandFt: 0,
    lat: 34, lon: -112, weatherZip: "89031", now: "2026-07-08T12:00:00.000Z",
  });
  doc.states = ["live", "live", "live", "live"];
  const a = freshVarietal({ id: "a", name: "Syrah", color: MAP_COLORS[0] });
  const b = freshVarietal({ id: "b", name: "Grenache", color: MAP_COLORS[1] });
  doc.varietals = [a, b];
  doc.varietalIds = ["a", "a", "b", "b"];
  return doc;
}

function valve(id: string, name: string, noRate = false) {
  return {
    id,
    name,
    color: MAP_COLORS[0],
    notes: "",
    deletedAt: null,
    settings: noRate ? [] : [{ emitters: DEFAULT_DRIP.emitters, gph: DEFAULT_DRIP.gph, from: "1970-01-01" }],
    ...(noRate ? { noRate: true as const } : {}),
  };
}

function testOf(over: Partial<WaterTest> & { id: string; date: string }): WaterTest {
  return {
    sourceType: "well",
    sourceName: "Well",
    nitratePpm: 12,
    nitrateUnits: "NO3-N",
    method: "lab",
    ...over,
  };
}

test("a missing dripper rate is not the built-in 2 x 1.0, and an old valve still is", () => {
  const doc = block();
  doc.valves = [valve("v", "V1", true)];
  doc.valveIds = ["v", "v", "v", "v"];
  const run: WaterRun = { id: "r", valveId: "v", date: DAY, time: "09:00", minutes: 60, status: "ran", note: "" };
  assert.equal(runGallons(doc, doc.valves[0], run), 0);
  doc.waterTests = [testOf({ id: "w", date: DAY })];
  doc.runs = [run];
  assert.notEqual(irrigationCredit(doc, "field", 2026, 1).status, "credit");
  assert.equal(varietalRateFace(doc.varietals[0], doc.valves[0], DAY), "Set emitters");

  const old = block();
  old.valves = [{ id: "old", name: "Old", color: MAP_COLORS[0], notes: "", deletedAt: null, settings: [] }];
  old.valveIds = ["old", "old", "old", "old"];
  const loaded = normalizeDoc(old);
  assert.equal(loaded.valves[0]?.noRate, undefined);
  assert.equal(loaded.valves[0]?.settings[0]?.emitters, DEFAULT_DRIP.emitters);
  assert.equal(loaded.valves[0]?.settings[0]?.gph, DEFAULT_DRIP.gph);
  assert.equal(rateOn(loaded.valves[0]!, DAY)?.emitters, DEFAULT_DRIP.emitters);
  const bare: WaterRun = { id: "old-run", valveId: "old", date: DAY, time: "09:00", minutes: 60, status: "ran", note: "" };
  assert.ok(runGallons(loaded, loaded.valves[0], bare) > 0);

  const fresh = normalizeDoc({ ...block(), valves: [valve("n", "New", true)], valveIds: ["n", "n", "n", "n"] });
  assert.equal(fresh.valves[0]?.noRate, true);
  assert.equal(fresh.valves[0]?.settings.length, 0);
  assert.equal(rateOn(fresh.valves[0]!, DAY), null);
});

test("capped drippers come off each varietal before the split, and the parts are the run", () => {
  const doc = block();
  doc.varietals[0]!.emitters = 1;
  doc.varietals[0]!.gph = 0.5;
  doc.varietals[1]!.emitters = 3;
  doc.varietals[1]!.gph = 0.5;
  doc.valves = [{ ...valve("v", "V1"), cappedEmitters: 1 }];
  doc.valveIds = ["v", "v", "v", "v"];
  const flow = valveFlow(doc, doc.valves[0]!, DAY);
  const a = flow.lines.find((line) => line.varietalId === "a")!;
  const b = flow.lines.find((line) => line.varietalId === "b")!;
  assert.equal(a.galHr, 0);
  assert.ok(b.galHr > 0);
  assert.equal(a.galHr / (a.galHr + b.galHr || 1), 0);
  assert.ok(Math.abs(b.galHr / (a.galHr + b.galHr) - 1) < 1e-9);
  const run: WaterRun = { id: "r", valveId: "v", date: DAY, time: "09:00", minutes: 60, status: "ran", note: "" };
  const gallons = runGallons(doc, doc.valves[0], run);
  assert.ok(Math.abs(a.galHr + b.galHr - gallons) < 1e-9);
});

test("a logged run keeps its gallons after the valve is deleted", () => {
  const doc = block();
  doc.varietals[0]!.emitters = 2;
  doc.varietals[0]!.gph = 1;
  doc.varietals[1]!.emitters = 2;
  doc.varietals[1]!.gph = 1;
  doc.valves = [valve("v", "V1")];
  doc.valveIds = ["v", "v", "v", "v"];
  doc.waterTests = [testOf({ id: "w", date: "2025-06-01", boronPpm: 0.4 })];
  const logged = applyOp(doc, {
    id: "log",
    fieldId: doc.id,
    type: "run.upsert",
    baseVersion: doc.version,
    run: { id: "r", valveId: "v", date: "2025-08-01", time: "09:00", minutes: 60, status: "ran", note: "" },
  });
  assert.equal(logged.ok, true);
  if (!logged.ok) return;
  const beforeGal = runGallons(logged.doc, logged.doc.valves[0], logged.doc.runs[0]!);
  const beforeN = irrigationCredit(logged.doc, "field", 2025, theoryAcres(logged.doc, "field")).lb;
  const beforeB = waterBoronLines(logged.doc, "field", theoryAcres(logged.doc, "field"), "2026-07-08", 730);
  assert.ok(beforeGal > 0);
  assert.ok((beforeN ?? 0) > 0);
  assert.ok(beforeB.length > 0);
  const gone = applyOp(logged.doc, {
    id: "drop",
    fieldId: doc.id,
    type: "entity.delete",
    kind: "valve",
    entityId: "v",
    baseVersion: logged.doc.version,
  });
  assert.equal(gone.ok, true);
  if (!gone.ok) return;
  assert.equal(gone.doc.valveIds.every((id) => id === ""), true);
  assert.equal(runGallons(gone.doc, undefined, gone.doc.runs[0]!), beforeGal);
  assert.equal(irrigationCredit(gone.doc, "field", 2025, theoryAcres(gone.doc, "field")).lb, beforeN);
  const afterB = waterBoronLines(gone.doc, "field", theoryAcres(gone.doc, "field"), "2026-07-08", 730);
  assert.equal(afterB.reduce((sum, line) => sum + line.gPerAc, 0), beforeB.reduce((sum, line) => sum + line.gPerAc, 0));
});

test("each valve chip's nitrogen adds up, and one valve is not the whole field", () => {
  const doc = block();
  doc.varietals[0]!.emitters = 1;
  doc.varietals[0]!.gph = 1;
  doc.varietals[1]!.emitters = 1;
  doc.varietals[1]!.gph = 1;
  doc.valves = [valve("v1", "V1"), { ...valve("v2", "V2"), color: MAP_COLORS[1] }];
  doc.valveIds = ["v1", "v1", "v2", "v2"];
  doc.waterTests = [testOf({ id: "w", date: DAY, nitratePpm: 12 })];
  doc.runs = [
    { id: "a", valveId: "v1", date: "2026-06-01", time: "09:00", minutes: 120, status: "ran", note: "", flow: { galHr: 2, byVarietal: { a: 2 } } },
    { id: "b", valveId: "v2", date: "2026-06-02", time: "09:00", minutes: 60, status: "ran", note: "", flow: { galHr: 2, byVarietal: { b: 2 } } },
  ];
  const acres = theoryAcres(doc, "field");
  const all = irrigationCredit(doc, "field", 2026, acres);
  const one = irrigationCredit(doc, "field", 2026, valveAreaFt2(doc, "v1") / SQ_FT_PER_ACRE, "v1");
  const two = irrigationCredit(doc, "field", 2026, valveAreaFt2(doc, "v2") / SQ_FT_PER_ACRE, "v2");
  assert.equal(all.status, "credit");
  assert.ok(Math.abs((one.lb ?? 0) + (two.lb ?? 0) - (all.lb ?? 0)) < 1e-6);
  assert.notEqual(one.lbPerAc, all.lbPerAc);
});

test("boron in the cap follows the run's season and the run's date", () => {
  const doc = block();
  doc.varietals[0]!.emitters = 1;
  doc.varietals[0]!.gph = 1;
  doc.valves = [valve("v", "V1")];
  doc.valveIds = ["v", "v", "v", "v"];
  const old = addDays(DAY, -367);
  doc.waterTests = [
    testOf({ id: "old-test", date: addDays(old, -30), boronPpm: 2, nitratePpm: 0 }),
    testOf({ id: "set", date: DAY, boronPpm: 1, nitratePpm: 0 }),
  ];
  const gallons = 1000;
  const flow = { galHr: gallons, byVarietal: { a: gallons } };
  const farFlow = { galHr: 100, byVarietal: { a: 100 } };
  doc.runs = [
    { id: "before", valveId: "v", date: "2026-04-06", time: "09:00", minutes: 60, status: "ran", note: "", flow },
    { id: "on", valveId: "v", date: DAY, time: "09:00", minutes: 60, status: "ran", note: "", flow },
    { id: "far", valveId: "v", date: old, time: "09:00", minutes: 60, status: "ran", note: "", flow: farFlow },
  ];
  const acres = theoryAcres(doc, "a");
  const lines = waterBoronLines(doc, "a", acres, DAY, 366);
  assert.deepEqual(lines.map((line) => line.date), [DAY]);
  const longer = waterBoronLines(doc, "a", acres, DAY, 730);
  assert.equal(longer.some((line) => line.date === old), true);
  assert.equal(longer.some((line) => line.date === "2026-04-06"), false);
  const view = capView({ doc, bottles: [], element: "B", scope: "a", asOf: DAY, stage: "Set", pending: [] });
  assert.equal(view.twoYear, null);
  assert.ok(Math.abs(view.usedG - lines[0]!.gPerAc) < 1e-6);
  assert.equal(view.lines.some((line) => line.date === "2026-04-06" || line.date === old), false);
});

test("water alone opens the boron cap, and it does not say this send", () => {
  const doc = block();
  doc.varietals[0]!.emitters = 1;
  doc.varietals[0]!.gph = 1;
  doc.valves = [valve("v", "V1")];
  doc.valveIds = ["v", "v", "v", "v"];
  const acres = theoryAcres(doc, "a");
  const inches = (B_YEAR_G_PER_AC + 20) / G_PER_PPM_ACRE_INCH;
  const gallons = inches * acres * GAL_PER_ACRE_INCH;
  doc.waterTests = [testOf({ id: "w", date: "2026-06-01", boronPpm: 1, nitratePpm: 0 })];
  doc.runs = [{ id: "r", valveId: "v", date: "2026-06-02", time: "09:00", minutes: 60, status: "ran", note: "", flow: { galHr: gallons, byVarietal: { a: gallons } } }];
  const view = capView({ doc, bottles: [], element: "B", scope: "a", asOf: DAY, stage: "Dormant", pending: [] });
  assert.equal(view.level, "over");
  assert.equal(view.pendingG, 0);
  assert.equal(view.overText, "Past the boron limit");
  assert.equal(pendingOpens(view), true);
  const copper = capView({
    doc,
    bottles: [],
    element: "Cu",
    scope: "a",
    asOf: DAY,
    stage: "Dormant",
    pending: [],
  });
  assert.equal(pendingOpens(copper), false);
});

test("Apply soil nitrogen left matches Plan, and water does not move planned or applied", () => {
  const doc = block();
  doc.varietals[0]!.emitters = 1;
  doc.varietals[0]!.gph = 1;
  doc.valves = [valve("v", "V1")];
  doc.valveIds = ["v", "v", "v", "v"];
  const before = seasonTable(doc, "field", 2026).map((row) => ({ nutrient: row.nutrient, plannedLb: row.plannedLb, appliedLb: row.appliedLb }));
  const memos = DISPLAY_STAGES.flatMap((stage) => PLAN_NUTRIENTS.map((nutrient) => stageLine(doc, "field", 2026, stage, nutrient)?.memo ?? ""));
  const sends = doc.fertilizers.length + doc.sprays.length;
  doc.waterTests = [testOf({ id: "w", date: DAY, nitratePpm: 12, boronPpm: 0.2 })];
  doc.runs = [{ id: "r", valveId: "v", date: "2026-06-01", time: "09:00", minutes: 180, status: "ran", note: "", flow: { galHr: 4, byVarietal: { a: 2, b: 2 } } }];
  const after = seasonTable(doc, "field", 2026).map((row) => ({ nutrient: row.nutrient, plannedLb: row.plannedLb, appliedLb: row.appliedLb }));
  assert.deepEqual(after, before);
  const memosAfter = DISPLAY_STAGES.flatMap((stage) => PLAN_NUTRIENTS.map((nutrient) => stageLine(doc, "field", 2026, stage, nutrient)?.memo ?? ""));
  assert.deepEqual(memosAfter, memos);
  assert.equal(doc.fertilizers.length + doc.sprays.length, sends);

  for (const scope of ["field", "a"] as const) {
    const row = seasonTable(doc, scope, 2026).find((item) => item.nutrient === "N")!;
    const figures = seasonScopeFigures(doc, "soil", scope, 2026, row.plannedLb, row.nHold?.recordId ? 0 : row.plan.lbPerAc, "N");
    const credit = irrigationCredit(doc, scope, 2026, theoryAcres(doc, scope));
    const water = credit.status === "credit" ? credit.lbPerAc : null;
    const planLeft = nitrogenLeftAfterWater(figures.left, water);
    const apply = displayedNitrogenLeft(doc, scope, 2026, theoryAcres(doc, scope), figures.left);
    assert.equal(apply.left, planLeft);
    assert.notEqual(apply.water, null);
  }
});

test("the water page no longer tells you drippers come from the valve", () => {
  const pages = readFileSync(new URL("../../components/field/book-pages.tsx", import.meta.url), "utf8");
  const home = readFileSync(new URL("../../components/field/water-home.tsx", import.meta.url), "utf8");
  const plan = readFileSync(new URL("../../components/field/plan-screen.tsx", import.meta.url), "utf8");
  assert.equal(pages.includes("drippers come from the valve"), false);
  assert.equal(pages.includes("Drippers (old setting)"), false);
  assert.equal(pages.includes("Move to valve"), false);
  assert.equal(home.includes("Set emitters"), true);
  assert.equal(home.includes("Draw a valve on the map and group it"), true);
  const at = plan.indexOf('page === "plan" && side === "water"');
  const waterSide = plan.slice(at, plan.indexOf(": (", at));
  assert.equal(waterSide.includes("WaterHome"), true);
  assert.equal(waterSide.includes("VarietalChips"), false);
});
