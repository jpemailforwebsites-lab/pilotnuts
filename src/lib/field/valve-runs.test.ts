import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { blankField } from "./doc.ts";
import type { FieldDoc, Schedule, WaterRun } from "./types.ts";
import {
  comingRuns,
  effectiveRunsInRange,
  nextRun,
  plannedMinutesAt,
  ranShortText,
  runLengthText,
  scheduleCadence,
  skipFace,
  sumGalPerVine,
  timeKey,
  waterWeek,
  weekSpanLabel,
} from "./water.ts";

const TODAY = "2026-11-04";

function field(): FieldDoc {
  const doc = blankField({
    id: "f",
    name: "Block",
    rows: 1,
    vinesPerRow: 4,
    vineFt: 5,
    rowFt: 8,
    headlandFt: 0,
    lat: 34,
    lon: -112,
    weatherZip: null,
    now: "2026-11-04T15:00:00.000Z",
  });
  doc.states = doc.states.map(() => "live");
  doc.valves = [{
    id: "v1",
    name: "Valve 1",
    color: "#7d9a78",
    notes: "",
    deletedAt: null,
    settings: [{ emitters: 2, gph: 0.5, from: "2026-01-01" }],
  }];
  doc.valveIds = doc.valveIds.map(() => "v1");
  doc.schedules = [schedule()];
  return doc;
}

function schedule(): Schedule {
  return {
    id: "s1",
    valveId: "v1",
    monthFrom: 1,
    monthTo: 12,
    mode: "weekdays",
    weekdays: [1, 4],
    everyN: 1,
    anchor: "2026-01-01",
    startTime: "06:00",
    minutes: 81,
    active: true,
    reason: "",
  };
}

function manual(partial: Partial<WaterRun> & Pick<WaterRun, "time" | "minutes" | "status">): WaterRun {
  return {
    id: "m1",
    valveId: "v1",
    date: "2026-10-29",
    note: "",
    ...partial,
  };
}

test("a same-slot manual replaces the auto run and the week's given drops", () => {
  const doc = field();
  const auto = effectiveRunsInRange(doc, "2026-10-29", "2026-10-29", "v1");
  assert.equal(auto.length, 1);
  assert.equal(auto[0].auto, true);
  assert.equal(auto[0].minutes, 81);
  const before = sumGalPerVine(doc, "v1", auto);

  doc.runs = [manual({ time: "6:00", minutes: 60, status: "ran" })];
  const edited = effectiveRunsInRange(doc, "2026-10-29", "2026-10-29", "v1");
  assert.equal(edited.length, 1);
  assert.equal(edited[0].auto, false);
  assert.equal(edited[0].minutes, 60);
  assert.ok(sumGalPerVine(doc, "v1", edited) < before);
  assert.equal(plannedMinutesAt(doc.schedules, "v1", "2026-10-29", "6:00"), 81);
  assert.equal(ranShortText(60, 81), "Ran short · 1 h 00 of 1 h 21");
  assert.equal(runLengthText(60), "1 h 00 m");
  assert.equal(runLengthText(81), "1 h 21 m");
  assert.equal(timeKey("6:00"), timeKey("06:00"));
});

test("a manual at a different time the same day keeps the scheduled run", () => {
  const doc = field();
  doc.runs = [manual({ time: "07:00", minutes: 30, status: "ran" })];
  const runs = effectiveRunsInRange(doc, "2026-10-29", "2026-10-29", "v1");
  assert.equal(runs.length, 2);
  assert.equal(runs.filter((run) => run.auto).length, 1);
  assert.equal(runs.find((run) => run.auto)?.minutes, 81);
  assert.equal(runs.find((run) => !run.auto)?.minutes, 30);
});

test("a skipped slot counts 0 and reads Skipped", () => {
  const doc = field();
  doc.runs = [manual({ time: "06:00", minutes: 81, status: "skipped" })];
  const runs = effectiveRunsInRange(doc, "2026-10-29", "2026-10-29", "v1");
  assert.equal(runs.length, 1);
  assert.equal(runs[0].status, "skipped");
  assert.equal(sumGalPerVine(doc, "v1", runs), 0);
  assert.equal(skipFace(null), "Skipped");
  assert.equal(skipFace(""), "Skipped");
  assert.equal(skipFace("   "), "Skipped");
  assert.equal(skipFace("Jake"), "Skipped by Jake");
});

test("Mon and Thu at 6:00 lists the next run and the next three", () => {
  const doc = field();
  assert.equal(scheduleCadence(doc.schedules[0]), "Mon and Thu");
  const next = nextRun(doc.schedules, "v1", TODAY, "05:00");
  assert.deepEqual(next, { date: "2026-11-05", time: "06:00", minutes: 81 });
  const upcoming = comingRuns(doc.schedules, "v1", TODAY, "05:00", 3);
  assert.deepEqual(upcoming.map((run) => run.date), ["2026-11-05", "2026-11-09", "2026-11-12"]);
  assert.equal(upcoming.every((run) => run.time === "06:00" && run.minutes === 81), true);
  const later = comingRuns(doc.schedules, "v1", "2026-11-05", "07:00", 3);
  assert.equal(later[0]?.date, "2026-11-09");
  assert.equal(later.length, 3);

  const week = waterWeek(TODAY);
  const counted = effectiveRunsInRange(doc, week.start, TODAY, "v1").filter((run) => run.date <= TODAY);
  assert.equal(counted.some((run) => run.date > TODAY), false);
  assert.equal(counted.some((run) => run.date === "2026-11-05"), false);
  assert.equal(counted.some((run) => run.date === "2026-11-02"), true);
});

test("week labels and the valve page copy", () => {
  assert.equal(weekSpanLabel("2026-11-02", "2026-11-08", true), "THIS WEEK");
  assert.equal(weekSpanLabel("2026-11-02", "2026-11-08", false), "NOV 2 – 8");
  assert.equal(weekSpanLabel("2026-10-26", "2026-11-01", false), "OCT 26 – NOV 1");

  const page = readFileSync(new URL("../../components/field/book-pages.tsx", import.meta.url), "utf8");
  const body = page.slice(page.indexOf("export function ValveScreen"), page.indexOf("export function VarietalScreen"));
  assert.match(body, /Overview/);
  assert.match(body, /Schedule/);
  assert.match(body, /Runs/);
  assert.match(body, /Show on map/);
  assert.match(body, /\+ Set a run/);
  assert.match(body, /\+ Log a run/);
  assert.match(body, /Why ›/);
  assert.equal(body.includes("swatch-live"), false);
  assert.equal(body.includes("valve.color"), false);
  assert.match(body, /varietal\.color/);

  const app = readFileSync(new URL("../../components/field/field-app.tsx", import.meta.url), "utf8");
  assert.match(app, /back="‹ Water"/);
  assert.match(app, /onOpenValve=\{\(id\) => setPlanValveId\(id\)\}/);
});
