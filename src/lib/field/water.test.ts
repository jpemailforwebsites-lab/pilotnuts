import assert from "node:assert/strict";
import test from "node:test";
import { blankField } from "./doc.ts";
import { applyOp } from "./ops.ts";
import { makeSample } from "./sample.ts";
import { freshVarietal } from "./season.ts";
import type { FieldDoc, Op, Schedule, Valve, WaterRun } from "./types.ts";
import { formatFixed } from "./math.ts";
import {
  applicationInHr,
  demandGalPerVine,
  galPerVineDay,
  hoursToMeet,
  kcFor,
  monthInRange,
  nominalGph,
  parseOpenMeteo,
  perVineInHr,
  plannedMinutes,
  precipInches,
  rainPeak,
  runGallons,
  runGalPerVine,
  scheduleOn,
  seasonStart,
  settingsOn,
  stageForMonth,
  sumGalPerVine,
  valveApplicationInHr,
  varietalGalPerVine,
  vinesOnValve,
} from "./water.ts";

function grid(): FieldDoc {
  const doc = blankField({
    id: "f1",
    name: "North",
    rows: 2,
    vinesPerRow: 4,
    vineFt: 3,
    rowFt: 8,
    headlandFt: 12,
    lat: null,
    lon: null,
    weatherZip: null,
    now: "2026-03-01T00:00:00.000Z",
  });
  doc.states = doc.states.map(() => "live");
  return doc;
}

function valve(partial?: Partial<Valve>): Valve {
  return {
    id: "v1",
    name: "Set A",
    color: "#7d9a78",
    notes: "",
    deletedAt: null,
    settings: [{ emitters: 1, gph: 0.5, from: "2026-01-01" }],
    ...partial,
  };
}

test("one emitter at 0.5 gph on 3 by 8 ft is 0.033 in/hr", () => {
  const inches = perVineInHr(1, 0.5, 3, 8);
  assert.ok(inches != null);
  assert.equal(formatFixed(inches, 3), "0.033");
  assert.ok(Math.abs(inches - (0.5 * 1.6046) / 24) < 1e-12);
  const doc = grid();
  doc.valves = [valve()];
  doc.valveIds = doc.valveIds.map(() => "v1");
  const rate = valveApplicationInHr(doc, doc.valves[0], "2026-06-01");
  assert.equal(formatFixed(rate ?? 0, 3), "0.033");
  assert.equal(applicationInHr(nominalGph(doc, doc.valves[0], "2026-06-01"), 8 * 3 * 8)?.toFixed(6), rate?.toFixed(6));
});

test("nominal flow counts dead and vacant field spaces and skips black", () => {
  const doc = grid();
  doc.states[0] = "dead";
  doc.states[1] = "baby";
  doc.states[2] = "vacant";
  doc.states[3] = "black";
  doc.edges[1] = { start: 1, end: 0, startLocked: false, endLocked: false };
  doc.valves = [valve({ settings: [{ emitters: 2, gph: 0.5, from: "2026-01-01" }] })];
  doc.valveIds = doc.valveIds.map((_, index) => (index < 4 ? "v1" : ""));
  assert.equal(vinesOnValve(doc, "v1").planted, 2);
  assert.equal(nominalGph(doc, doc.valves[0], "2026-06-01"), 3);
});

test("dated settings stay with the run and cannot move backward", () => {
  const doc = grid();
  doc.valves = [
    valve({
      settings: [
        { emitters: 1, gph: 0.5, from: "2026-01-01" },
        { emitters: 2, gph: 1, from: "2026-06-01" },
      ],
    }),
  ];
  assert.equal(settingsOn(doc.valves[0], "2026-05-01").gph, 0.5);
  assert.equal(settingsOn(doc.valves[0], "2026-06-01").emitters, 2);
  const early: WaterRun = { id: "r1", valveId: "v1", date: "2026-05-01", time: "05:00", minutes: 60, status: "ran", note: "" };
  assert.equal(runGalPerVine(doc.valves[0], early), 0.5);
  const skipped: WaterRun = { ...early, id: "r2", status: "skipped" };
  assert.equal(runGalPerVine(doc.valves[0], skipped), 0);
  assert.equal(runGallons(doc, doc.valves[0], skipped), 0);
  doc.valveIds = doc.valveIds.map(() => "v1");
  const back: Op = {
    id: "p",
    fieldId: doc.id,
    type: "valve.patch",
    valveId: "v1",
    baseVersion: 0,
    settings: { emitters: 4, gph: 1, from: "2026-03-01" },
  };
  assert.equal(applyOp(doc, back).ok, false);
  const same: Op = {
    ...back,
    id: "p2",
    settings: { emitters: 2, gph: 0.75, from: "2026-06-01" },
  };
  const replaced = applyOp(doc, same);
  assert.equal(replaced.ok, true);
  if (!replaced.ok) return;
  assert.equal(settingsOn(replaced.doc.valves[0], "2026-06-01").gph, 0.75);
  assert.equal(replaced.doc.valves[0].settings.length, 2);
});

test("runs record, edit, delete, and survive valve removal", () => {
  const doc = grid();
  doc.valves = [valve()];
  doc.valveIds[0] = "v1";
  const run: WaterRun = { id: "r1", valveId: "v1", date: "2026-04-02", time: "06:15", minutes: 30, status: "ran", note: "rain" };
  const added = applyOp(doc, { id: "a", fieldId: doc.id, type: "run.upsert", baseVersion: 0, run });
  assert.equal(added.ok, true);
  if (!added.ok) return;
  assert.equal(runGallons(added.doc, added.doc.valves[0], run), nominalGph(added.doc, added.doc.valves[0], run.date) * 0.5);
  const edited = applyOp(added.doc, {
    id: "b",
    fieldId: doc.id,
    type: "run.upsert",
    baseVersion: 0,
    run: { ...run, minutes: 45, status: "skipped" },
  });
  assert.equal(edited.ok, true);
  if (!edited.ok) return;
  assert.equal(edited.doc.runs[0].minutes, 45);
  assert.equal(edited.doc.runs[0].status, "skipped");
  const removed = applyOp(edited.doc, { id: "c", fieldId: doc.id, type: "entity.delete", kind: "valve", entityId: "v1", baseVersion: 0 });
  assert.equal(removed.ok, true);
  if (!removed.ok) return;
  assert.equal(removed.doc.runs.length, 1);
  assert.equal(removed.doc.valveIds[0], "");
  const again = applyOp(removed.doc, { id: "d", fieldId: doc.id, type: "run.delete", baseVersion: 0, runId: "missing" });
  assert.equal(again.ok, true);
  const blocked = applyOp(removed.doc, {
    id: "e",
    fieldId: doc.id,
    type: "run.upsert",
    baseVersion: 0,
    run: { ...run, id: "r2" },
  });
  assert.equal(blocked.ok, false);
  const names = applyOp(doc, {
    id: "n",
    fieldId: doc.id,
    type: "valve.create",
    baseVersion: 0,
    valve: valve({ id: "v2", name: "set a" }),
    cells: [{ r: 1, v: 2, before: "" }],
  });
  assert.equal(names.ok, false);
});

test("varietal gallons weight each valve and count dead vines", () => {
  const doc = grid();
  doc.states[0] = "dead";
  doc.valves = [
    valve(),
    valve({ id: "v2", name: "Set B", settings: [{ emitters: 1, gph: 1, from: "2026-01-01" }] }),
  ];
  doc.varietals = [freshVarietal({ id: "g", name: "Grenache", color: "#6e7f99", berry: "red" })];
  doc.valveIds = ["v1", "v1", "v2", "v2", "", "", "", ""];
  doc.varietalIds = ["g", "g", "g", "g", "", "", "", ""];
  const runs: WaterRun[] = [
    { id: "a", valveId: "v1", date: "2026-05-01", time: "05:00", minutes: 60, status: "ran", note: "" },
    { id: "b", valveId: "v2", date: "2026-05-02", time: "05:00", minutes: 60, status: "ran", note: "" },
    { id: "c", valveId: "v2", date: "2026-05-03", time: "05:00", minutes: 60, status: "skipped", note: "" },
  ];
  const gal = varietalGalPerVine(doc, "g", runs);
  assert.ok(gal != null);
  assert.ok(Math.abs(gal - (2 * 0.5 + 2 * 1) / 4) < 1e-12);
  assert.equal(sumGalPerVine(doc, "v1", runs), 0.5);
});

test("season, schedule, and ET demand follow the published factors", () => {
  assert.equal(seasonStart("2026-03-02", "01-01"), "2026-01-01");
  assert.equal(seasonStart("2026-02-01", "03-01"), "2025-03-01");
  assert.equal(stageForMonth(1), "dormant");
  assert.equal(stageForMonth(3), "bud");
  assert.equal(stageForMonth(7), "veraison");
  assert.equal(stageForMonth(10), "post");
  const doc = makeSample();
  assert.equal(kcFor(doc.water, "2026-07-15"), 0.75);
  const canopy = kcFor({ ...doc.water, canopyPct: 50 }, "2026-07-15");
  assert.ok(Math.abs(canopy - 0.85) < 1e-12);
  const day = galPerVineDay(25.4, 0.6, 3, 8, 0.9);
  assert.ok(day != null);
  assert.ok(Math.abs(day - (0.6 * 0.6234 * 3 * 8) / 0.9) < 1e-12);
  const hours = hoursToMeet(day, 1, 0.5);
  assert.ok(hours != null);
  assert.ok(Math.abs(hours - day / 0.5) < 1e-12);
  const demand = demandGalPerVine(doc, doc.water, [
    { date: "2026-07-15", et0Mm: 25.4, precipMm: 0 },
    { date: "2026-07-16", et0Mm: null, precipMm: 2 },
  ]);
  const one = galPerVineDay(25.4, 0.75, doc.vineFt, doc.rowFt, 0.9);
  assert.equal(demand, one);
  assert.equal(monthInRange(12, 11, 2), true);
  assert.equal(monthInRange(6, 11, 2), false);
  const schedule: Schedule = {
    id: "s",
    valveId: "sample-valve",
    monthFrom: 11,
    monthTo: 2,
    mode: "weekdays",
    weekdays: [0, 1, 2, 3, 4, 5, 6],
    everyN: 1,
    anchor: "2026-01-01",
    startTime: "05:30",
    minutes: 90,
    active: true,
    reason: "",
  };
  assert.equal(scheduleOn(schedule, "2026-12-15"), true);
  assert.equal(scheduleOn(schedule, "2026-06-15"), false);
  assert.equal(scheduleOn({ ...schedule, weekdays: [1], monthFrom: 1, monthTo: 12 }, "2026-03-02"), true);
  assert.equal(scheduleOn({ ...schedule, weekdays: [1], monthFrom: 1, monthTo: 12 }, "2026-03-03"), false);
  const every: Schedule = { ...schedule, mode: "every", everyN: 2, anchor: "2026-03-01", monthFrom: 1, monthTo: 12 };
  assert.equal(scheduleOn(every, "2026-03-01"), true);
  assert.equal(scheduleOn(every, "2026-03-02"), false);
  assert.equal(scheduleOn(every, "2026-03-03"), true);
  assert.equal(plannedMinutes([every], "sample-valve", "2026-03-01", "2026-03-03"), 180);
  const parsed = parseOpenMeteo({
    daily: { time: ["2026-10-01", "2026-10-02"], et0_fao_evapotranspiration: [4, null], precipitation_sum: [2, 0] },
  });
  assert.equal(parsed.length, 2);
  assert.ok(Math.abs(precipInches(2) - 2 / 25.4) < 1e-12);
  const peak = rainPeak(parsed, "2026-10-01");
  assert.equal(peak?.kind, "recorded");
  assert.ok((peak?.inches ?? 0) >= 0.05);
  const old = rainPeak(
    [{ date: "2026-09-20", et0Mm: 1, precipMm: 40 }, { date: "2026-10-02", et0Mm: 1, precipMm: 0 }],
    "2026-10-01",
  );
  assert.equal(old?.date, "2026-10-02");
  assert.equal(old?.kind, "forecast");
});
