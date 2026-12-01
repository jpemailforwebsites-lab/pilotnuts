import assert from "node:assert/strict";
import test from "node:test";
import { blankField } from "./doc.ts";
import { cellAcres, displayAcres, fieldAcres, percentLive, SQ_FT_PER_ACRE, tallyField } from "./math.ts";
import { freshVarietal } from "./season.ts";
import { fieldBrixAverage } from "./season.ts";
import { cellIndex } from "./math.ts";
import { applyOp } from "./ops.ts";
import type { FieldDoc } from "./types.ts";
import { dailyGdd } from "./weather.ts";
import {
  GAL_PER_IN_FT2,
  IN_PER_GAL_FT2,
  demandGalPerVine,
  galPerVineDay,
  nominalGph,
  perVineInHr,
  runGalPerVine,
  runGallons,
} from "./water.ts";

function grid(rows = 2, vines = 2): FieldDoc {
  return blankField({
    id: "f",
    name: "Block",
    rows,
    vinesPerRow: vines,
    vineFt: 6,
    rowFt: 10,
    headlandFt: 12,
    lat: null,
    lon: null,
    weatherZip: null,
    now: "2026-06-01T12:00:00.000Z",
  });
}

test("acres, percent live, and a typed override", () => {
  assert.equal(cellAcres(6, 10), (6 * 10) / SQ_FT_PER_ACRE);
  const doc = grid();
  doc.states = ["live", "dead", "baby", "black"];
  const tally = tallyField(doc);
  assert.equal(tally.planted, 3);
  assert.equal(tally.spots, 3);
  assert.equal(percentLive(tally.live, tally.planted), 1 / 3);
  assert.equal(percentLive(0, 0), null);
  assert.equal(fieldAcres(doc), 3 * cellAcres(6, 10));
  doc.acresOverride = 4;
  assert.deepEqual(displayAcres(doc), { acres: 4, override: true });
});

test("flow, application rate, and run gallons", () => {
  const doc = grid();
  doc.states[0] = "live";
  doc.states[1] = "dead";
  const valve = {
    id: "v",
    name: "Set 1",
    color: "#7d9a78",
    notes: "",
    deletedAt: null,
    settings: [{ emitters: 1, gph: 0.5, from: "2026-01-01" }],
  };
  doc.valves = [valve];
  doc.valveIds[0] = "v";
  doc.valveIds[1] = "v";
  assert.equal(nominalGph(doc, valve, "2026-06-01"), 1);
  const inches = perVineInHr(1, 0.5, 3, 8);
  assert.ok(inches != null && Math.abs(inches - (0.5 * IN_PER_GAL_FT2) / 24) < 1e-9);
  const run = { id: "r", valveId: "v", date: "2026-06-01", time: "05:30", minutes: 90, status: "ran" as const, note: "" };
  assert.equal(runGallons(doc, valve, run), 1.5);
  assert.equal(runGalPerVine(valve, run), 0.75);
  assert.equal(runGallons(doc, valve, { ...run, status: "skipped" }), 0);
});

test("ET demand uses kc, spacing, and efficiency", () => {
  const doc = grid();
  const gal = galPerVineDay(5, 0.6, 6, 10, 0.9);
  const expected = ((5 / 25.4) * 0.6 * GAL_PER_IN_FT2 * 60) / 0.9;
  assert.ok(gal != null && Math.abs(gal - expected) < 1e-9);
  assert.equal(galPerVineDay(5, 0.6, 6, 10, 0), null);
  const demand = demandGalPerVine(doc, doc.water, [
    { date: "2026-06-01", et0Mm: 5, precipMm: 0 },
    { date: "2026-06-02", et0Mm: null, precipMm: 0 },
  ]);
  assert.ok(gal != null && Math.abs(demand - gal) < 1e-9);
});

test("growing degree days and vine-weighted Brix", () => {
  assert.equal(dailyGdd(86, 50, false), 18);
  assert.equal(dailyGdd(100, 40, true), 18);
  assert.equal(dailyGdd(60, 40, false), 0);
  const doc = grid();
  const a = freshVarietal({ id: "a", name: "A", color: "#7d9a78" });
  const b = freshVarietal({ id: "b", name: "B", color: "#6e7f99" });
  doc.varietals = [a, b];
  doc.states[0] = "live";
  doc.states[1] = "live";
  doc.states[2] = "live";
  doc.varietalIds[0] = "a";
  doc.varietalIds[1] = "a";
  doc.varietalIds[2] = "b";
  doc.ripeness = [
    { id: "s1", date: "2026-08-01", varietalId: "a", brixTenths: 200, ph: null, ta: null, berries: null, method: "" },
    { id: "s2", date: "2026-08-02", varietalId: "b", brixTenths: 220, ph: null, ta: null, berries: null, method: "" },
  ];
  const average = fieldBrixAverage(doc, "2026-08-02");
  assert.ok(average);
  assert.equal(average?.vines, 3);
  assert.ok(average && Math.abs(average.brix - (2 * 20 + 22) / 3) < 1e-9);
  assert.equal(cellIndex(doc.vinesPerRow, 1, 1), 0);
});

test("a 120 by 120 field tallies and paints quickly", () => {
  const doc = grid(120, 120);
  for (let i = 0; i < doc.states.length; i += 2) doc.states[i] = "live";
  const started = performance.now();
  const tally = tallyField(doc);
  const acres = fieldAcres(doc);
  const painted = applyOp(doc, {
    id: "paint",
    fieldId: doc.id,
    type: "paint",
    baseVersion: 0,
    cells: [{ r: 120, v: 120, state: "dead", before: "vacant" }],
  });
  const ms = performance.now() - started;
  assert.equal(tally.spots, 120 * 120);
  assert.equal(tally.live, (120 * 120) / 2);
  assert.ok(acres > 0);
  assert.equal(painted.ok, true);
  assert.ok(ms < 1000, `120x120 took ${ms.toFixed(1)} ms`);
});
