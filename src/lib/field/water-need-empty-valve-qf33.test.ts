import assert from "node:assert/strict";
import test from "node:test";
import { blankField } from "./doc.ts";
import { applyOp } from "./ops.ts";
import { stageSetOp } from "./phenology.ts";
import { freshVarietal } from "./season.ts";
import { MAP_COLORS, type FieldDoc, type Op, type Valve } from "./types.ts";
import { waterNeedLine, weekGalText } from "./water.ts";
import { fieldWeek, type WeekDay } from "./water-kc.ts";

const NOW = "2026-11-26T16:00:00.000Z";
const TODAY = "2026-11-26";

function step(doc: FieldDoc | null, op: Op): FieldDoc {
  const next = applyOp(doc, op);
  if (!next.ok) throw new Error(next.reason ?? "op failed");
  return next.doc;
}

/** Station days. et0Mm / precipIn taken from the existing water-week fixture shape (no invented weather). */
function stationDays(): WeekDay[] {
  const dates = ["2026-11-20", "2026-11-21", "2026-11-22", "2026-11-23", "2026-11-24", "2026-11-25", "2026-11-26"];
  return dates.map((date, index) => ({
    date,
    et0Mm: index === 0 ? 2.5 * 25.4 : 0,
    precipIn: index === 0 ? 1.05 : 0,
    source: "asos" as const,
    tmaxF: 70,
    tminF: 45,
  }));
}

function valveRow(id: string, name: string, color: string): Valve {
  return { id, name, color, notes: "", deletedAt: null, settings: [{ emitters: 2, gph: 1, from: "2026-01-01" }] };
}

function emptyField(stage: string | null = "Dormant"): FieldDoc {
  const seed = blankField({
    id: "qa-zip",
    name: "QA ZIP 95448",
    rows: 3,
    vinesPerRow: 3,
    vineFt: 6,
    rowFt: 8,
    headlandFt: 0,
    lat: 38.5,
    lon: -122.8,
    weatherZip: "95448",
    weatherPoint: { kind: "asos", id: "HWKC1", name: "HAWKEYE", lat: 38.73509, lon: -122.83706 },
    now: NOW,
  });
  let doc = step(null, { id: "c", fieldId: "qa-zip", type: "field.create", doc: seed, baseVersion: 0 });
  // valve.create refuses cells: [] ("Select vines before grouping them."). The valve still exists with no planted vines.
  doc.valves = [valveRow("v1", "QA Valve 1", MAP_COLORS[0]!)];
  doc.valveIds = doc.valveIds.map(() => "v1");
  if (stage && stage !== "Dormant") {
    doc = step(doc, stageSetOp(doc, 2026, stage as "Shoot", NOW));
  }
  return doc;
}

test("QF-33: dormant field with 0 planted vines shows Dormant · no water need (fails on current tree)", () => {
  const doc = emptyField("Dormant");
  const week = fieldWeek(doc, stationDays(), TODAY, "12:00");
  assert.equal(week.place, "Station");
  assert.ok(week.rainIn != null && week.rainIn > 0);
  assert.equal(week.state, "noVines");
  assert.equal(week.gal, null);
  assert.equal(week.valves[0]?.state, "noVines");
  assert.equal(waterNeedLine(week, null, null, "Dormant"), "Dormant · no water need");
  assert.equal(waterNeedLine(week, "v1", null, "Dormant"), "Dormant · no water need");
});

test("QF-33: same empty field at Shoot stage shows Add vines, never a number", () => {
  const doc = emptyField("Shoot");
  const week = fieldWeek(doc, stationDays(), TODAY, "12:00");
  assert.equal(week.state, "noVines");
  assert.equal(week.gal, null);
  const line = waterNeedLine(week, null, null, "Shoot");
  assert.equal(line, "Add vines");
  assert.equal(waterNeedLine(week, "v1", null, "Shoot"), "Add vines");
  assert.ok(!/\d/.test(line));
});

test("QF-33: planted cells with no varietal behave as 0 vines", () => {
  let doc = emptyField("Dormant");
  doc.states = doc.states.map(() => "live");
  const week = fieldWeek(doc, stationDays(), TODAY, "12:00");
  assert.equal(week.state, "noVines");
  assert.equal(waterNeedLine(week, null, null, "Dormant"), "Dormant · no water need");
  doc = emptyField("Shoot");
  doc.states = doc.states.map(() => "live");
  const week2 = fieldWeek(doc, stationDays(), TODAY, "12:00");
  assert.equal(waterNeedLine(week2, null, null, "Shoot"), "Add vines");
});

test("QF-33: mixed valves — whole field uses the planted valve; empty chip uses noVines", () => {
  const seed = blankField({
    id: "mix",
    name: "Mix",
    rows: 2,
    vinesPerRow: 2,
    vineFt: 6,
    rowFt: 8,
    headlandFt: 0,
    lat: 38.5,
    lon: -122.8,
    weatherZip: "95448",
    weatherPoint: { kind: "asos", id: "HWKC1", name: "HAWKEYE", lat: 38.73509, lon: -122.83706 },
    now: NOW,
  });
  let doc = step(null, { id: "c", fieldId: "mix", type: "field.create", doc: seed, baseVersion: 0 });
  doc.valves = [valveRow("empty", "Empty", MAP_COLORS[1]!), valveRow("planted", "Planted", MAP_COLORS[2]!)];
  doc = step(doc, {
    id: "var",
    fieldId: "mix",
    type: "varietal.create",
    baseVersion: 0,
    varietal: freshVarietal({ id: "cab", name: "Cab", color: MAP_COLORS[3]! }),
    cells: [],
  });
  doc.varietals[0]!.stage = { name: "Post", season: 2026, setAt: NOW, setBy: "user" };
  doc.varietals[0]!.kc = { post: 0.5 };
  doc.valveIds = ["empty", "empty", "planted", "planted"];
  doc.varietalIds = ["", "", "cab", "cab"];
  doc.states = ["vacant", "vacant", "live", "live"];
  const week = fieldWeek(doc, stationDays(), TODAY, "12:00");
  assert.notEqual(week.state, "noVines");
  assert.ok(week.gal != null);
  const whole = waterNeedLine(week, null, null, "Dormant");
  // waterNeedLine returns weekGalText only. The card adds "gal/vine needed" beside it.
  assert.equal(whole, weekGalText(week.gal!));
  assert.ok(/\d/.test(whole));
  assert.equal(waterNeedLine(week, "empty", null, "Dormant"), "Dormant · no water need");
});

test("QF-33 regression: valve with vines at Dormant still Dormant · no water need", () => {
  const seed = blankField({
    id: "reg",
    name: "Reg",
    rows: 1,
    vinesPerRow: 2,
    vineFt: 6,
    rowFt: 8,
    headlandFt: 0,
    lat: 38.5,
    lon: -122.8,
    weatherZip: "95448",
    weatherPoint: { kind: "asos", id: "HWKC1", name: "HAWKEYE", lat: 38.73509, lon: -122.83706 },
    now: NOW,
  });
  let doc = step(null, { id: "c", fieldId: "reg", type: "field.create", doc: seed, baseVersion: 0 });
  doc.valves = [valveRow("v1", "V", MAP_COLORS[0]!)];
  doc = step(doc, {
    id: "var",
    fieldId: "reg",
    type: "varietal.create",
    baseVersion: 0,
    varietal: freshVarietal({ id: "cab", name: "Cab", color: MAP_COLORS[3]! }),
    cells: [],
  });
  doc.varietals[0]!.stage = { name: "Dormant", season: 2026, setAt: NOW, setBy: "user" };
  doc.valveIds = ["v1", "v1"];
  doc.varietalIds = ["cab", "cab"];
  doc.states = ["live", "live"];
  const week = fieldWeek(doc, stationDays(), TODAY, "12:00");
  assert.equal(week.state, "dormant");
  assert.equal(waterNeedLine(week, null, null, "Dormant"), "Dormant · no water need");
});
