import { cellIndex, inField, parseCellKey } from "./math.ts";
import type { FieldDoc } from "./types.ts";

export type WalkDir = 1 | -1;
export type WalkCell = { r: number; v: number };
export type WalkMove = { r: number; v: number; dir: WalkDir };

/** In-field (inside the row's Edge posts; grid edge if no post set) and not black. */
export function isWalkable(doc: FieldDoc, r: number, v: number): boolean {
  if (r < 1 || r > doc.rows || v < 1 || v > doc.vinesPerRow) return false;
  const edge = doc.edges[r - 1];
  if (edge && !inField(edge, v)) return false;
  return (doc.states[cellIndex(doc.vinesPerRow, r, v)] ?? "vacant") !== "black";
}

/** Walkable vines on a row, ascending. No box: the whole row between its posts. A box: only box vines. */
export function vinesOnWalkRow(doc: FieldDoc, box: readonly string[] | null, row: number): number[] {
  const vines: number[] = [];
  if (!box) {
    for (let v = 1; v <= doc.vinesPerRow; v += 1) if (isWalkable(doc, row, v)) vines.push(v);
    return vines;
  }
  for (const key of box) {
    const cell = parseCellKey(key);
    if (cell && cell.r === row && isWalkable(doc, row, cell.v) && !vines.includes(cell.v)) vines.push(cell.v);
  }
  vines.sort((a, b) => a - b);
  return vines;
}

export function nextWalkRow(doc: FieldDoc, box: readonly string[] | null, fromRow: number): number | null {
  if (!box) return fromRow < doc.rows ? fromRow + 1 : null;
  let best: number | null = null;
  for (const key of box) {
    const cell = parseCellKey(key);
    if (!cell || cell.r <= fromRow) continue;
    if (best == null || cell.r < best) best = cell.r;
  }
  return best;
}

export function prevWalkRow(doc: FieldDoc, box: readonly string[] | null, fromRow: number): number | null {
  if (!box) return fromRow > 1 ? fromRow - 1 : null;
  let best: number | null = null;
  for (const key of box) {
    const cell = parseCellKey(key);
    if (!cell || cell.r >= fromRow) continue;
    if (best == null || cell.r > best) best = cell.r;
  }
  return best;
}

/** First vine on this row when traveling `dir` (start post if walking right, end post if walking left). */
export function entryVine(vines: readonly number[], dir: WalkDir): number {
  return dir > 0 ? vines[0] : vines[vines.length - 1];
}

export function adjacentVine(vines: readonly number[], vine: number, dir: WalkDir): number | null {
  if (dir > 0) {
    for (const next of vines) if (next > vine) return next;
    return null;
  }
  for (let i = vines.length - 1; i >= 0; i -= 1) if (vines[i] < vine) return vines[i];
  return null;
}

function rowAfter(doc: FieldDoc, box: readonly string[] | null, from: number): { row: number; vines: number[] } | null {
  let row = nextWalkRow(doc, box, from);
  while (row != null) {
    const vines = vinesOnWalkRow(doc, box, row);
    if (vines.length > 0) return { row, vines };
    row = nextWalkRow(doc, box, row);
  }
  return null;
}

function rowBefore(doc: FieldDoc, box: readonly string[] | null, from: number): { row: number; vines: number[] } | null {
  let row = prevWalkRow(doc, box, from);
  while (row != null) {
    const vines = vinesOnWalkRow(doc, box, row);
    if (vines.length > 0) return { row, vines };
    row = prevWalkRow(doc, box, row);
  }
  return null;
}

/**
 * THE single advance rule for Walk and Flag walk. Next walkable vine along the row; at the post
 * (last walkable vine in `dir`) drop to the next row that has walkable vines.
 * Snake: reverse direction and enter at the same side (end post -> walk left, start post -> walk right).
 * Step (snake off): keep direction and enter at the starting side. Null = walk finished.
 */
export function nextWalkCell(
  doc: FieldDoc,
  cur: WalkCell,
  dir: WalkDir,
  snake: boolean,
  box: readonly string[] | null = null,
): WalkMove | null {
  const along = adjacentVine(vinesOnWalkRow(doc, box, cur.r), cur.v, dir);
  if (along != null) return { r: cur.r, v: along, dir };
  const next = rowAfter(doc, box, cur.r);
  if (!next) return null;
  const nd: WalkDir = snake ? (dir > 0 ? -1 : 1) : dir;
  return { r: next.row, v: entryVine(next.vines, nd), dir: nd };
}

/** Exact inverse of nextWalkCell (Previous button). */
export function prevWalkCell(
  doc: FieldDoc,
  cur: WalkCell,
  dir: WalkDir,
  snake: boolean,
  box: readonly string[] | null = null,
): WalkMove | null {
  const back = adjacentVine(vinesOnWalkRow(doc, box, cur.r), cur.v, dir > 0 ? -1 : 1);
  if (back != null) return { r: cur.r, v: back, dir };
  const prev = rowBefore(doc, box, cur.r);
  if (!prev) return null;
  if (snake) return { r: prev.row, v: entryVine(prev.vines, dir), dir: dir > 0 ? -1 : 1 };
  return { r: prev.row, v: entryVine(prev.vines, dir > 0 ? -1 : 1), dir };
}

/** First walkable vine of the walk: top row of the box (or row 1), on the side `dir` walks away from. */
export function firstWalkCell(doc: FieldDoc, box: readonly string[] | null, dir: WalkDir): WalkCell | null {
  let row: number | null = 1;
  if (box) {
    let top = Infinity;
    for (const key of box) {
      const cell = parseCellKey(key);
      if (cell && cell.r < top) top = cell.r;
    }
    if (!Number.isFinite(top)) return null;
    row = top;
  }
  while (row != null) {
    const vines = vinesOnWalkRow(doc, box, row);
    if (vines.length > 0) return { r: row, v: entryVine(vines, dir) };
    row = nextWalkRow(doc, box, row);
  }
  return null;
}

/** Kept for existing callers. */
export function walkStart(doc: FieldDoc, keys: readonly string[], dir: WalkDir): WalkCell | null {
  return firstWalkCell(doc, keys, dir);
}

/** Map arrow (map-canvas.tsx). Same rule as nextWalkCell. `atRowEnd` now means the walk is finished. */
export function nextWalkTarget(
  doc: FieldDoc,
  box: readonly string[] | null,
  cell: WalkCell,
  dir: WalkDir,
  snake: boolean,
  atRowEnd: boolean,
): { cell: WalkCell; curved: boolean } | null {
  if (atRowEnd) return null;
  const next = nextWalkCell(doc, cell, dir, snake, box);
  if (!next) return null;
  return { cell: { r: next.r, v: next.v }, curved: next.r !== cell.r };
}
