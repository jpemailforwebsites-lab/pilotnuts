import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { blankField } from "./doc.ts";
import { applyOp } from "./ops.ts";
import { freshVarietal } from "./season.ts";
import { cellIndex, cellKey, countCells, isFieldSpace, selectionAcres } from "./math.ts";
import { MAP_COLORS, type FieldDoc, type Op } from "./types.ts";

function step(doc: FieldDoc | null, op: Op): FieldDoc {
  const result = applyOp(doc, op);
  if (!result.ok) throw new Error(`${op.type}: ${result.reason}`);
  return result.doc;
}

type Cell = { r: number; v: number; before: string };

function make12x20WithMixed() {
  const seed = blankField({
    id: "qa", name: "QA Otter 1", rows: 12, vinesPerRow: 20, vineFt: 6, rowFt: 10, headlandFt: 12,
    lat: 38.4, lon: -122.82, weatherZip: "95472", now: "2026-11-25T12:00:00.000Z",
  });
  const doc = step(null, { id: "create", fieldId: seed.id, type: "field.create", doc: seed, baseVersion: 0 });
  doc.edges[0] = { ...doc.edges[0]!, start: 1, end: 16, startLocked: false, endLocked: false };
  for (let v = 1; v <= 6; v += 1) doc.states[cellIndex(20, 1, v)] = "live";
  for (let v = 7; v <= 10; v += 1) doc.states[cellIndex(20, 1, v)] = "vacant";
  for (let v = 11; v <= 14; v += 1) doc.states[cellIndex(20, 1, v)] = "black";
  for (let v = 15; v <= 20; v += 1) doc.states[cellIndex(20, 1, v)] = "vacant";
  const counted: Cell[] = [];
  const black: Cell[] = [];
  const pastEdge: Cell[] = [];
  for (let v = 1; v <= 20; v += 1) {
    const cell = { r: 1, v, before: "" };
    if (!isFieldSpace(doc, 1, v) && doc.states[cellIndex(20, 1, v)] === "black") black.push(cell);
    else if (!isFieldSpace(doc, 1, v)) pastEdge.push(cell);
    else counted.push(cell);
  }
  return { doc, counted, black, pastEdge };
}

function idsOf(doc: FieldDoc, kind: "varietal" | "valve", cells: Cell[], id: string): number {
  const list = kind === "varietal" ? doc.varietalIds : doc.valveIds;
  return cells.filter((cell) => list[cellIndex(doc.vinesPerRow, cell.r, cell.v)] === id).length;
}

describe("group area QF-23", () => {
  it("varietal.create writes group id only on counted cells", () => {
    const { doc, counted, black, pastEdge } = make12x20WithMixed();
    const result = applyOp(doc, {
      id: "var", fieldId: doc.id, type: "varietal.create", baseVersion: doc.version,
      varietal: freshVarietal({ id: "cab", name: "QA Varietal 1", color: "#7a1f2b", use: "wine" }),
      cells: [...counted, ...black, ...pastEdge],
    });
    assert.equal(result.ok, true);
    if (!result.ok) return;
    assert.equal(idsOf(result.doc, "varietal", counted, "cab"), counted.length);
    assert.equal(idsOf(result.doc, "varietal", black, "cab"), 0);
    assert.equal(idsOf(result.doc, "varietal", pastEdge, "cab"), 0);
  });

  it("valve.create writes group id only on counted cells", () => {
    const { doc, counted, black, pastEdge } = make12x20WithMixed();
    const result = applyOp(doc, {
      id: "valve", fieldId: doc.id, type: "valve.create", baseVersion: doc.version,
      valve: { id: "v1", name: "QA NC valve", color: MAP_COLORS[0]!, notes: "", deletedAt: null, settings: [{ emitters: 2, gph: 0.5, from: "2020-01-01" }] },
      cells: [...counted, ...black, ...pastEdge],
    });
    assert.equal(result.ok, true);
    if (!result.ok) return;
    assert.equal(idsOf(result.doc, "valve", counted, "v1"), counted.length);
    assert.equal(idsOf(result.doc, "valve", black, "v1"), 0);
    assert.equal(idsOf(result.doc, "valve", pastEdge, "v1"), 0);
  });

  it("assign with group id writes only on counted cells", () => {
    let { doc, counted, black, pastEdge } = make12x20WithMixed();
    doc = step(doc, {
      id: "var", fieldId: doc.id, type: "varietal.create", baseVersion: doc.version,
      varietal: freshVarietal({ id: "cab", name: "QA Varietal 1", color: "#7a1f2b", use: "wine" }),
      cells: [],
    });
    const result = applyOp(doc, {
      id: "assign", fieldId: doc.id, type: "assign", kind: "varietal", targetId: "cab", baseVersion: doc.version,
      cells: [...counted, ...black, ...pastEdge],
    });
    assert.equal(result.ok, true);
    if (!result.ok) return;
    assert.equal(idsOf(result.doc, "varietal", counted, "cab"), counted.length);
    assert.equal(idsOf(result.doc, "varietal", black, "cab"), 0);
    assert.equal(idsOf(result.doc, "varietal", pastEdge, "cab"), 0);
  });

  it("assign with targetId empty still clears a black cell", () => {
    const { doc, black } = make12x20WithMixed();
    const cell = black[0]!;
    const index = cellIndex(doc.vinesPerRow, cell.r, cell.v);
    doc.varietalIds[index] = "cab";
    const result = applyOp(doc, {
      id: "clear", fieldId: doc.id, type: "assign", kind: "varietal", targetId: "", baseVersion: doc.version,
      cells: [{ r: cell.r, v: cell.v, before: "cab" }],
    });
    assert.equal(result.ok, true);
    if (!result.ok) return;
    assert.equal(result.doc.varietalIds[index], "");
  });

  it("all-black selection returns the existing message", () => {
    const { doc, black } = make12x20WithMixed();
    const result = applyOp(doc, {
      id: "bad", fieldId: doc.id, type: "varietal.create", baseVersion: doc.version,
      varietal: freshVarietal({ id: "blk", name: "all black", color: "#7a1f2b", use: "wine" }),
      cells: black,
    });
    assert.equal(result.ok, false);
    if (!result.ok) assert.equal(result.reason, "Select vines before grouping them.");
  });

  it("acre share and vine counts are identical with and without black cells in the box", () => {
    const { doc, counted, black } = make12x20WithMixed();
    const withBlack = applyOp(structuredClone(doc), {
      id: "with", fieldId: doc.id, type: "varietal.create", baseVersion: doc.version,
      varietal: freshVarietal({ id: "cab", name: "with", color: "#7a1f2b", use: "wine" }),
      cells: [...counted, ...black],
    });
    const without = applyOp(structuredClone(doc), {
      id: "without", fieldId: doc.id, type: "varietal.create", baseVersion: doc.version,
      varietal: freshVarietal({ id: "cab", name: "without", color: "#7a1f2b", use: "wine" }),
      cells: counted,
    });
    assert.equal(withBlack.ok, true);
    assert.equal(without.ok, true);
    if (!withBlack.ok || !without.ok) return;
    const keysWith = counted.concat(black).map((cell) => cellKey(cell.r, cell.v));
    const keysOnly = counted.map((cell) => cellKey(cell.r, cell.v));
    const membersWith = withBlack.doc.varietalIds.flatMap((id, index) => id === "cab" ? [index] : []);
    const membersOnly = without.doc.varietalIds.flatMap((id, index) => id === "cab" ? [index] : []);
    assert.deepEqual(membersWith, membersOnly);
    assert.equal(countCells(withBlack.doc, keysWith).spaces, countCells(without.doc, keysOnly).spaces);
    assert.equal(countCells(withBlack.doc, keysWith).vines, countCells(without.doc, keysOnly).vines);
    assert.equal(selectionAcres(withBlack.doc, keysWith), selectionAcres(without.doc, keysOnly));
    assert.equal(countCells(withBlack.doc).spaces, countCells(without.doc).spaces);
    assert.equal(countCells(withBlack.doc).vines, countCells(without.doc).vines);
  });
});
