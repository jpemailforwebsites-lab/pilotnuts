import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { blankField } from "./doc.ts";
import { applyOp } from "./ops.ts";
import { freshVarietal } from "./season.ts";
import type { FieldDoc, Valve } from "./types.ts";
import {
  comingRuns,
  convertValveLength,
  dripRateText,
  effectiveRainIn,
  efficiencyText,
  hoursToMeet,
  inchFace,
  needHoursText,
  repeatRunsLeft,
  runLengthText,
  scheduleCadence,
  settingsOn,
  SOURCE_WSU,
  spacingLine,
  suggestSplit,
  valveBasis,
  WEEK_RAIN_SOURCE,
  WEEK_SOIL_BASIS,
  WEEK_STATE_TEXT,
  weekGalText,
  weekdaySchedule,
} from "./water.ts";
import { fieldWeek, type WeekDay } from "./water-kc.ts";

const NOW = "2026-11-04T15:00:00.000Z";
const TODAY = "2026-11-04";

function valve(gph = 1): Valve {
  return {
    id: "v1",
    name: "Valve 1",
    color: "#7d9a78",
    notes: "",
    deletedAt: null,
    settings: [{ emitters: 2, gph, from: "2026-01-01" }],
  };
}

function field(gph = 0.5): FieldDoc {
  const doc = blankField({
    id: "f",
    name: "Block",
    rows: 1,
    vinesPerRow: 6,
    vineFt: 5,
    rowFt: 8,
    headlandFt: 0,
    lat: 34,
    lon: -112,
    weatherZip: null,
    weatherPoint: { kind: "azmet", id: "az47" },
    now: NOW,
  });
  doc.states = doc.states.map(() => "live");
  doc.water.efficiency = 0.9;
  doc.water.rainIn = 0.25;
  doc.varietals = [freshVarietal({ id: "cab", name: "Cabernet", color: "#6f8fad" })];
  doc.varietals[0].yearPlanted = 2010;
  doc.varietals[0].stage = { name: "Post", season: 2026, setAt: NOW, setBy: "user" };
  doc.varietals[0].kc = { post: 0.64 };
  doc.valves = [valve(gph)];
  doc.valveIds = doc.valveIds.map(() => "v1");
  doc.varietalIds = doc.varietalIds.map(() => "cab");
  return doc;
}

function stationWeek(etoIn: number, rainIn: number): WeekDay[] {
  const dates = ["2026-10-29", "2026-10-30", "2026-10-31", "2026-11-01", "2026-11-02", "2026-11-03", "2026-11-04"];
  return dates.map((date, index) => ({
    date,
    et0Mm: index === 0 ? etoIn * 25.4 : 0,
    precipIn: index === 0 ? rainIn : 0,
    source: "azmet" as const,
    tmaxF: 90,
    tminF: 60,
  }));
}

test("2 h 42 m at 2 × 1.0 gal/hr is 5.4 gal/vine, and 5.4 gal is 2 h 42 m", () => {
  const drip = valve(1);
  const forward = convertValveLength(drip, "2026-11-12", 162, "minutes");
  assert.ok(forward);
  assert.equal(weekGalText(forward.gal), "5.4");
  assert.equal(settingsOn(drip, "2026-11-12").emitters, 2);
  const back = convertValveLength(drip, "2026-11-12", 5.4, "gal");
  assert.ok(back);
  assert.equal(Math.round(back.minutes), 162);
  assert.equal(runLengthText(back.minutes), "2 h 42 m");
});

test("10.8 gal/vine on 2 × 1.0 splits into 5 h 24 m, 2 runs of 2 h 42 m", () => {
  const hours = hoursToMeet(10.8, 2, 1);
  assert.ok(hours != null);
  assert.equal(needHoursText(hours), "5 h 24 m");
  assert.equal(repeatRunsLeft("2026-11-02", [1, 4]), 2);
  assert.equal(repeatRunsLeft("2026-11-04", [1, 4]), 1);
  assert.equal(repeatRunsLeft("2026-11-04", []), 1);
  const split = suggestSplit(hours, 2);
  assert.equal(split.total, "5 h 24 m");
  assert.equal(split.line, "2 runs of 2 h 42 m");
  assert.equal(split.eachMinutes, 162);
  assert.equal(runLengthText(split.eachMinutes), "2 h 42 m");

  const doc = field(1);
  const week = fieldWeek(doc, stationWeek(0.61, 0.18), "2026-11-02", "05:00");
  const basis = valveBasis(doc, week, "v1", 1, [1, 4], "2026-11-02");
  assert.equal(weekGalText(week.valves[0].gal ?? 0), "10.8");
  assert.equal(basis.state, null);
  assert.equal(basis.split?.total, "5 h 24 m");
  assert.equal(basis.split?.line, "2 runs of 2 h 42 m");
  assert.equal(basis.split?.eachMinutes, 162);
  assert.equal(basis.footer, "Need 10.8 gal/vine. Drippers give 2.0 gal/hr per vine.");
});

test("Mon and Thu save one weekdays schedule and Coming up lists the next three", () => {
  const schedule = weekdaySchedule({
    id: "s1",
    valveId: "v1",
    anchor: "2026-11-05",
    startTime: "06:00",
    minutes: 162,
    weekdays: [4, 1],
  });
  assert.equal(schedule.mode, "weekdays");
  assert.deepEqual(schedule.weekdays, [1, 4]);
  assert.equal(schedule.monthFrom, 1);
  assert.equal(schedule.monthTo, 12);
  assert.equal(schedule.active, true);
  assert.equal(schedule.reason, "");
  assert.equal(schedule.anchor, "2026-11-05");
  assert.equal(schedule.startTime, "06:00");
  assert.equal(schedule.minutes, 162);
  assert.equal(scheduleCadence(schedule), "Mon and Thu");
  const saved = applyOp(field(), {
    id: "op",
    fieldId: "f",
    type: "schedule.upsert",
    baseVersion: 0,
    schedule,
  });
  assert.equal(saved.ok, true);
  if (!saved.ok) return;
  const coming = comingRuns(saved.doc.schedules, "v1", TODAY, "05:00", 3);
  assert.equal(coming.length, 3);
  assert.deepEqual(coming.map((item) => item.date), ["2026-11-05", "2026-11-09", "2026-11-12"]);
  assert.equal(coming[0].time, "06:00");
  assert.equal(coming[0].minutes, 162);
});

test("a future one-time run is a ran WaterRun and counts only after its time", () => {
  const doc = field();
  const later = applyOp(doc, {
    id: "op1",
    fieldId: doc.id,
    type: "run.upsert",
    baseVersion: doc.version,
    run: { id: "later", valveId: "v1", date: "2026-11-05", time: "06:00", minutes: 60, status: "ran", note: "" },
  });
  assert.equal(later.ok, true);
  if (!later.ok) return;
  assert.equal(fieldWeek(later.doc, [], TODAY, "05:00").valves[0].given, 0);
  assert.ok(fieldWeek(later.doc, [], "2026-11-05", "06:00").valves[0].given > 0);
  assert.equal(fieldWeek(later.doc, [], "2026-11-05", "05:00").valves[0].given, 0);

  const evening = applyOp(doc, {
    id: "op2",
    fieldId: doc.id,
    type: "run.upsert",
    baseVersion: doc.version,
    run: { id: "eve", valveId: "v1", date: TODAY, time: "18:00", minutes: 60, status: "ran", note: "" },
  });
  assert.equal(evening.ok, true);
  if (!evening.ok) return;
  assert.equal(fieldWeek(evening.doc, [], TODAY, "05:00").valves[0].given, 0);
  assert.ok(fieldWeek(evening.doc, [], TODAY, "18:00").valves[0].given > 0);
});

test("the sheet basis matches the weekly engine, including area weather", () => {
  const doc = field();
  const week = fieldWeek(doc, stationWeek(0.61, 0.18), TODAY, "05:00");
  const basis = valveBasis(doc, week, "v1", 1, [], TODAY);
  const row = week.valves[0];
  const group = row.groups[0];
  const line = (key: string) => basis.lines.find((item) => item.key === key);
  const eto = line("eto");
  const crop = line("crop");
  const share = line("share");
  const rain = line("rain");
  const space = line("space");
  const eff = line("eff");
  const drip = line("drip");
  const soil = line("soil");
  assert.ok(eto && crop && share && rain && space && eff && drip && soil);
  assert.equal(eto.value, `${inchFace(week.etoIn)} in`);
  assert.equal(inchFace(week.etoIn), "0.61");
  assert.equal(eto.aside, week.place);
  assert.equal(week.place, "Station");
  assert.equal(eto.source, week.place);
  assert.equal(crop.value, (group.kc ?? 0).toFixed(2));
  assert.equal(crop.value, "0.64");
  assert.equal(crop.aside, group.tag);
  assert.equal(crop.source, group.source);
  assert.equal(share.value, "100%");
  assert.equal(share.aside, "Cabernet");
  assert.equal(share.groups, undefined);
  assert.equal(rain.value, `${inchFace(effectiveRainIn(week.rainIn, doc.water.rainIn))} in`);
  assert.equal(rain.aside, `${inchFace(week.rainIn)} fell`);
  assert.equal(rain.aside, "0.18 fell");
  assert.equal(rain.source, WEEK_RAIN_SOURCE);
  assert.equal(space.value, spacingLine(doc.rowFt, doc.vineFt));
  assert.equal(space.value, "8 ft rows · 5 ft vines");
  assert.equal(space.source, "Field setup");
  assert.equal(eff.value, efficiencyText(doc.water.efficiency));
  assert.equal(eff.value, "90%");
  assert.equal(eff.source, SOURCE_WSU);
  assert.equal(drip.value, dripRateText(2, 0.5));
  assert.equal(drip.aside, "Valve 1");
  assert.equal(soil.value, "not counted");
  assert.equal(soil.source, WEEK_SOIL_BASIS);
  assert.equal(basis.footer, `Need ${weekGalText(row.gal ?? 0)} gal/vine. Drippers give 1.0 gal/hr per vine.`);
  assert.equal(basis.lines.map((item) => item.label).join("|"), [
    "Water use, last 7 days",
    "Crop share",
    "Water share",
    "Rain that counted",
    "Spacing",
    "Drip efficiency",
    "Drippers",
    "Soil water",
  ].join("|"));

  const mixed = field();
  mixed.vinesPerRow = 4;
  mixed.states = mixed.states.slice(0, 4);
  mixed.valveIds = mixed.valveIds.slice(0, 4);
  mixed.varietalIds = ["cab", "cab", "syr", "syr"];
  mixed.varietals.push(freshVarietal({ id: "syr", name: "Petite Syrah", color: "#c46b8a" }));
  mixed.varietals[1].yearPlanted = 2010;
  mixed.varietals[1].stage = { name: "Post", season: 2026, setAt: NOW, setBy: "user" };
  mixed.varietals[1].kc = { post: 0.5 };
  mixed.varietals[1].waterSharePct = 60;
  const mixedWeek = fieldWeek(mixed, stationWeek(0.61, 0.18), TODAY, "05:00");
  const mixedBasis = valveBasis(mixed, mixedWeek, "v1", 1, [], TODAY);
  const groups = mixedWeek.valves[0].groups;
  const vines = groups.reduce((sum, item) => sum + item.vines, 0);
  const weighted = groups.reduce((sum, item) => sum + item.vines * item.share, 0) / vines;
  const water = mixedBasis.lines.find((item) => item.key === "share");
  assert.equal(water?.aside, "Mixed");
  assert.equal(water?.value, `${Math.round(weighted * 100)}%`);
  assert.deepEqual(water?.groups?.map((item) => item.name), groups.map((item) => item.name));
  assert.deepEqual(
    water?.groups?.map((item) => item.need),
    groups.map((item) => (item.gal == null ? "—" : `${weekGalText(item.gal)} gal/vine`)),
  );

  const areaDoc = field();
  areaDoc.weatherPoint = { kind: "grid" };
  const days = stationWeek(0.61, 0.18).map((day) => ({ ...day, source: "open-meteo" as const }));
  const areaWeek = fieldWeek(areaDoc, days, TODAY, "05:00");
  const area = valveBasis(areaDoc, areaWeek, "v1", 1, [1, 4], TODAY);
  assert.equal(area.state, "area");
  assert.equal(area.hours, null);
  assert.equal(area.split, null);
  assert.equal(area.lines.find((item) => item.key === "eto")?.aside, "Area");
  assert.equal(WEEK_STATE_TEXT.area, "Not calculated · area weather only");
});

test("the set-a-run sheet calls the engine and keeps the written copy", () => {
  const page = readFileSync(new URL("../../components/field/book-pages.tsx", import.meta.url), "utf8");
  const css = readFileSync(new URL("../../season-ui.css", import.meta.url), "utf8");
  assert.match(page, /title="Set a run"/);
  assert.match(page, /Gal per vine/);
  assert.match(page, /Planned runs are logged when they finish\. Edit any run if it ran short\./);
  assert.match(page, /valveBasis\(/);
  assert.match(page, /weekdaySchedule\(/);
  assert.match(page, /convertValveLength\(/);
  assert.match(page, /status: "ran"/);
  assert.match(page, /basis\.split && props\.editor/);
  assert.match(page, /until changed/);
  assert.match(page, /WEEK_STATE_TEXT\[basis\.state\]/);
  const sheet = page.slice(page.indexOf("function SetRunPage"), page.indexOf("function RunForm"));
  assert.doesNotMatch(sheet, /\/\s*60|\*\s*60/);
  assert.match(css, /\.sr-page \.fx-body,\s*\n\.vp-basis,\s*\n\.sr-basis \{ scrollbar-width: none; \}/);
});
