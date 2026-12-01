import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { stampPlanted } from "./baby-block.ts";
import { blankField } from "./doc.ts";
import { applyOp, applyPaintNewest, compactPaintOp, expandPaintCells, invertOp, replay } from "./ops.ts";
import type { CellState, FieldDoc, Op } from "./types.ts";
import { capMarkUndo, compactMarkUndo, MARK_UNDO_CELL_CAP, markUndoStates, touchMarkUndo, type MarkUndoSnap } from "../sync/local.ts";

function field(rows: number, vines: number): FieldDoc {
  return blankField({
    id: "r6",
    name: "R6 Test",
    rows,
    vinesPerRow: vines,
    vineFt: 6,
    rowFt: 10,
    headlandFt: 0,
    lat: null,
    lon: null,
    weatherZip: null,
    now: "2026-11-14T12:00:00.000Z",
  });
}

function cellsOf(rows: number, vines: number, state: CellState, plantedOn?: string) {
  const cells = [];
  for (let r = 1; r <= rows; r += 1) {
    for (let v = 1; v <= vines; v += 1) {
      cells.push({
        r,
        v,
        state,
        before: "vacant" as const,
        ...(plantedOn ? { plantedOn } : {}),
      });
    }
  }
  return cells;
}

/** The old per-cell loop. FX-9: like applyOp, it keeps no per-vine who/device. Kept only to prove the linear apply matches it. */
function applyPaintSlow(doc: FieldDoc, op: Extract<Op, { type: "paint" }>): FieldDoc {
  const next = structuredClone(doc);
  delete next.markSavedBy;
  delete next.markDevice;
  for (const cell of op.cells) {
    next.states[(cell.r - 1) * next.vinesPerRow + (cell.v - 1)] = cell.state ?? "vacant";
  }
  const season = typeof op.season === "number" ? op.season : (typeof next.seasonView === "number" ? next.seasonView : null);
  stampPlanted(next, expandPaintCells(op), season);
  return next;
}

function paint(doc: FieldDoc, cellList: Extract<Op, { type: "paint" }>["cells"], extra: Partial<Extract<Op, { type: "paint" }>> = {}): Extract<Op, { type: "paint" }> {
  return {
    id: "p",
    clientId: "p",
    fieldId: doc.id,
    type: "paint",
    baseVersion: doc.version,
    season: 2026,
    savedBy: "Jordin",
    deviceLabel: "Phone",
    cells: cellList,
    ...extra,
  };
}

test("paint apply of 14,400 cells stays under 250ms and matches the old loop", () => {
  const sampleDoc = field(15, 20);
  sampleDoc.markSavedBy = { "2:2": "Sam" };
  sampleDoc.markDevice = { "2:2": "Desk" };
  sampleDoc.states[0] = "live";
  const sample = paint(sampleDoc, cellsOf(15, 20, "dead"));
  sample.cells[0] = { r: 1, v: 1, state: "baby", before: "live", plantedOn: "2026-04-02" };
  const slow = applyPaintSlow(sampleDoc, sample);
  const fast = applyOp(sampleDoc, sample);
  assert.equal(fast.ok, true);
  if (!fast.ok) return;
  const view = (doc: FieldDoc) => ({
    states: doc.states,
    markSavedBy: doc.markSavedBy ?? null,
    markDevice: doc.markDevice ?? null,
    plantedSeason: doc.plantedSeason ?? null,
    plantedDate: doc.plantedDate ?? null,
  });
  assert.deepEqual(view(fast.doc), view(slow));
  assert.equal("markSavedBy" in fast.doc, false);
  assert.equal("markDevice" in fast.doc, false);
  assert.equal(fast.doc.plantedDate?.["0"], "2026-04-02");

  const big = field(120, 120);
  const warm = applyOp(big, paint(big, [{ r: 1, v: 1, state: "dead", before: "vacant" }]));
  assert.equal(warm.ok, true);
  const op = paint(big, cellsOf(120, 120, "dead"));
  const started = performance.now();
  const painted = applyOp(big, op);
  const ms = performance.now() - started;
  assert.equal(painted.ok, true);
  if (!painted.ok) return;
  assert.ok(ms < 250, `paint ${ms.toFixed(1)} ms`);
  assert.equal(painted.doc.states.length, 14400);
  assert.equal(painted.doc.states.every((state) => state === "dead"), true);
  assert.equal("markSavedBy" in painted.doc, false);
  assert.equal("markDevice" in painted.doc, false);
  assert.equal(op.savedBy, "Jordin");
  assert.equal(op.deviceLabel, "Phone");

  const empty = applyOp(big, paint(big, []));
  assert.equal(empty.ok, false);
  if (empty.ok) return;
  assert.equal(empty.reason, "Nothing to paint.");
  const off = paint(big, [{ r: 121, v: 1, state: "dead", before: "vacant" }]);
  const twice = paint(big, [
    { r: 1, v: 1, state: "dead", before: "vacant" },
    { r: 1, v: 1, state: "dead", before: "vacant" },
  ]);
  const bad = paint(big, [{ r: 1, v: 1, state: "nope" as CellState, before: "vacant" }]);
  assert.equal((applyOp(big, off) as { reason?: string }).reason, "A painted vine is off the map.");
  assert.equal((applyOp(big, twice) as { reason?: string }).reason, "The same vine is painted twice.");
  assert.equal((applyOp(big, bad) as { reason?: string }).reason, "Unknown vine state.");
});

test("compact and legacy paints normalize to the same doc", () => {
  const doc = field(4, 5);
  doc.states[0] = "baby";
  doc.plantedSeason = { "0": 2025 };
  doc.plantedDate = { "0": "2025-05-01" };
  const legacy = paint(doc, cellsOf(4, 5, "baby", "2026-03-15"));
  legacy.cells[0] = { r: 1, v: 1, state: "live", before: "baby", keepPlanted: true };
  const kept = compactPaintOp(legacy);
  assert.equal(kept.cells[0]?.keepPlanted, true);
  assert.equal(kept.state, undefined);

  const shared = paint(doc, cellsOf(4, 5, "baby", "2026-03-15"));
  const compact = compactPaintOp(shared);
  assert.equal(compact.state, "baby");
  assert.equal(compact.plantedOn, "2026-03-15");
  assert.equal("state" in compact.cells[0]!, false);
  assert.equal("plantedOn" in compact.cells[0]!, false);
  assert.deepEqual(expandPaintCells(compact), expandPaintCells(shared));
  const fromLegacy = applyOp(doc, shared);
  const fromCompact = applyOp(doc, compact);
  assert.equal(fromLegacy.ok && fromCompact.ok, true);
  if (!fromLegacy.ok || !fromCompact.ok) return;
  assert.deepEqual(fromCompact.doc, fromLegacy.doc);
  assert.equal(fromCompact.doc.plantedDate?.["1"], "2026-03-15");
  assert.equal(compact.cells[0] && "state" in compact.cells[0], false);

  const revs = new Map<string, string>([["1:1", "2026-11-14T18:00:00.000Z"]]);
  const oldNewest = applyPaintNewest(doc, { ...shared, at: "2026-11-14T12:00:00.000Z" }, revs);
  const newNewest = applyPaintNewest(doc, { ...compact, at: "2026-11-14T12:00:00.000Z" }, revs);
  assert.deepEqual(newNewest.skipped, oldNewest.skipped);
  assert.deepEqual(newNewest.doc.states, oldNewest.doc.states);
  assert.equal(newNewest.kept[0]?.state, "baby");
  assert.equal("state" in compact.cells[0]!, false);
  const saved = applyOp(doc, { ...compact, savedBy: "Jordin", cells: newNewest.kept });
  assert.equal(saved.ok, true);
  if (!saved.ok) return;
  assert.equal(saved.doc.states[1], "baby");

  const undone = invertOp(compact);
  const undoneLegacy = invertOp(shared);
  assert.ok(undone && undoneLegacy);
  if (!undone || !undoneLegacy || undone.type !== "paint" || undoneLegacy.type !== "paint") return;
  assert.equal(undone.state, undefined);
  const back = applyOp(fromCompact.doc, undone);
  const backLegacy = applyOp(fromLegacy.doc, undoneLegacy);
  assert.equal(back.ok && backLegacy.ok, true);
  if (!back.ok || !backLegacy.ok) return;
  assert.deepEqual(back.doc.states, backLegacy.doc.states);
  assert.deepEqual(back.doc.plantedDate, backLegacy.doc.plantedDate);

  const mixed = paint(doc, [
    { r: 1, v: 1, state: "dead", before: "live" },
    { r: 1, v: 2, state: "live", before: "dead" },
  ]);
  assert.equal(compactPaintOp(mixed).state, undefined);
  assert.equal(compactPaintOp(mixed).cells[1]?.state, "live");
});

test("one mark action keeps a single undo write and at most 30,000 cells", () => {
  assert.equal(MARK_UNDO_CELL_CAP, 30_000);
  const snap = (id: string, count: number, state?: CellState): MarkUndoSnap => ({
    id,
    fieldId: "r6",
    count,
    ...(state ? { state } : {}),
    cells: state ? [{ r: 1, v: 1, state }] : [],
  });
  assert.deepEqual(capMarkUndo([snap("a", 10_000), snap("b", 10_000), snap("c", 10_000), snap("d", 10_000)]).map((item) => item.id), ["b", "c", "d"]);
  assert.deepEqual(capMarkUndo([snap("old", 20_000), snap("mid", 20_000), snap("new", 5_000)]).map((item) => item.id), ["mid", "new"]);
  assert.deepEqual(capMarkUndo([snap("huge", 40_000)]).map((item) => item.id), ["huge"]);
  assert.deepEqual(capMarkUndo([snap("a", 14_400), snap("b", 14_400), snap("c", 14_400)]).map((item) => item.id), ["b", "c"]);
  const pushed = touchMarkUndo([snap("huge", 40_000)], { push: snap("latest", 1_000, "dead") });
  assert.deepEqual(pushed.map((item) => item.id), ["latest"]);
  const dropped = touchMarkUndo([snap("keep", 10), snap("gone", 10)], { dropId: "gone" });
  assert.deepEqual(dropped.map((item) => item.id), ["keep"]);

  const full: MarkUndoSnap = {
    id: "m",
    fieldId: "r6",
    count: 3,
    cells: [
      { r: 1, v: 1, state: "vacant" },
      { r: 1, v: 2, state: "vacant" },
      { r: 1, v: 3, state: "vacant" },
    ],
  };
  const compact = compactMarkUndo(full);
  assert.equal(compact.state, "vacant");
  assert.equal("state" in compact.cells[0]!, false);
  assert.equal(compact.count, 3);
  assert.deepEqual(markUndoStates(compact), markUndoStates(full));
  const mixed: MarkUndoSnap = {
    id: "mix",
    fieldId: "r6",
    count: 2,
    cells: [
      { r: 1, v: 1, state: "live" },
      { r: 1, v: 2, state: "dead" },
    ],
  };
  assert.equal(compactMarkUndo(mixed).cells[1]?.state, "dead");

  const book = readFileSync(new URL("../../components/field/use-book.ts", import.meta.url), "utf8");
  const app = readFileSync(new URL("../../components/field/field-app.tsx", import.meta.url), "utf8");
  const applyLocal = book.slice(book.indexOf("const applyLocal = useCallback"), book.indexOf("const undo = useCallback"));
  const undoMark = book.slice(book.indexOf("const undoMark = useCallback"), book.indexOf("const signOutAndWipe"));
  const paintKeys = app.slice(app.indexOf("const paintKeys = (keys: string[], state: CellState)"), app.indexOf("const canMark = book.editor"));
  const rejected = app.slice(app.indexOf("const applyRejectedHere"), app.indexOf("const paintKeys = (keys: string[], state: CellState)"));
  assert.equal(book.includes(".slice(-40)"), false);
  assert.equal((applyLocal.match(/publish\(/g) ?? []).length, 1);
  assert.equal((applyLocal.match(/setFields\(/g) ?? []).length, 1);
  assert.equal((applyLocal.match(/setOps\(/g) ?? []).length, 1);
  assert.equal((applyLocal.match(/setActiveId\(/g) ?? []).length, 0);
  assert.equal((applyLocal.match(/setMarkUndo\(/g) ?? []).length, 1);
  assert.equal((applyLocal.match(/setRejected\(/g) ?? []).length, 1);
  assert.equal(applyLocal.includes("compactPaintOp"), true);
  assert.equal(undoMark.includes("publish("), false);
  assert.equal(undoMark.includes("setMarkUndo"), false);
  assert.equal(undoMark.includes("dropId"), true);
  assert.equal(paintKeys.includes("pushMarkUndo"), false);
  assert.equal(paintKeys.includes("repeatMark"), true);
  assert.equal(paintKeys.includes("compactMarkUndo"), true);
  assert.equal(rejected.includes("pushMarkUndo"), false);
  assert.equal(rejected.includes("dismissRejected"), false);
  assert.equal(rejected.includes("dropRejectedId"), true);
  const batch = book.slice(book.indexOf("const batch: Op[] = []"), book.indexOf("const queueTouched"));
  assert.equal(batch.includes("cells + n > 1200"), true);
});

test("replaying a queued 14,400-cell paint stays under 300ms", () => {
  const doc = field(120, 120);
  const op = compactPaintOp(paint(doc, cellsOf(120, 120, "dead")));
  assert.equal(op.state, "dead");
  assert.equal(op.cells.length, 14400);
  const started = performance.now();
  const played = replay(doc, [op]);
  const ms = performance.now() - started;
  assert.equal(played.failed, null);
  assert.ok(ms < 300, `replay ${ms.toFixed(1)} ms`);
  assert.equal(played.doc?.states.every((state) => state === "dead"), true);
  assert.ok(played.doc);
  assert.equal("markSavedBy" in played.doc, false);
  assert.equal("markDevice" in played.doc, false);
  assert.equal("state" in op.cells[0]!, false);
});
