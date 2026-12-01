import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { blankField } from "./doc.ts";
import { freshVarietal } from "./season.ts";
import type { FieldDoc, LaborEntry, ScoutLog } from "./types.ts";
import { hoursToMeet, needHoursText, weekGalPerVine, weekGalText, weekRainLine, WEEK_STATE_TEXT } from "./water.ts";
import { fieldWeek, type WeekDay } from "./water-kc.ts";

const NOW = "2026-11-04T15:00:00.000Z";
const TODAY = "2026-11-04";

function field(): FieldDoc {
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
  doc.valves = [{
    id: "v1",
    name: "Valve 1",
    color: "#7d9a78",
    notes: "",
    deletedAt: null,
    settings: [{ emitters: 2, gph: 0.5, from: "2026-01-01" }],
  }];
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

function replant(cells: { r: number; v: number }[]): ScoutLog {
  return {
    id: "need",
    kind: "replant",
    date: "2026-05-01",
    scope: "vines",
    varietalId: "cab",
    valveId: "v1",
    cells,
    note: "",
    photos: [],
    pest: "",
    pestOther: "",
    severityMode: "",
    incidencePct: null,
    severityPct: null,
    scale: null,
    replant: "done",
    resolvedAt: NOW,
  };
}

function plant(): LaborEntry {
  return {
    id: "hours",
    date: "2026-06-03",
    task: "Plant",
    crew: 1,
    workers: "",
    hours: 2,
    category: "plant",
    varietalId: "cab",
    valveId: "v1",
    issueId: "need",
  };
}

test("worked example is 10.8 gal/vine and the hour line rounds to 10 h 49 m", () => {
  const gal = weekGalPerVine(0.61, 0.64, 1, 0.18, 0.25, 5, 8, 0.9);
  assert.ok(gal != null);
  assert.ok(Math.abs(gal - (0.61 * 0.64 * 40 * 0.623) / 0.9) < 1e-9);
  assert.equal(weekGalText(gal), "10.8");
  const hours = hoursToMeet(gal, 2, 0.5);
  assert.ok(hours != null);
  assert.equal(needHoursText(hours), "10 h 49 m");
  assert.equal(weekRainLine("Post-harvest", 0.18, false, false), "Post-harvest · rain 0.18 in too light to count");
  const doc = field();
  const week = fieldWeek(doc, stationWeek(0.61, 0.18), TODAY, "05:00");
  assert.equal(week.state, null);
  assert.equal(week.area, false);
  assert.equal(week.rainCounts, false);
  assert.equal(week.rainIn, 0.18);
  assert.equal(weekGalText(week.gal ?? 0), "10.8");
  assert.equal(week.valves[0].state, null);
  assert.equal(weekGalText(week.valves[0].gal ?? 0), "10.8");
  assert.equal(needHoursText(week.valves[0].hours ?? 0), "10 h 49 m");
  assert.equal(week.valves[0].groups[0].share, 1);
});

test("a two-varietal valve is the vine-weighted need, with each group kept", () => {
  const doc = field();
  doc.vinesPerRow = 4;
  doc.states = doc.states.slice(0, 4);
  doc.valveIds = doc.valveIds.slice(0, 4);
  doc.varietalIds = ["cab", "cab", "syr", "syr"];
  doc.varietals.push(freshVarietal({ id: "syr", name: "Petite Syrah", color: "#c46b8a" }));
  doc.varietals[1].yearPlanted = 2010;
  doc.varietals[1].stage = { name: "Post", season: 2026, setAt: NOW, setBy: "user" };
  doc.varietals[1].kc = { post: 0.5 };
  doc.varietals[1].waterSharePct = 60;
  const week = fieldWeek(doc, stationWeek(0.61, 0.18), TODAY, "05:00");
  const full = weekGalPerVine(0.61, 0.64, 1, 0.18, 0.25, 5, 8, 0.9)!;
  const partial = weekGalPerVine(0.61, 0.5, 0.6, 0.18, 0.25, 5, 8, 0.9)!;
  const valve = week.valves[0];
  assert.equal(valve.groups.length, 2);
  assert.equal(valve.groups[0].gal, full);
  assert.equal(valve.groups[1].name, "Petite Syrah");
  assert.equal(valve.groups[1].share, 0.6);
  assert.equal(valve.groups[1].gal, partial);
  assert.equal(valve.gal, (2 * full + 2 * partial) / 4);
});

test("three young replant cells are their own group at share 1 with young kc", () => {
  const doc = field();
  doc.varietals[0].stage = { name: "Bloom", season: 2026, setAt: NOW, setBy: "user" };
  doc.varietals[0].kc = { bloom: 0.64 };
  doc.scouts = [replant([{ r: 1, v: 1 }, { r: 1, v: 2 }, { r: 1, v: 3 }])];
  doc.labor = [plant()];
  const week = fieldWeek(doc, stationWeek(0.61, 0), TODAY, "05:00");
  const valve = week.valves[0];
  const mature = weekGalPerVine(0.61, 0.64, 1, 0, 0.25, 5, 8, 0.9)!;
  const youngGal = weekGalPerVine(0.61, 0.35, 1, 0, 0.25, 5, 8, 0.9)!;
  const young = valve.groups.find((group) => group.young);
  assert.ok(young);
  assert.equal(young.name, "Young 3");
  assert.equal(young.vines, 3);
  assert.equal(young.share, 1);
  assert.ok(Math.abs((young.kc ?? 0) - 0.35) < 1e-9);
  assert.equal(young.gal, youngGal);
  assert.equal(valve.groups[0].vines, 3);
  assert.equal(valve.groups[0].gal, mature);
  assert.equal(valve.gal, (3 * mature + 3 * youngGal) / 6);
});

test("no station gives the area state and no gallons", () => {
  const doc = field();
  doc.weatherPoint = { kind: "grid" };
  const days = stationWeek(0.61, 0.18).map((day) => ({ ...day, source: "open-meteo" as const }));
  const week = fieldWeek(doc, days, TODAY, "05:00");
  assert.equal(week.state, "area");
  assert.equal(week.gal, null);
  assert.equal(WEEK_STATE_TEXT[week.state], "Not calculated · area weather only");
  assert.equal(week.valves[0].gal, null);
  assert.equal(week.area, true);
});

test("missing spacing wins over area weather", () => {
  const doc = field();
  doc.vineFt = 0;
  doc.weatherPoint = { kind: "grid" };
  const week = fieldWeek(doc, [], TODAY, "05:00");
  assert.equal(week.state, "spacing");
  assert.equal(week.gal, null);
  assert.equal(WEEK_STATE_TEXT.spacing, "Add spacing");
});

test("log budbreak, measure shade, and dormant block a number", () => {
  const bud = field();
  bud.varietals[0].kc = {};
  bud.varietals[0].stage = { name: "Bloom", season: 2026, setAt: NOW, setBy: "user" };
  assert.equal(fieldWeek(bud, stationWeek(0.61, 0), TODAY, "05:00").state, "logBudbreak");

  const shade = field();
  shade.rowFt = 7.6;
  shade.varietals[0].kc = {};
  shade.varietals[0].trellisKind = "vsp";
  shade.varietals[0].stage = { name: "Bloom", season: 2026, setAt: NOW, setBy: "user" };
  shade.phenology = [{ id: "b", varietalId: "cab", kind: "budbreak", date: "2026-03-15", note: "" }];
  assert.equal(fieldWeek(shade, stationWeek(0.61, 0), TODAY, "05:00").state, "measureShade");

  const asleep = field();
  asleep.varietals[0].stage = { name: "Dormant", season: 2026, setAt: NOW, setBy: "user" };
  asleep.varietals[0].kc = {};
  const week = fieldWeek(asleep, stationWeek(0.61, 0), TODAY, "05:00");
  assert.equal(week.state, "dormant");
  assert.equal(week.gal, null);
  assert.equal(WEEK_STATE_TEXT.dormant, "Dormant · no water need");
});

test("an area day is tagged and is not added into the gallons", () => {
  const doc = field();
  const days = stationWeek(0.61, 0.18);
  days[1] = { ...days[1], source: "open-meteo", precipIn: 2, et0Mm: 25.4 };
  const clean = fieldWeek(doc, stationWeek(0.61, 0.18), TODAY, "05:00");
  const mixed = fieldWeek(doc, days, TODAY, "05:00");
  assert.equal(mixed.area, true);
  assert.equal(mixed.gal, clean.gal);
  assert.equal(mixed.rainIn, clean.rainIn);
  assert.equal(weekRainLine("Post-harvest", mixed.rainIn, mixed.rainCounts, mixed.area).endsWith("· area weather"), true);
});

test("plan, the field menu, and data open Water without moving Advance", () => {
  const plan = readFileSync(new URL("../../components/field/plan-screen.tsx", import.meta.url), "utf8");
  const app = readFileSync(new URL("../../components/field/field-app.tsx", import.meta.url), "utf8");
  const data = readFileSync(new URL("../../components/field/data-landing.tsx", import.meta.url), "utf8");
  const focus = readFileSync(new URL("../../components/field/focus.tsx", import.meta.url), "utf8");
  assert.match(plan, />Nutrients</);
  assert.match(plan, />Water</);
  assert.match(plan, /<StageBar /);
  assert.match(app, /Water schedule/);
  assert.match(app, /Plan ›/);
  const setup = app.indexOf("Field setup");
  const schedule = app.indexOf("Water schedule");
  assert.ok(setup > 0 && schedule > setup);
  assert.match(data, /Valves and varietals/);
  assert.match(focus, /onOpenWaterPlan/);
  assert.doesNotMatch(app, /GDD never|heat units advance/i);
});
