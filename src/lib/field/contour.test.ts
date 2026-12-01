import assert from "node:assert/strict";
import test from "node:test";
import { assignedCells, cellsFromKeys, insetLoop, traceContours } from "./contour.ts";
import { buildDemoFields } from "./demo.ts";
import { cellKey } from "./math.ts";
import { blankField, fullEdge } from "./doc.ts";

function edgeChanges(cells: { r: number; v: number }[]): number {
  const rows = new Map<number, { lo: number; hi: number }>();
  for (const cell of cells) {
    const span = rows.get(cell.r);
    if (!span) rows.set(cell.r, { lo: cell.v, hi: cell.v });
    else {
      if (cell.v < span.lo) span.lo = cell.v;
      if (cell.v > span.hi) span.hi = cell.v;
    }
  }
  const ordered = [...rows.keys()].sort((a, b) => a - b);
  let changes = 0;
  for (let i = 1; i < ordered.length; i += 1) {
    const prev = rows.get(ordered[i - 1])!;
    const cur = rows.get(ordered[i])!;
    if (ordered[i] !== ordered[i - 1] + 1) continue;
    if (prev.lo !== cur.lo) changes += 1;
    if (prev.hi !== cur.hi) changes += 1;
  }
  return changes;
}

test("a box is a 4-corner rectangle and an L is 6", () => {
  const doc = blankField({ id: "t", name: "T", rows: 8, vinesPerRow: 8, vineFt: 5, rowFt: 6, headlandFt: 0, lat: 0, lon: 0, weatherZip: "", now: "2026-10-03T00:00:00.000Z" });
  doc.edges = Array.from({ length: 8 }, () => fullEdge(8));
  const box: string[] = [];
  for (let r = 2; r <= 5; r += 1) for (let v = 2; v <= 6; v += 1) {
    box.push(cellKey(r, v));
    doc.valveIds[(r - 1) * 8 + (v - 1)] = "box";
    doc.states[(r - 1) * 8 + (v - 1)] = r === 3 && v === 4 ? "vacant" : "live";
  }
  const loops = traceContours(cellsFromKeys(doc, box));
  assert.equal(loops.length, 1);
  assert.equal(loops[0].length, 4);
  const ell: { r: number; v: number }[] = [];
  for (let v = 1; v <= 4; v += 1) ell.push({ r: 1, v });
  for (let r = 2; r <= 3; r += 1) for (let v = 1; v <= 2; v += 1) ell.push({ r, v });
  const ellLoops = traceContours(ell);
  assert.equal(ellLoops.length, 1);
  assert.equal(ellLoops[0].length, 6);
  const inset = insetLoop([{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 6 }, { x: 0, y: 6 }], 2);
  assert.ok(Math.abs(inset[0].x - 2) < 0.01 && Math.abs(inset[0].y - 2) < 0.01);
});

test("Field N valve and varietal bands follow the row edges", () => {
  const doc = buildDemoFields("2026-10-03")[0];
  const report: string[] = [];
  for (const kind of ["valve", "varietal"] as const) {
    const list = kind === "valve" ? doc.valves : doc.varietals;
    for (const item of list) {
      const cells = assignedCells(doc, kind, item.id);
      const loops = traceContours(cells);
      const steps = edgeChanges(cells);
      const counts = loops.map((loop) => loop.length);
      report.push(`${kind} ${item.name}: vertices ${counts.join("+")} (edge steps ${steps})`);
      assert.equal(loops.length, 1, item.name);
      assert.equal(counts[0], 4 + 2 * steps, item.name);
      assert.ok(counts[0] <= steps * 2 + 4, item.name);
      assert.ok(cells.some((cell) => doc.states[(cell.r - 1) * doc.vinesPerRow + (cell.v - 1)] === "vacant"), item.name);
    }
  }
  console.log(report.join("\n"));
});
