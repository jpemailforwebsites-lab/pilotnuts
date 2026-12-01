import type { CellState, Edge, FieldDoc } from "./types.ts";

export const SQ_FT_PER_ACRE = 43560;

const PLANTED: ReadonlySet<CellState> = new Set(["live", "dead", "baby", "stunted"]);

export function isPlanted(state: CellState): boolean {
  return PLANTED.has(state);
}

export function cellIndex(vinesPerRow: number, row: number, vine: number): number {
  return (row - 1) * vinesPerRow + (vine - 1);
}

export function cellKey(row: number, vine: number): string {
  return `${row}:${vine}`;
}

export function parseCellKey(key: string): { r: number; v: number } | null {
  const [rs, vs] = key.split(":");
  const r = Number(rs);
  const v = Number(vs);
  if (!Number.isInteger(r) || !Number.isInteger(v)) return null;
  return { r, v };
}

export function inField(edge: Edge, vine: number): boolean {
  if (edge.end < edge.start) return false;
  return vine >= edge.start && vine <= edge.end;
}

/** Cells outside the posts. Clamped to 0..vines per row. */
export function omittedInRow(edge: Edge, vinesPerRow: number): number {
  if (vinesPerRow <= 0) return 0;
  if (!(edge.end >= edge.start)) return vinesPerRow;
  const left = edge.start > 1 ? edge.start - 1 : 0;
  const right = edge.end < vinesPerRow ? vinesPerRow - edge.end : 0;
  const raw = left + right;
  if (raw < 0) return 0;
  if (raw > vinesPerRow) return vinesPerRow;
  return raw;
}

export function omittedCells(doc: Pick<FieldDoc, "edges" | "vinesPerRow">): number {
  let n = 0;
  for (const edge of doc.edges) n += omittedInRow(edge, doc.vinesPerRow);
  return n;
}

export type Tally = {
  live: number;
  dead: number;
  baby: number;
  stunted: number;
  vacant: number;
  black: number;
  planted: number;
  spots: number;
  outside: number;
};

export function emptyTally(): Tally {
  return { live: 0, dead: 0, baby: 0, stunted: 0, vacant: 0, black: 0, planted: 0, spots: 0, outside: 0 };
}

/** Live + dead + young + stunted. Empty and black are not vines. */
export function vineCount(tally: Pick<Tally, "live" | "dead" | "baby" | "stunted">): number {
  return tally.live + tally.dead + tally.baby + tally.stunted;
}

/** THE count. vines = live+dead+young+stunted, spaces = vines+empty; both in-field only (inside the row's edges, not black).
 *  outside = grid cells past a row's edges but within the field's widest edges (grid padding past every row is ignored).
 *  pick: cell keys (deduped, off-grid ignored) or a cell-index test; omitted = whole field. */
export type FieldCount = { vines: number; spaces: number; live: number; dead: number; young: number; stunted: number; empty: number; black: number; outside: number };
export function countCells(doc: Pick<FieldDoc, "rows" | "vinesPerRow" | "edges" | "states">, pick?: Iterable<string> | ((index: number) => boolean)): FieldCount {
  const c: FieldCount = { vines: 0, spaces: 0, live: 0, dead: 0, young: 0, stunted: 0, empty: 0, black: 0, outside: 0 };
  let has = (_i: number) => true;
  if (typeof pick === "function") has = pick;
  else if (pick) {
    const set = new Set<number>();
    for (const key of pick) {
      const p = parseCellKey(key);
      if (p && p.r >= 1 && p.r <= doc.rows && p.v >= 1 && p.v <= doc.vinesPerRow) set.add(cellIndex(doc.vinesPerRow, p.r, p.v));
    }
    has = (i) => set.has(i);
  }
  const ok = doc.edges.filter((e) => e && e.end >= e.start);
  const lo = ok.length ? Math.min(...ok.map((e) => e.start)) : 1;
  const hi = ok.length ? Math.max(...ok.map((e) => e.end)) : doc.vinesPerRow;
  for (let r = 1; r <= doc.rows; r += 1) {
    const edge = doc.edges[r - 1];
    for (let v = 1; v <= doc.vinesPerRow; v += 1) {
      const i = cellIndex(doc.vinesPerRow, r, v);
      if (!has(i)) continue;
      if (!edge || !inField(edge, v)) {
        if (v >= lo && v <= hi) c.outside += 1;
        continue;
      }
      const s = doc.states[i] ?? "vacant";
      if (s === "live") c.live += 1;
      else if (s === "dead") c.dead += 1;
      else if (s === "baby") c.young += 1;
      else if (s === "stunted") c.stunted += 1;
      else if (s === "black") c.black += 1;
      else c.empty += 1;
    }
  }
  c.vines = c.live + c.dead + c.young + c.stunted;
  c.spaces = c.vines + c.empty;
  return c;
}
/** One in-field rule: inside the row's edges and not black (live, dead, young or empty). countCells, flow and chips use it. */
export function isFieldSpace(doc: Pick<FieldDoc, "vinesPerRow" | "edges" | "states">, r: number, v: number): boolean {
  const edge = doc.edges[r - 1];
  return !!edge && inField(edge, v) && (doc.states[cellIndex(doc.vinesPerRow, r, v)] ?? "vacant") !== "black";
}
/** "62.0" style share; "0.0" when the base is 0. Live/Dead/Young use vines, Empty uses spaces. */
export function percentOf(n: number, base: number): string {
  return base > 0 ? formatFixed((n / base) * 100, 1) : "0.0";
}

/** Largest-remainder status shares out of Spaces (integer tenths). Base must equal countCells(...).spaces. */
export function statusShares(c: { live: number; stunted: number; dead: number; young: number; empty: number }) {
  const live = c.live | 0;
  const stunted = c.stunted | 0;
  const dead = c.dead | 0;
  const young = c.young | 0;
  const empty = c.empty | 0;
  const spaces = live + stunted + dead + young + empty;
  if (spaces === 0) {
    const zero = { tenths: 0, text: "0.0" };
    return {
      live: zero, stunted: zero, dead: zero, young: zero, empty: zero,
      planted: { tenths: 0, text: "0.0" },
      spaces: 0,
    };
  }
  const counts = [live, stunted, dead, young, empty];
  const raw = counts.map((n) => (n * 1000) / spaces);
  const floors = raw.map(Math.floor);
  let leftover = 1000 - floors.reduce((a, b) => a + b, 0);
  const order = counts
    .map((count, i) => ({ i, frac: raw[i]! - floors[i]!, count }))
    .sort((a, b) => b.frac - a.frac || b.count - a.count || a.i - b.i);
  const tenths = [...floors];
  for (let k = 0; k < leftover; k++) tenths[order[k]!.i]! += 1;
  const toText = (t: number) => (t / 10).toFixed(1);
  const rows = {
    live: { tenths: tenths[0]!, text: toText(tenths[0]!) },
    stunted: { tenths: tenths[1]!, text: toText(tenths[1]!) },
    dead: { tenths: tenths[2]!, text: toText(tenths[2]!) },
    young: { tenths: tenths[3]!, text: toText(tenths[3]!) },
    empty: { tenths: tenths[4]!, text: toText(tenths[4]!) },
  };
  const plantedTenths = tenths[0]! + tenths[1]! + tenths[3]!;
  return { ...rows, planted: { tenths: plantedTenths, text: toText(plantedTenths) }, spaces };
}
const toTally = (c: FieldCount): Tally => ({
  live: c.live, dead: c.dead, baby: c.young, stunted: c.stunted, vacant: c.empty, black: c.black, planted: c.spaces, spots: c.spaces, outside: c.outside,
});
export function tallyField(doc: FieldDoc): Tally {
  return toTally(countCells(doc));
}
export function tallyKeys(doc: FieldDoc, keys: Iterable<string>): Tally {
  return toTally(countCells(doc, keys));
}
/** total = distinct selected keys (the Mark button count, unchanged). */
export function selectionCensus(doc: FieldDoc, keys: Iterable<string>): Tally & { notCounted: number; total: number } {
  const list = new Set([...keys].filter((k) => parseCellKey(k)));
  const t = tallyKeys(doc, list);
  return { ...t, notCounted: list.size - t.planted, total: list.size };
}

export function cellAcres(vineFt: number, rowFt: number): number {
  return (vineFt * rowFt) / SQ_FT_PER_ACRE;
}

/** In-field spots only. Black cells and cells outside the posts do not count. Not rounded. */
export function fieldAcres(
  doc: Pick<FieldDoc, "rows" | "vinesPerRow" | "vineFt" | "rowFt" | "edges" | "states">,
): number {
  let spots = 0;
  for (let r = 1; r <= doc.rows; r += 1) {
    const edge = doc.edges[r - 1];
    for (let v = 1; v <= doc.vinesPerRow; v += 1) {
      if (!edge || !inField(edge, v)) continue;
      const state = doc.states[cellIndex(doc.vinesPerRow, r, v)] ?? "vacant";
      if (state !== "black") spots += 1;
    }
  }
  return spots * cellAcres(doc.vineFt, doc.rowFt);
}

/** Override if one is typed. Otherwise the field grid plus the headland lane, labeled est. elsewhere. */
export function displayAcres(doc: FieldDoc): { acres: number; override: boolean } {
  if (doc.acresOverride != null && Number.isFinite(doc.acresOverride)) {
    return { acres: doc.acresOverride, override: true };
  }
  return { acres: fieldAcres(doc) + laneBandAcres(doc), override: false };
}

export function headlandAcres(
  doc: Pick<FieldDoc, "rows" | "vinesPerRow" | "vineFt" | "rowFt" | "headlandFt">,
): number {
  const h = doc.headlandFt;
  return ((doc.rows * doc.rowFt + 2 * h) * (doc.vinesPerRow * doc.vineFt + 2 * h)) / SQ_FT_PER_ACRE;
}

/** Perimeter lane only: the headland rectangle minus the bare grid (rows × row spacing by vines × vine spacing). */
export function laneBandAcres(
  doc: Pick<FieldDoc, "rows" | "vinesPerRow" | "vineFt" | "rowFt" | "headlandFt">,
): number {
  const bare = (doc.rows * doc.rowFt * doc.vinesPerRow * doc.vineFt) / SQ_FT_PER_ACRE;
  return Math.max(0, headlandAcres(doc) - bare);
}
/** Area of live, dead, young, and stunted vines. Empty spots stay out of this acreage. */
export function plantedAcres(doc: FieldDoc): number {
  const tally = tallyField(doc);
  return vineCount(tally) * cellAcres(doc.vineFt, doc.rowFt);
}

/**
 * Acres Plan, Apply, and every other place use. One value everywhere:
 * the estimate (field grid plus the perimeter tractor lane) by default,
 * or the typed acreage when "Enter my own acreage" is checked.
 * Labeled est. elsewhere when not overridden.
 */
export function planAcres(doc: FieldDoc): number {
  return displayAcres(doc).acres;
}

/** Null when planted is 0 — display a dash, do not divide. */
export function percentLive(live: number, planted: number): number | null {
  if (planted === 0) return null;
  return live / planted;
}

export function selectionAcres(doc: FieldDoc, keys: Iterable<string>): number {
  let inside = 0;
  for (const key of keys) {
    const cell = parseCellKey(key);
    if (!cell) continue;
    if (cell.r < 1 || cell.r > doc.rows || cell.v < 1 || cell.v > doc.vinesPerRow) continue;
    const edge = doc.edges[cell.r - 1];
    if (!edge || !inField(edge, cell.v)) continue;
    const state = doc.states[cellIndex(doc.vinesPerRow, cell.r, cell.v)] ?? "vacant";
    if (state === "black") continue;
    inside += 1;
  }
  return inside * cellAcres(doc.vineFt, doc.rowFt);
}

/** Display only. Full precision stays on the number you pass in. */
export function formatFixed(n: number, decimals: number): string {
  if (!Number.isFinite(n)) return "–";
  const factor = 10 ** decimals;
  const rounded = Math.round((n + Number.EPSILON) * factor) / factor;
  return rounded.toFixed(decimals);
}

export function formatPercent(ratio: number | null): string {
  if (ratio == null) return "–";
  return `${formatFixed(ratio * 100, 1)}%`;
}

export function keysInRect(r0: number, r1: number, v0: number, v1: number): string[] {
  const rowA = Math.min(r0, r1);
  const rowB = Math.max(r0, r1);
  const vineA = Math.min(v0, v1);
  const vineB = Math.max(v0, v1);
  const keys: string[] = [];
  for (let r = rowA; r <= rowB; r += 1) {
    for (let v = vineA; v <= vineB; v += 1) keys.push(cellKey(r, v));
  }
  return keys;
}

export function boundingRect(keys: Iterable<string>): { r0: number; r1: number; v0: number; v1: number } | null {
  let r0 = Infinity;
  let r1 = -Infinity;
  let v0 = Infinity;
  let v1 = -Infinity;
  let n = 0;
  for (const key of keys) {
    const cell = parseCellKey(key);
    if (!cell) continue;
    n += 1;
    if (cell.r < r0) r0 = cell.r;
    if (cell.r > r1) r1 = cell.r;
    if (cell.v < v0) v0 = cell.v;
    if (cell.v > v1) v1 = cell.v;
  }
  if (n === 0) return null;
  return { r0, r1, v0, v1 };
}

/** True when the keys are exactly one filled rectangle. */
export function isRectSelection(keys: Iterable<string>): boolean {
  const list = Array.isArray(keys) ? keys : [...keys];
  const box = boundingRect(list);
  if (!box) return false;
  const cols = box.v1 - box.v0 + 1;
  const rows = box.r1 - box.r0 + 1;
  const area = rows * cols;
  if (list.length !== area || area <= 0) return false;
  const seen = new Uint8Array(area);
  for (let n = 0; n < list.length; n += 1) {
    const cell = parseCellKey(list[n] ?? "");
    if (!cell) return false;
    const i = (cell.r - box.r0) * cols + (cell.v - box.v0);
    if (i < 0 || i >= area || seen[i]) return false;
    seen[i] = 1;
  }
  return true;
}

/** Preview acres for a new field. Grid area plus the perimeter tractor lane. */
export function fieldAcresPreview(
  rows: number,
  vinesPerRow: number,
  rowSpacingFt: number,
  vineSpacingFt: number,
  headlandFt: number,
): number {
  const grid = (rows * rowSpacingFt * vinesPerRow * vineSpacingFt) / SQ_FT_PER_ACRE;
  return grid + laneBandAcres({ rows, vinesPerRow, vineFt: vineSpacingFt, rowFt: rowSpacingFt, headlandFt });
}
