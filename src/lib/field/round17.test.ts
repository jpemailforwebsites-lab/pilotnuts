import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { seasonOf } from "./budget.ts";
import { capView } from "./caps.ts";
import { blankField } from "./doc.ts";
import { SQ_FT_PER_ACRE } from "./math.ts";
import { theoryAcres } from "./plan-basis.ts";
import { freshVarietal } from "./season.ts";
import { MAP_COLORS, DEFAULT_DRIP, type FieldDoc, type WaterRun, type WaterTest } from "./types.ts";
import { valveAreaFt2 } from "./water.ts";
import { irrigationCredit, seasonBoron, waterBoronLines } from "./water-credit.ts";

const SET = "2026-06-15";
const BEFORE = "2026-04-06";
const AFTER = "2026-07-20";
const AS_OF = "2026-11-01";

function block(): FieldDoc {
  const doc = blankField({
    id: "f", name: "Block", rows: 1, vinesPerRow: 4, vineFt: 5, rowFt: 8, headlandFt: 0,
    lat: 34, lon: -112, weatherZip: "89031", now: "2026-11-01T12:00:00.000Z",
  });
  doc.states = ["live", "live", "live", "live"];
  doc.varietals = [
    freshVarietal({ id: "a", name: "Syrah", color: MAP_COLORS[0] }),
    freshVarietal({ id: "b", name: "Grenache", color: MAP_COLORS[1] }),
  ];
  doc.varietalIds = ["a", "a", "b", "b"];
  doc.varietals[0]!.emitters = 1;
  doc.varietals[0]!.gph = 1;
  doc.varietals[1]!.emitters = 1;
  doc.varietals[1]!.gph = 1;
  doc.valves = [
    { id: "v1", name: "V1", color: MAP_COLORS[0], notes: "", deletedAt: null, settings: [{ emitters: DEFAULT_DRIP.emitters, gph: DEFAULT_DRIP.gph, from: "1970-01-01" }] },
    { id: "v2", name: "V2", color: MAP_COLORS[1], notes: "", deletedAt: null, settings: [{ emitters: DEFAULT_DRIP.emitters, gph: DEFAULT_DRIP.gph, from: "1970-01-01" }] },
  ];
  doc.valveIds = ["v1", "v1", "v2", "v2"];
  return doc;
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

function run(id: string, valveId: string, date: string, gallons: number, varietalId: string, source = "Well"): WaterRun {
  return {
    id,
    valveId,
    date,
    time: "09:00",
    minutes: 60,
    status: "ran",
    note: "",
    source,
    flow: { galHr: gallons, byVarietal: { [varietalId]: gallons } },
  };
}

function capWater(doc: FieldDoc, scopeId: string, acres: number): number {
  return waterBoronLines(doc, scopeId, acres, AS_OF, 366)
    .filter((line) => seasonOf(line.date, doc.lat) === 2026)
    .reduce((sum, line) => sum + line.gPerAc, 0);
}

test("water page boron matches the cap when the test is entered at Set", () => {
  const doc = block();
  doc.waterTests = [testOf({ id: "set", date: SET, boronPpm: 1.5 })];
  doc.runs = [
    run("before-1", "v1", BEFORE, 4000, "a"),
    run("before-2", "v2", BEFORE, 4000, "b"),
    run("after-1", "v1", AFTER, 1000, "a"),
    run("after-2", "v2", AFTER, 500, "b"),
  ];

  const fieldAcres = theoryAcres(doc, "field");
  const field = seasonBoron(doc, "field", fieldAcres, 2026);
  assert.equal(field.after, null);
  assert.ok(field.line);
  assert.ok(Math.abs(field.line.gPerAc - capWater(doc, "field", fieldAcres)) < 1e-6);
  assert.equal(field.line.gallons, 1500);

  for (const id of ["a", "b"] as const) {
    const acres = theoryAcres(doc, id);
    const page = seasonBoron(doc, id, acres, 2026);
    const view = capView({ doc, bottles: [], element: "B", scope: id, asOf: AS_OF, stage: "Set", pending: [] });
    assert.ok(page.line);
    assert.ok(Math.abs(page.line.gPerAc - capWater(doc, id, acres)) < 1e-6);
    assert.ok(Math.abs(page.line.gPerAc - view.usedG) < 1e-6);
    assert.equal(view.lines.some((line) => line.date === BEFORE), false);
    assert.equal(view.lines.some((line) => line.water && line.date === AFTER), true);
  }

  for (const id of ["v1", "v2"] as const) {
    const acres = valveAreaFt2(doc, id) / SQ_FT_PER_ACRE;
    const page = seasonBoron(doc, "field", acres, 2026, id);
    const only = { ...doc, runs: doc.runs.filter((item) => item.valveId === id) };
    assert.ok(page.line);
    assert.ok(Math.abs(page.line.gPerAc - capWater(only, "field", acres)) < 1e-6);
    assert.equal(page.line.date >= SET, true);
  }

  const nitrogen = irrigationCredit(doc, "field", 2026, fieldAcres);
  assert.equal(nitrogen.status, "credit");
  assert.equal(nitrogen.gallons, 9500);
});

test("a boron run uses the source test on or before it, else the season's picked tests", () => {
  const doc = block();
  doc.waterTests = [
    testOf({ id: "well-old", date: "2026-05-01", boronPpm: 4, sourceName: "Well" }),
    testOf({ id: "well", date: SET, boronPpm: 1, sourceName: "Well", picked: true }),
    testOf({ id: "city", date: SET, boronPpm: 9, sourceName: "City", sourceType: "city" }),
  ];
  doc.runs = [
    run("matched", "v1", AFTER, 1000, "a", "Well"),
    run("other", "v2", AFTER, 1000, "b", "Pond"),
  ];
  const acres = theoryAcres(doc, "field");
  const matched = seasonBoron(doc, "a", theoryAcres(doc, "a"), 2026);
  const other = seasonBoron(doc, "b", theoryAcres(doc, "b"), 2026);
  assert.equal(matched.line?.ppm, 1);
  assert.equal(other.line?.ppm, 1);
  const page = seasonBoron(doc, "field", acres, 2026);
  assert.ok(Math.abs((page.line?.gPerAc ?? 0) - capWater(doc, "field", acres)) < 1e-6);
});

test("no counted boron run names the test date instead of a number", () => {
  const doc = block();
  doc.waterTests = [testOf({ id: "set", date: SET, boronPpm: 1.5 })];
  doc.runs = [run("before", "v1", BEFORE, 4000, "a")];
  const page = seasonBoron(doc, "field", theoryAcres(doc, "field"), 2026);
  assert.equal(page.line, null);
  assert.equal(page.after, SET);
  const home = readFileSync(new URL("../../components/field/water-home.tsx", import.meta.url), "utf8");
  assert.equal(home.includes("From runs after {formatDay(boron.after)}"), true);
  assert.equal(home.includes("counts toward the boron limit"), true);
  const nitrogen = irrigationCredit(doc, "field", 2026, theoryAcres(doc, "field"));
  assert.equal(nitrogen.status, "credit");
  assert.ok((nitrogen.lb ?? 0) > 0);
});
