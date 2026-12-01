import assert from "node:assert/strict";
import test from "node:test";
import { blankField } from "./doc.ts";
import { freshVarietal } from "./season.ts";
import type { FieldDoc, PhenoEntry } from "./types.ts";
import { fieldWeek, type WeekDay } from "./water-kc.ts";
import { waterNeedLine, weekGalText } from "./water.ts";

const NOW = "2026-11-04T15:00:00.000Z";
const TODAY = "2026-11-04";

function baseField(opts: { vineFt?: number; rowFt?: number; trellis?: boolean } = {}): FieldDoc {
  const doc = blankField({
    id: "f",
    name: "QA Otter 1",
    rows: 1,
    vinesPerRow: 4,
    vineFt: opts.vineFt ?? 5,
    rowFt: opts.rowFt ?? 8,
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
  const v = freshVarietal({ id: "cab", name: "Cabernet", color: "#6f8fad" });
  v.yearPlanted = 2010;
  v.stage = { name: "Shoot", season: 2026, setAt: NOW, setBy: "user" };
  if (opts.trellis === false) v.trellisKind = "other";
  doc.varietals = [v];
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

function withBudbreak(doc: FieldDoc): FieldDoc {
  const entry: PhenoEntry = {
    id: "ph-bud",
    varietalId: "cab",
    kind: "budbreak",
    date: "2026-03-15",
    note: "",
  };
  doc.phenology = [entry];
  return doc;
}

function stationWeek(source: "azmet" | "open-meteo" = "azmet"): WeekDay[] {
  const dates = ["2026-10-29", "2026-10-30", "2026-10-31", "2026-11-01", "2026-11-02", "2026-11-03", "2026-11-04"];
  return dates.map((date, index) => ({
    date,
    et0Mm: index === 0 ? 0.61 * 25.4 : 0,
    precipIn: index === 0 ? 0 : 0,
    source,
    tmaxF: 90,
    tminF: 60,
  }));
}

test("QF-28: no budbreak phenology → Log budbreak", () => {
  const doc = baseField();
  const week = fieldWeek(doc, stationWeek(), TODAY, "15:00");
  assert.equal(week.state, "logBudbreak");
  assert.equal(waterNeedLine(week, "v1", "cab"), "Log budbreak");
});

test("QF-28: budbreak but no trellis → Measure shade", () => {
  const doc = withBudbreak(baseField({ trellis: false }));
  const week = fieldWeek(doc, stationWeek(), TODAY, "15:00");
  assert.equal(week.state, "measureShade");
  assert.equal(waterNeedLine(week, "v1", "cab"), "Measure shade");
});

test("QF-28: budbreak + trellis + all open-meteo → No weather yet", () => {
  const doc = withBudbreak(baseField());
  const week = fieldWeek(doc, stationWeek("open-meteo"), TODAY, "15:00");
  assert.equal(week.state, "area");
  assert.equal(waterNeedLine(week, "v1", "cab"), "No weather yet");
});

test("QF-28: missing spacing → Add spacing", () => {
  const doc = withBudbreak(baseField({ vineFt: 0, rowFt: 0 }));
  const week = fieldWeek(doc, stationWeek(), TODAY, "15:00");
  assert.equal(week.state, "spacing");
  assert.equal(waterNeedLine(week, "v1", "cab"), "Add spacing");
});

test("QF-28: need computes → line is the model's gal text", () => {
  const doc = withBudbreak(baseField());
  doc.varietals[0]!.kc = { shoot: 0.4 };
  const week = fieldWeek(doc, stationWeek(), TODAY, "15:00");
  assert.equal(week.state, null);
  assert.ok(week.gal != null);
  const line = waterNeedLine(week, "v1", "cab");
  assert.equal(line, weekGalText(week.gal!));
  const valveGal = week.valves.find((valve) => valve.id === "v1")?.gal;
  assert.equal(line, weekGalText(valveGal!));
});
