import assert from "node:assert/strict";
import test from "node:test";
import { climateFromPlace } from "./climate.ts";
import { fieldFromCsv, fieldToCsv, hoursToCsv } from "./csv.ts";
import { autoEdges, blankField, expandField, normalizeDoc, proposeEdge } from "./doc.ts";
import { guessTimezone } from "./geo.ts";
import {
  displayAcres,
  fieldAcres,
  formatFixed,
  formatPercent,
  headlandAcres,
  omittedInRow,
  percentLive,
  plantedAcres,
  tallyField,
} from "./math.ts";
import { applyOp, foreignCells, nextBackoffMs, shouldPause } from "./ops.ts";
import { makeSample } from "./sample.ts";
import type { FieldDoc, Op } from "./types.ts";
import { formatVolume, parseHours } from "./units.ts";

function grid(): FieldDoc {
  return blankField({
    id: "f1",
    name: "North",
    rows: 4,
    vinesPerRow: 6,
    vineFt: 6,
    rowFt: 8,
    headlandFt: 12,
    lat: null,
    lon: null,
    weatherZip: null,
    now: "2026-03-01T00:00:00.000Z",
  });
}

test("omitted cells clamp to the row", () => {
  assert.equal(omittedInRow({ start: 1, end: 6, startLocked: false, endLocked: false }, 6), 0);
  assert.equal(omittedInRow({ start: 3, end: 5, startLocked: false, endLocked: false }, 6), 3);
  assert.equal(omittedInRow({ start: 8, end: 2, startLocked: false, endLocked: false }, 6), 6);
  assert.equal(omittedInRow({ start: 100, end: 120, startLocked: false, endLocked: false }, 6), 6);
});

test("acres drop cells outside edges and keep full precision until display", () => {
  const doc = grid();
  doc.edges[0] = { start: 2, end: 5, startLocked: false, endLocked: false };
  const expected = (4 * 6 - 2) * ((6 * 8) / 43560);
  assert.ok(Math.abs(fieldAcres(doc) - expected) < 1e-12);
  assert.notEqual(fieldAcres(doc), Number(formatFixed(fieldAcres(doc), 2)));
  doc.acresOverride = 1.5;
  assert.deepEqual(displayAcres(doc), { acres: 1.5, override: true });
});

test("headland and planted acres ignore the typed override", () => {
  const doc = grid();
  doc.states[0] = "live";
  doc.states[1] = "dead";
  doc.states[2] = "baby";
  doc.acresOverride = 9;
  assert.equal(headlandAcres(doc), ((4 * 8 + 24) * (6 * 6 + 24)) / 43560);
  assert.equal(plantedAcres(doc), (3 * 6 * 8) / 43560);
  const tally = tallyField(doc);
  assert.equal(tally.planted, tally.live + tally.dead + tally.baby + tally.stunted + tally.vacant);
  assert.equal(tally.spots, tally.planted);
  assert.equal(tally.black, 0);
  assert.equal(percentLive(0, 0), null);
  assert.equal(formatPercent(null), "–");
  assert.equal(formatPercent(percentLive(tally.live, tally.planted)), "4.2%");
});

test("black vines are not spots and do not count as acres", () => {
  const doc = grid();
  const before = fieldAcres(doc);
  doc.states[0] = "black";
  doc.states[1] = "live";
  const tally = tallyField(doc);
  assert.equal(tally.black, 1);
  assert.equal(tally.planted, tally.live + tally.vacant);
  assert.equal(tally.spots, tally.planted);
  assert.equal(tally.spots, 1 + tally.vacant);
  assert.ok(Math.abs(fieldAcres(doc) - (before - (6 * 8) / 43560)) < 1e-12);
  doc.acresOverride = 2;
  assert.deepEqual(displayAcres(doc), { acres: 2, override: true });
});

test("edges refuse to cut a planted vine", () => {
  const doc = grid();
  doc.states[0] = "live";
  const refused = proposeEdge(doc, 1, { start: 2 });
  assert.equal(refused.ok, false);
  const ok = proposeEdge(doc, 1, { end: 4 });
  assert.equal(ok.ok, true);
});

test("auto edges hug planted vines and leave empty rows", () => {
  const doc = grid();
  doc.states[1] = "live";
  doc.states[3] = "dead";
  const { edges, changed } = autoEdges(doc);
  assert.deepEqual(changed, [1]);
  assert.equal(edges[0].start, 2);
  assert.equal(edges[0].end, 4);
  assert.equal(edges[1].start, 1);
});

test("expand renumbers from the start and keeps acreage when vines are added outside the posts", () => {
  const doc = grid();
  doc.states[0] = "live";
  const before = fieldAcres(doc);
  const grown = expandField(doc, { top: 0, bottom: 0, start: 0, end: 2 });
  assert.equal(grown.ok, true);
  if (!grown.ok) return;
  assert.equal(grown.doc.vinesPerRow, 8);
  assert.equal(grown.doc.edges[0].end, 6);
  assert.equal(fieldAcres(grown.doc), before);
  const shifted = expandField(doc, { top: 1, bottom: 0, start: 1, end: 0 });
  assert.equal(shifted.ok, true);
  if (!shifted.ok) return;
  assert.equal(shifted.doc.states[(1 * shifted.doc.vinesPerRow) + 1], "live");
});

test("conflict pauses only when another phone changed untouched cells", () => {
  assert.deepEqual(foreignCells(["1:1", "1:2"], new Set(["1:2"])), ["1:1"]);
  assert.equal(
    shouldPause({ cells: ["1:1"], structural: false }, { cells: ["2:2"], structural: false, pending: true }),
    true,
  );
  assert.equal(
    shouldPause({ cells: ["2:2"], structural: false }, { cells: ["2:2"], structural: false, pending: true }),
    false,
  );
  assert.equal(
    shouldPause({ cells: [], structural: true }, { cells: ["2:2"], structural: false, pending: true }),
    true,
  );
  assert.equal(
    shouldPause({ cells: [], structural: false }, { cells: [], structural: false, pending: false }),
    false,
  );
});

test("hours keep decimals through 24", () => {
  assert.equal(parseHours(0.25), 0.25);
  assert.equal(parseHours(2.4), 2.4);
  assert.equal(parseHours(1.1), 1.1);
  assert.equal(parseHours(24), 24);
  assert.equal(parseHours(0), null);
  assert.equal(parseHours(24.25), null);
  assert.equal(nextBackoffMs(0), 2000);
  assert.equal(nextBackoffMs(1), 5000);
  assert.equal(nextBackoffMs(2), 15000);
  assert.equal(nextBackoffMs(3), 60000);
  assert.equal(nextBackoffMs(8), 60000);
});

test("paint applies and a bad edge does not", () => {
  const doc = grid();
  const op: Op = {
    id: "p1",
    fieldId: doc.id,
    type: "paint",
    baseVersion: 0,
    cells: [{ r: 1, v: 1, state: "live", before: "vacant" }],
  };
  const painted = applyOp(doc, op);
  assert.equal(painted.ok, true);
  if (!painted.ok) return;
  assert.equal(painted.doc.states[0], "live");
  const edge: Op = {
    id: "e1",
    fieldId: doc.id,
    type: "edges",
    baseVersion: 0,
    rows: [
      {
        row: 1,
        before: doc.edges[0],
        after: { ...doc.edges[0], start: 3 },
      },
    ],
  };
  assert.equal(applyOp(painted.doc, edge).ok, false);
});

test("csv and json-shaped csv round trip states and posts", () => {
  const doc = makeSample();
  const parsed = fieldFromCsv(fieldToCsv(doc), "imported", "2026-04-01T00:00:00.000Z");
  assert.equal(parsed.ok, true);
  if (!parsed.ok) return;
  assert.equal(parsed.doc.rows, doc.rows);
  assert.equal(parsed.doc.states.join(""), doc.states.join(""));
  assert.equal(parsed.doc.edges[0].start, doc.edges[0].start);
  assert.equal(parsed.doc.edges[0].end, doc.edges[0].end);
  assert.equal(parsed.doc.valves[0].name, "Set 1");
  assert.equal(parsed.doc.elevationFt, 1086);
  assert.equal(parsed.doc.timezone, "America/Phoenix");
  const tally = tallyField(parsed.doc);
  assert.ok(tally.planted > 0);
  assert.equal(formatPercent(percentLive(tally.live, tally.planted)).includes("–"), false);
});

test("small gallon totals keep one decimal and Arizona has no daylight saving", () => {
  assert.equal(formatVolume(0.4, "gal"), "0.4 gal");
  assert.equal(formatVolume(9.2, "gal"), "9.2 gal");
  assert.equal(formatVolume(10, "gal"), "10 gal");
  assert.equal(formatVolume(0, "gal"), "0 gal");
  assert.equal(guessTimezone(33.45, -112.07), "America/Phoenix");
  assert.equal(guessTimezone(36.1, -109.3), "America/Denver");
  const low = climateFromPlace(33.45, 1086);
  assert.equal(low.thresholds.frostWarnF, 34);
  assert.ok(low.winklerContext.includes("Low desert"));
  const high = climateFromPlace(34.8, 5200);
  assert.equal(high.thresholds.frostWarnF, 36);
});

test("hours log keeps crew and names and drops cost", () => {
  const doc = grid();
  const dirty = normalizeDoc({
    ...doc,
    labor: [{ id: "h1", date: "2026-04-02", task: "Suckering", crew: 3, workers: "Ana, Luis", hours: 4, payRate: 18, cost: 72 } as never],
  });
  assert.equal(dirty.labor.length, 1);
  assert.equal("payRate" in dirty.labor[0], false);
  assert.equal("cost" in dirty.labor[0], false);
  const refused = applyOp(doc, {
    id: "bad",
    fieldId: doc.id,
    type: "labor.upsert",
    baseVersion: 0,
    entry: { id: "h2", date: "2026-04-03", task: "Tying", crew: 2, workers: "Ana", hours: 0 },
  });
  assert.equal(refused.ok, false);
  const tenths = applyOp(doc, {
    id: "tenth",
    fieldId: doc.id,
    type: "labor.upsert",
    baseVersion: 0,
    entry: { id: "h3", date: "2026-04-03", task: "Tying", crew: 2, workers: "Ana", hours: 2.4, category: "field" },
  });
  assert.equal(tenths.ok, true);
  if (tenths.ok) assert.equal(tenths.doc.labor.find((entry) => entry.id === "h3")?.hours, 2.4);
  const saved = applyOp(doc, {
    id: "ok",
    fieldId: doc.id,
    type: "labor.upsert",
    baseVersion: 0,
    entry: { id: "h2", date: "2026-04-03", task: "Tying", crew: 2, workers: "Ana", hours: 2, category: "field" },
  });
  assert.equal(saved.ok, true);
  if (!saved.ok) return;
  saved.doc.acresOverride = 2;
  const csv = hoursToCsv(saved.doc);
  assert.equal(csv.includes("cost"), false);
  assert.equal(csv.includes("pay"), false);
  assert.ok(csv.includes("override"));
  assert.ok(csv.includes(",1,"));
  const round = fieldFromCsv(fieldToCsv(saved.doc), "imported", "2026-04-04T00:00:00.000Z");
  assert.equal(round.ok, true);
  if (!round.ok) return;
  assert.equal(round.doc.labor[0]?.task, "Tying");
  assert.equal(round.doc.labor[0]?.workers, "Ana");
});
