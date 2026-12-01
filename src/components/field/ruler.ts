import { cellKey, parseCellKey } from "@/lib/field/math";
import { rowSpan } from "@/lib/field/posts";
import type { FieldDoc } from "@/lib/field/types";

export type RulerAxis = "row" | "vine";
export type RulerRun = { r: number; v0: number; v1: number };
export type RulerRange = { a: number; b: number };
export type RulerPicks = { rows: Set<number>; vines: Set<number> };
export type RulerModel = {
  litRows: number[];
  litVines: number[];
  litRowSet: Set<number>;
  litVineSet: Set<number>;
  runs: RulerRun[];
  rowRanges: RulerRange[];
  vineRanges: RulerRange[];
  rulerOwned: boolean;
};

const STEPS = [1, 5, 10, 20, 50];

export function rulerStep(size: number): number {
  for (const step of STEPS) if (step * size >= 22) return step;
  return 50;
}

export function keysOn(doc: FieldDoc, axis: RulerAxis, n: number): string[] {
  const keys: string[] = [];
  if (axis === "row") {
    if (n < 1 || n > doc.rows) return keys;
    const span = rowSpan(doc.edges[n - 1], doc.vinesPerRow);
    if (!span) return keys;
    for (let v = span.start; v <= span.end; v += 1) keys.push(cellKey(n, v));
    return keys;
  }
  if (n < 1 || n > doc.vinesPerRow) return keys;
  for (let r = 1; r <= doc.rows; r += 1) {
    const span = rowSpan(doc.edges[r - 1], doc.vinesPerRow);
    if (!span || n < span.start || n > span.end) continue;
    keys.push(cellKey(r, n));
  }
  return keys;
}

export function applyRulerPick(
  doc: FieldDoc,
  baseKeys: readonly string[],
  picks: RulerPicks,
  axis: RulerAxis,
  a: number,
  b: number,
  add: boolean,
): { keys: string[]; picks: RulerPicks } {
  const lo = Math.min(a, b);
  const hi = Math.max(a, b);
  const nextRows = new Set(picks.rows);
  const nextVines = new Set(picks.vines);
  const bucket = axis === "row" ? nextRows : nextVines;
  const set = new Set(baseKeys);
  if (add) {
    for (let n = lo; n <= hi; n += 1) {
      bucket.add(n);
      for (const key of keysOn(doc, axis, n)) set.add(key);
    }
  } else {
    for (let n = lo; n <= hi; n += 1) {
      bucket.delete(n);
      for (const key of keysOn(doc, axis, n)) set.delete(key);
    }
    for (const r of nextRows) for (const key of keysOn(doc, "row", r)) set.add(key);
    for (const v of nextVines) for (const key of keysOn(doc, "vine", v)) set.add(key);
  }
  return { keys: [...set], picks: { rows: nextRows, vines: nextVines } };
}

export function pruneRulerPicks(doc: FieldDoc, picks: RulerPicks, keys: readonly string[]): RulerPicks {
  if (keys.length === 0) return { rows: new Set(), vines: new Set() };
  const set = new Set(keys);
  const full = (axis: RulerAxis, n: number) => {
    const line = keysOn(doc, axis, n);
    return line.length > 0 && line.every((key) => set.has(key));
  };
  const rows = new Set<number>();
  const vines = new Set<number>();
  for (const r of picks.rows) if (full("row", r)) rows.add(r);
  for (const v of picks.vines) if (full("vine", v)) vines.add(v);
  return { rows, vines };
}

function rangesOf(nums: number[]): RulerRange[] {
  if (nums.length === 0) return [];
  const sorted = [...nums].sort((a, b) => a - b);
  const out: RulerRange[] = [];
  let a = sorted[0];
  let prev = sorted[0];
  for (let i = 1; i <= sorted.length; i += 1) {
    const n = sorted[i];
    if (n === prev + 1) {
      prev = n;
      continue;
    }
    out.push({ a, b: prev });
    a = prev = n;
  }
  return out;
}

function runsOf(doc: FieldDoc, keys: readonly string[]): RulerRun[] {
  const by = new Map<number, number[]>();
  for (const key of keys) {
    const cell = parseCellKey(key);
    if (!cell || cell.r < 1 || cell.r > doc.rows || cell.v < 1 || cell.v > doc.vinesPerRow) continue;
    const span = rowSpan(doc.edges[cell.r - 1], doc.vinesPerRow);
    if (!span || cell.v < span.start || cell.v > span.end) continue;
    const list = by.get(cell.r) ?? [];
    list.push(cell.v);
    by.set(cell.r, list);
  }
  const runs: RulerRun[] = [];
  for (const [r, vines] of by) {
    vines.sort((a, b) => a - b);
    let v0 = vines[0];
    let prev = vines[0];
    for (let i = 1; i <= vines.length; i += 1) {
      const v = vines[i];
      if (v === prev + 1) {
        prev = v;
        continue;
      }
      runs.push({ r, v0, v1: prev });
      v0 = prev = v;
    }
  }
  return runs;
}

export function buildRuler(doc: FieldDoc, keys: readonly string[]): RulerModel {
  if (keys.length === 0) {
    return {
      litRows: [],
      litVines: [],
      litRowSet: new Set(),
      litVineSet: new Set(),
      runs: [],
      rowRanges: [],
      vineRanges: [],
      rulerOwned: false,
    };
  }
  const set = new Set(keys);
  const litRows: number[] = [];
  const litVines: number[] = [];
  for (let r = 1; r <= doc.rows; r += 1) {
    const span = rowSpan(doc.edges[r - 1], doc.vinesPerRow);
    if (!span) continue;
    let all = true;
    for (let v = span.start; v <= span.end; v += 1) {
      if (!set.has(cellKey(r, v))) {
        all = false;
        break;
      }
    }
    if (all) litRows.push(r);
  }
  for (let v = 1; v <= doc.vinesPerRow; v += 1) {
    let any = false;
    let all = true;
    for (let r = 1; r <= doc.rows; r += 1) {
      const span = rowSpan(doc.edges[r - 1], doc.vinesPerRow);
      if (!span || v < span.start || v > span.end) continue;
      any = true;
      if (!set.has(cellKey(r, v))) {
        all = false;
        break;
      }
    }
    if (any && all) litVines.push(v);
  }
  const union = new Set<string>();
  for (const r of litRows) for (const key of keysOn(doc, "row", r)) union.add(key);
  for (const v of litVines) for (const key of keysOn(doc, "vine", v)) union.add(key);
  let exact = keys.length > 0 && union.size === set.size;
  if (exact) for (const key of union) if (!set.has(key)) { exact = false; break; }
  return {
    litRows,
    litVines,
    litRowSet: new Set(litRows),
    litVineSet: new Set(litVines),
    runs: runsOf(doc, keys),
    rowRanges: rangesOf(litRows),
    vineRanges: rangesOf(litVines),
    rulerOwned: exact,
  };
}
