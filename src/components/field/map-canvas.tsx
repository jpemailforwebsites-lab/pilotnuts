import { useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, type Ref } from "react";
import { activeValves, activeVarietals, proposeEdge } from "@/lib/field/doc";
import { assignedCells, insetLoop, traceContours, type Pt } from "@/lib/field/contour";
import { cellIndex, cellKey, inField, isRectSelection, boundingRect, keysInRect, parseCellKey } from "@/lib/field/math";
import type { Edge, FieldDoc } from "@/lib/field/types";
import { nextWalkTarget } from "@/lib/field/walk";
import { openIssueKeys } from "@/lib/field/vine-tray";
import { POST_MIN_ZOOM, postHint, postSettings, rowPosts, rowSpan } from "@/lib/field/posts";
import { applyRulerPick, buildRuler, pruneRulerPicks, rulerStep, type RulerAxis, type RulerModel, type RulerPicks, type RulerRun } from "./ruler";
import { MAP_BASE as BASE, MAP_MAX_SCALE, MAP_MIN_SCALE, firstFitKey, fitScale, gridOrigin, lockedFitSize, minMapScale, planVinePaint, reportedZoom, shouldAutoFit, shouldFirstFit, type FirstFitKey } from "@/lib/field/map-view";
import { vinePaint, VINE_FILL as VINE } from "@/lib/field/vine-color";
import { applyBoxGesture } from "@/lib/field/box-gesture";
const BG = "#0B100C";
const GOLD = "#E0B84C";

/** Small gold flag on the upper part of a vine. It does not replace the status color or the selection ring. */
function paintFlagGlyph(ctx: CanvasRenderingContext2D, x: number, y: number, radius: number) {
  const h = Math.max(7, Math.min(12, radius * 1.15));
  const poleX = x;
  const bottom = y - radius * 0.2;
  const top = bottom - h;
  ctx.save();
  ctx.strokeStyle = GOLD;
  ctx.fillStyle = GOLD;
  ctx.lineWidth = Math.max(1.15, radius * 0.14);
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(poleX, top);
  ctx.lineTo(poleX, bottom);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(poleX, top);
  ctx.lineTo(poleX + h * 0.72, top + h * 0.28);
  ctx.lineTo(poleX, top + h * 0.52);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}
const POST = "#8B5A2B";
const POST_CAP = "#A97142";

/** qa-F: OS reduced-motion setting, read live so a change applies on the next drag. */
const reduceMotion = () =>
  typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;
const PALETTE = ["#3BB2CD", "#DD59CE", "#E0B84C", "#9A7BE0", "#E0873A", "#5AA2F0", "#A5D05A", "#F07A7A"];
function clampScale(scale: number, fit = MAP_MIN_SCALE): number {
  const floor = minMapScale(fit);
  return Math.max(floor, Math.min(MAP_MAX_SCALE, scale));
}


export type MapTool = "vine" | "box" | "mark" | "walk" | "edges" | "group" | "view" | "count";

type View = { scale: number; x: number; y: number };
type Cell = { r: number; v: number };

/** qa-E: a saved pan/zoom. moved = the user had panned/zoomed (a resize keeps it instead of re-fitting). */
export type MapView = { scale: number; x: number; y: number; moved: boolean };

export type MapCanvasHandle = {
  fit: () => void;
  /** qa-E: current pan/zoom (null before the map has a size). */
  view: () => MapView | null;
  /** qa-E: put a view() back; null = Fit. */
  restore: (saved: MapView | null) => void;
  zoom: (factor: number, px?: number, py?: number) => void;
  /** Pan only when the vine is outside the padded view. */
  reveal: (cell: Cell, pad?: number) => void;
  /** Center a vine and zoom so about `across` vines and `down` rows are in view. */
  frame: (cell: Cell, across: number, down: number) => void;
  /** Cell or box drawn on the map right now. Empty when the focus is hidden. */
  visibleClearKeys: () => string[];
};

type BoxGesture = "pan" | "draw" | "cut" | "add" | "scatter";

function easeOut(t: number): number {
  const u = Math.max(0, Math.min(1, t));
  return 1 - Math.pow(1 - u, 3);
}

function fadeAlpha(f: { a0: number; a1: number; t0: number; ms: number }, now: number): number {
  if (f.ms <= 0) return f.a1;
  return f.a0 + (f.a1 - f.a0) * easeOut((now - f.t0) / f.ms);
}

function rulerAlpha(f: { a0: number; a1: number; t0: number; ms: number; delay: number }, now: number): number {
  const t = now - f.t0 - f.delay;
  if (t <= 0) return f.a0;
  if (f.ms <= 0) return f.a1;
  return f.a0 + (f.a1 - f.a0) * easeOut(t / f.ms);
}

function rulerBusy(
  fade: { a0: number; a1: number; t0: number; ms: number; delay: number },
  rows: Map<number, { a0: number; a1: number; t0: number; ms: number }>,
  now: number,
): boolean {
  if (now < fade.t0 + fade.delay + fade.ms && Math.abs(fade.a1 - rulerAlpha(fade, now)) > 0.02) return true;
  for (const row of rows.values()) if (now < row.t0 + row.ms && Math.abs(row.a1 - fadeAlpha(row, now)) > 0.02) return true;
  return false;
}

function yHit(view: View, size: number, field: FieldDoc, x: number, y: number): boolean {
  if (y < view.y || y > view.y + field.rows * size) return false;
  return x >= view.x && x <= view.x + field.vinesPerRow * size;
}

function paintRuler(ctx: CanvasRenderingContext2D, opts: {
  view: View; size: number; width: number; height: number; dockPad: number; field: FieldDoc; model: RulerModel;
  alpha: number; ticksAll: boolean; hot: { axis: RulerAxis; n: number } | null;
}) {
  const { view, size, width, height, dockPad, field, model, alpha, ticksAll, hot } = opts;
  const step = rulerStep(size);
  const bottom = height - Math.max(72, dockPad);
  const fontPx = size >= 24 ? 14 : 12;
  const label = (n: number) => n === 1 || n % step === 0;
  const rowPillAt = new Set<number>();
  const vinePillAt = new Set<number>();
  for (const range of model.rowRanges) {
    const yA = view.y + (range.a - 0.5) * size;
    const yB = view.y + (range.b - 0.5) * size;
    if (range.a !== range.b && Math.abs(yB - yA) < 17) {
      const keep = hot?.axis === "row" && hot.n === range.a ? range.a : range.b;
      rowPillAt.add(keep);
    } else {
      rowPillAt.add(range.a);
      if (range.a !== range.b) rowPillAt.add(range.b);
    }
  }
  for (const range of model.vineRanges) {
    const xA = view.x + (range.a - 0.5) * size;
    const xB = view.x + (range.b - 0.5) * size;
    if (range.a !== range.b && Math.abs(xB - xA) < 17) {
      const keep = hot?.axis === "vine" && hot.n === range.a ? range.a : range.b;
      vinePillAt.add(keep);
    } else {
      vinePillAt.add(range.a);
      if (range.a !== range.b) vinePillAt.add(range.b);
    }
  }
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  ctx.font = `600 ${fontPx}px Outfit, sans-serif`;
  ctx.textBaseline = "middle";
  const tick = (x0: number, y0: number, x1: number, y1: number) => {
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.lineWidth = 3;
    ctx.strokeStyle = "rgba(6,9,7,0.9)";
    ctx.stroke();
    ctx.lineWidth = 1;
    ctx.strokeStyle = "#F2EFE6";
    ctx.stroke();
  };
  const text = (value: string, x: number, y: number) => {
    ctx.lineWidth = 3;
    ctx.strokeStyle = "rgba(6,9,7,0.9)";
    ctx.strokeText(value, x, y);
    ctx.fillStyle = "#F2EFE6";
    ctx.fillText(value, x, y);
  };
  ctx.textAlign = "right";
  const rowFrom = Math.max(1, Math.floor((52 - view.y) / size + 0.5));
  const rowTo = Math.min(field.rows, Math.ceil((bottom - view.y) / size + 0.5));
  for (let r = rowFrom; r <= rowTo; r += 1) {
    const y = view.y + (r - 0.5) * size;
    if (y < 52 || y > bottom) continue;
    const numbered = label(r);
    if (ticksAll || numbered) tick(27, y, 31, y);
    if (numbered && !rowPillAt.has(r) && !yHit(view, size, field, 24, y)) text(String(r), 16, y);
  }
  ctx.textAlign = "center";
  const vineFrom = Math.max(1, Math.floor((8 - view.x) / size + 0.5));
  const vineTo = Math.min(field.vinesPerRow, Math.ceil((width - 8 - view.x) / size + 0.5));
  for (let v = vineFrom; v <= vineTo; v += 1) {
    const x = view.x + (v - 0.5) * size;
    if (x < 8 || x > width - 8) continue;
    const numbered = label(v);
    const onGrid = yHit(view, size, field, x, 70);
    if (numbered && !onGrid) {
      if (!vinePillAt.has(v)) text(String(v), x, 70);
      tick(x, 78, x, 82);
    }
  }
  const pill = (x: number, y: number, value: string, solid: boolean) => {
    ctx.font = "600 12px Outfit, sans-serif";
    const w = Math.ceil(ctx.measureText(value).width) + 10;
    ctx.beginPath();
    ctx.roundRect(x - w / 2, y - 9, w, 18, 9);
    ctx.fillStyle = solid ? "#E0B84C" : "rgba(16,23,16,0.55)";
    ctx.fill();
    ctx.lineWidth = 1;
    ctx.strokeStyle = "rgba(224,184,76,0.85)";
    ctx.stroke();
    ctx.fillStyle = solid ? "#0B100C" : "#E0B84C";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(value, x, y);
  };
  ctx.globalAlpha = 1;
  for (const range of model.rowRanges) {
    const y0 = view.y + (range.a - 1) * size;
    const y1 = view.y + range.b * size;
    ctx.beginPath();
    ctx.moveTo(1, y0);
    ctx.lineTo(1, y1);
    ctx.lineWidth = 2.5;
    ctx.lineCap = "round";
    ctx.strokeStyle = "rgba(224,184,76,0.75)";
    ctx.stroke();
    for (const n of [range.a, range.b]) {
      if (!rowPillAt.has(n) && n !== range.a) continue;
      if (!rowPillAt.has(n)) continue;
      const y = view.y + (n - 0.5) * size;
      if (y < 52 || y > bottom) continue;
      pill(10, y, String(n), hot?.axis === "row" && hot.n === n && model.litRowSet.has(n));
    }
  }
  for (const range of model.vineRanges) {
    const x0 = view.x + (range.a - 1) * size;
    const x1 = view.x + range.b * size;
    ctx.beginPath();
    ctx.moveTo(x0, 86);
    ctx.lineTo(x1, 86);
    ctx.lineWidth = 2;
    ctx.strokeStyle = "rgba(224,184,76,0.75)";
    ctx.stroke();
    for (const n of [range.a, range.b]) {
      if (!vinePillAt.has(n)) continue;
      const x = view.x + (n - 0.5) * size;
      if (x < 8 || x > width - 8) continue;
      pill(x, 70, String(n), hot?.axis === "vine" && hot.n === n && model.litVineSet.has(n));
    }
  }
  ctx.restore();
}

type Props = {
  doc: FieldDoc;
  tool: MapTool;
  showValves: boolean;
  showVarietals: boolean;
  showCounts: boolean;
  showMini: boolean;
  selection: readonly string[];
  cursor: Cell | null;
  /** Gold ring on one vine. Null on the normal map. */
  pin?: { r: number; v: number } | null;
  previewEdges: Edge[] | null;
  walk: Cell | null;
  walkDir: 1 | -1;
  snake: boolean;
  walkTurn: boolean;
  walked: readonly string[];
  /** Vines the walk must stay inside. Null walks the whole field. */
  walkBox: readonly string[] | null;
  flagged?: readonly string[];
  boxGesture: BoxGesture;
  /** Committed box: draw the clear control. Draw mode keeps the outline without it. */
  boxLive: boolean;
  /** Cells to paint as a not-yet-saved expansion. Rows and vines may sit outside 1..n. */
  expandBand: { r0: number; r1: number; v0: number; v1: number } | null;
  onTap: (cell: Cell) => void;
  onMiss?: () => void;
  onSelect: (keys: string[]) => void;
  onResizeStart?: () => void;
  onResize?: (keys: string[]) => void;
  onBoxPreview?: (count: number | null) => void;
  onClearBox?: () => void;
  onEdgeDrag?: (edges: Edge[]) => void;
  onEdgeReject?: (reason: string) => void;
  onLabelTap?: (kind: "valve" | "varietal", id: string, at: { x: number; y: number; w: number; h: number }) => void;
  labelOpen?: boolean;
  onLabelClose?: () => void;
  /** Zones stay off while a sheet or area edit is open. */
  rulerOn?: boolean;
  onRulerCommit?: () => void;
  ref?: Ref<MapCanvasHandle>;
};

function fitView(width: number, height: number, doc: FieldDoc): View {
  const scale = fitScale(width, height, doc.vinesPerRow, doc.rows);
  const origin = gridOrigin(width, doc.vinesPerRow, scale);
  return { scale, x: origin.x, y: origin.y };
}

function cellAt(view: View, x: number, y: number, doc: FieldDoc): Cell | null {
  const size = BASE * view.scale;
  const v = Math.floor((x - view.x) / size) + 1;
  const r = Math.floor((y - view.y) / size) + 1;
  if (r < 1 || v < 1 || r > doc.rows || v > doc.vinesPerRow) return null;
  return { r, v };
}

function cellNear(view: View, x: number, y: number, doc: FieldDoc): Cell {
  const size = BASE * view.scale;
  const v = Math.floor((x - view.x) / size) + 1;
  const r = Math.floor((y - view.y) / size) + 1;
  return {
    r: Math.min(doc.rows, Math.max(1, r)),
    v: Math.min(doc.vinesPerRow, Math.max(1, v)),
  };
}

type BoxHandle = "nw" | "n" | "ne" | "e" | "se" | "s" | "sw" | "w";

function movedRect(
  base: { r0: number; r1: number; v0: number; v1: number },
  handle: BoxHandle,
  cell: Cell,
) {
  let { r0, r1, v0, v1 } = base;
  if (handle === "n" || handle === "nw" || handle === "ne") r0 = cell.r;
  if (handle === "s" || handle === "sw" || handle === "se") r1 = cell.r;
  if (handle === "w" || handle === "nw" || handle === "sw") v0 = cell.v;
  if (handle === "e" || handle === "ne" || handle === "se") v1 = cell.v;
  return { r0: Math.min(r0, r1), r1: Math.max(r0, r1), v0: Math.min(v0, v1), v1: Math.max(v0, v1) };
}

function clamp(n: number, lo: number, hi: number) {
  return Math.max(lo, Math.min(hi, n));
}

function deltaRect(
  base: { r0: number; r1: number; v0: number; v1: number },
  handle: BoxHandle,
  dR: number,
  dV: number,
  doc: FieldDoc,
) {
  let { r0, r1, v0, v1 } = base;
  if (handle === "n" || handle === "nw" || handle === "ne") r0 = clamp(base.r0 + dR, 1, doc.rows);
  if (handle === "s" || handle === "sw" || handle === "se") r1 = clamp(base.r1 + dR, 1, doc.rows);
  if (handle === "w" || handle === "nw" || handle === "sw") v0 = clamp(base.v0 + dV, 1, doc.vinesPerRow);
  if (handle === "e" || handle === "ne" || handle === "se") v1 = clamp(base.v1 + dV, 1, doc.vinesPerRow);
  return {
    r0: Math.min(r0, r1),
    r1: Math.max(r0, r1),
    v0: Math.min(v0, v1),
    v1: Math.max(v0, v1),
  };
}

function stepRect(
  base: { r0: number; r1: number; v0: number; v1: number },
  handle: BoxHandle,
  doc: FieldDoc,
) {
  const dR = handle.includes("n") ? -1 : handle.includes("s") ? 1 : 0;
  const dV = handle.includes("w") ? -1 : handle.includes("e") ? 1 : 0;
  return deltaRect(base, handle, dR, dV, doc);
}


function strokeLoop(ctx: CanvasRenderingContext2D, pts: Pt[], color: string, dashed: boolean, width = 3) {
  if (pts.length < 3) return;
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length; i += 1) ctx.lineTo(pts[i].x, pts[i].y);
  ctx.closePath();
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.lineJoin = "miter";
  ctx.miterLimit = 2;
  ctx.lineCap = "butt";
  ctx.setLineDash(dashed ? [8, 4] : []);
  ctx.stroke();
  ctx.setLineDash([]);
}

function drawNamePill(ctx: CanvasRenderingContext2D, x: number, y: number, label: string, color: string, anchor: "center" | "right" = "center") {
  const text = label.length > 14 ? `${label.slice(0, 13)}…` : label;
  ctx.font = "600 11px Outfit, sans-serif";
  const width = Math.ceil(ctx.measureText(text).width) + 10;
  const height = 16;
  const left = Math.round(anchor === "right" ? x - width : x - width / 2);
  const top = Math.round(y - height / 2);
  ctx.beginPath();
  ctx.roundRect(left, top, width, height, 8);
  ctx.fillStyle = "rgba(11,16,12,0.92)";
  ctx.fill();
  ctx.lineWidth = 1;
  ctx.strokeStyle = color;
  ctx.stroke();
  ctx.fillStyle = color;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(text, left + width / 2, top + height / 2 + 0.5);
  return { left, top, width, height };
}

type PillAlign = Parameters<typeof drawNamePill>[5];
type PillBox = { left: number; top: number; width: number; height: number };
/** qa-G: the box drawNamePill would paint, without painting (same font, truncation and size). */
function pillBox(ctx: CanvasRenderingContext2D, x: number, y: number, text: string, align: PillAlign): PillBox {
  const shown = text.length > 14 ? `${text.slice(0, 13)}…` : text;
  ctx.font = "600 11px Outfit, sans-serif";
  const width = Math.ceil(ctx.measureText(shown).width) + 10;
  return { left: Math.round(align === "right" ? x - width : x - width / 2), top: Math.round(y - 8), width, height: 16 };
}
/** qa-G: first top where `box` overlaps nothing placed: as asked, then height+4 below, above, 2x below, 2x above,
 *  3x below, 3x above; clamped inside the canvas. All taken = as asked. */
function freeTop(box: PillBox, placed: PillBox[], canvasH: number, floor = 100): number {
  const hits = (top: number) => placed.some((o) => box.left < o.left + o.width && o.left < box.left + box.width && top < o.top + o.height && o.top < top + box.height);
  const clampTop = (top: number) => Math.max(floor, Math.min(Math.max(floor, canvasH - box.height), top));
  for (const k of [0, 1, -1, 2, -2, 3, -3]) {
    const top = clampTop(box.top + k * (box.height + 4));
    if (!hits(top)) return top;
  }
  return clampTop(box.top);
}

function drawPost(ctx: CanvasRenderingContext2D, x: number, y: number, size: number) {
  const h = Math.max(7, size * 0.62);
  const w = Math.max(2.4, size * 0.16);
  const capH = Math.max(2, size * 0.14);
  const capW = w * 1.85;
  const top = y - h * 0.62;
  ctx.fillStyle = POST;
  ctx.fillRect(x - w / 2, top + capH * 0.65, w, h - capH * 0.4);
  ctx.fillStyle = POST_CAP;
  ctx.fillRect(x - capW / 2, top, capW, capH);
}

function drawArrow(ctx: CanvasRenderingContext2D, from: Pt, to: Pt, bend: Pt | null) {
  ctx.beginPath();
  ctx.moveTo(from.x, from.y);
  if (bend) ctx.quadraticCurveTo(bend.x, bend.y, to.x, to.y);
  else ctx.lineTo(to.x, to.y);
  ctx.strokeStyle = "rgba(224,184,76,0.45)";
  ctx.lineWidth = 2;
  ctx.setLineDash([]);
  ctx.stroke();
  const ang = Math.atan2(to.y - (bend ? bend.y : from.y), to.x - (bend ? bend.x : from.x));
  const head = 7;
  ctx.beginPath();
  ctx.moveTo(to.x, to.y);
  ctx.lineTo(to.x - head * Math.cos(ang - 0.5), to.y - head * Math.sin(ang - 0.5));
  ctx.lineTo(to.x - head * Math.cos(ang + 0.5), to.y - head * Math.sin(ang + 0.5));
  ctx.closePath();
  ctx.fillStyle = "rgba(224,184,76,0.5)";
  ctx.fill();
}

const NEW_CELL = "#3ec8e6";

function overlaySig(field: FieldDoc): string {
  let h = 2166136261;
  const mix = (s: string) => {
    for (let i = 0; i < s.length; i += 1) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  };
  for (const item of field.varietals) mix(`v${item.id}\n${item.name}\n${item.color}\n${item.deletedAt ?? ""};`);
  for (const item of field.valves) mix(`w${item.id}\n${item.name}\n${item.color}\n${item.deletedAt ?? ""};`);
  const varietalIds = field.varietalIds;
  for (let i = 0; i < varietalIds.length; i += 1) if (varietalIds[i]) mix(`V${i}:${varietalIds[i]}`);
  const valveIds = field.valveIds;
  for (let i = 0; i < valveIds.length; i += 1) if (valveIds[i]) mix(`W${i}:${valveIds[i]}`);
  return (h >>> 0).toString(36);
}

function overlayShapes(field: FieldDoc, mode: "valve" | "varietal", edges: Edge[], heatKey: string, sig: string) {
  const edgeKey = edges.map((edge) => `${edge.start}.${edge.end}`).join(",");
  const named = mode === "valve" ? activeValves(field) : activeVarietals(field);
  const dashed = mode === "varietal";
  const loops: { pts: Pt[]; color: string; dashed: boolean }[] = [];
  const pills: { x: number; y: number; left: number; label: string; color: string; id: string }[] = [];
  named.forEach((item, index) => {
    const cells = assignedCells(field, mode, item.id, edges);
    if (cells.length === 0) return;
    const color = item.color || PALETTE[index % PALETTE.length];
    for (const loop of traceContours(cells)) loops.push({ pts: loop, color, dashed });
    let minR = cells[0].r;
    for (const cell of cells) if (cell.r < minR) minR = cell.r;
    let minV = cells[0].v;
    let maxV = cells[0].v;
    let seeded = false;
    for (const cell of cells) {
      if (cell.r !== minR) continue;
      if (!seeded) {
        minV = cell.v;
        maxV = cell.v;
        seeded = true;
      } else {
        if (cell.v < minV) minV = cell.v;
        if (cell.v > maxV) maxV = cell.v;
      }
    }
    pills.push({
      x: (minV + maxV) / 2 - 0.5,
      left: minV - 1,
      y: minR - 1,
      label: item.name || (mode === "valve" ? "Valve" : "Varietal"),
      color,
      id: item.id,
    });
  });
  return { key: `${heatKey}:${mode}:${edgeKey}:${sig}`, loops, pills };
}

/** Overview outline: one box per valve or varietal, one pass over the grid. */
function overlayBoxes(field: FieldDoc, mode: "valve" | "varietal", edges: Edge[], heatKey: string, sig: string) {
  const ids = mode === "valve" ? field.valveIds : field.varietalIds;
  const named = mode === "valve" ? activeValves(field) : activeVarietals(field);
  const dashed = mode === "varietal";
  const bounds = new Map<string, { minR: number; maxR: number; minV: number; maxV: number }>();
  const width = field.vinesPerRow;
  for (let r = 1; r <= field.rows; r += 1) {
    const edge = edges[r - 1];
    if (!edge || edge.end < edge.start) continue;
    const rowBase = (r - 1) * width;
    for (let v = edge.start; v <= edge.end; v += 1) {
      const indexAt = rowBase + (v - 1);
      const id = ids[indexAt] ?? "";
      if (!id) continue;
      if ((field.states[indexAt] ?? "vacant") === "black") continue;
      const box = bounds.get(id);
      if (!box) bounds.set(id, { minR: r, maxR: r, minV: v, maxV: v });
      else {
        if (r < box.minR) box.minR = r;
        if (r > box.maxR) box.maxR = r;
        if (v < box.minV) box.minV = v;
        if (v > box.maxV) box.maxV = v;
      }
    }
  }
  const loops: { pts: Pt[]; color: string; dashed: boolean }[] = [];
  const pills: { x: number; y: number; left: number; label: string; color: string; id: string }[] = [];
  named.forEach((item, index) => {
    const box = bounds.get(item.id);
    if (!box) return;
    const color = item.color || PALETTE[index % PALETTE.length];
    loops.push({
      pts: [
        { x: box.minV - 1, y: box.minR - 1 },
        { x: box.maxV, y: box.minR - 1 },
        { x: box.maxV, y: box.maxR },
        { x: box.minV - 1, y: box.maxR },
      ],
      color,
      dashed,
    });
    pills.push({
      x: (box.minV + box.maxV) / 2 - 0.5,
      left: box.minV - 1,
      y: box.minR - 1,
      label: item.name || (mode === "valve" ? "Valve" : "Varietal"),
      color,
      id: item.id,
    });
  });
  const edgeKey = edges.map((edge) => `${edge.start}.${edge.end}`).join(",");
  return { key: `${heatKey}:${mode}:${edgeKey}:${sig}:box`, loops, pills };
}

type LabelHit = { kind: "valve" | "varietal"; id: string; cx: number; cy: number; w: number; h: number; x0: number; y0: number; x1: number; y1: number };

export function MapCanvas({
  doc,
  tool,
  showValves,
  showVarietals,
  showCounts,
  showMini,
  selection,
  cursor,
  pin = null,
  previewEdges,
  walk,
  walkDir,
  snake,
  walkTurn,
  walked,
  walkBox,
  flagged,
  boxGesture,
  boxLive,
  expandBand,
  onTap,
  onMiss,
  onSelect,
  onResizeStart,
  onResize,
  onBoxPreview,
  onClearBox,
  onEdgeDrag,
  onEdgeReject,
  onLabelTap,
  labelOpen,
  onLabelClose,
  rulerOn = true,
  onRulerCommit,
  ref,
}: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<View>({ scale: 1, x: 0, y: 0 });
  const fitRef = useRef(0);
  const userAdjusted = useRef(false);
  const fitSizeRef = useRef({ w: 0, h: 0 });
  const firstFitRef = useRef<FirstFitKey | null>(null);
  /** Set once the map has fitted a real box. A short first measure must not stick. */
  const fittedReal = useRef(false);
  const draftRef = useRef<{ r0: number; r1: number; v0: number; v1: number } | null>(null);
  const sigCache = useRef<{ field: FieldDoc; sig: string } | null>(null);
  const rectCache = useRef<{ keys: readonly string[]; yes: boolean; rect: { r0: number; r1: number; v0: number; v1: number } | null } | null>(null);
  const shapeRef = useRef<{ valve: ReturnType<typeof overlayShapes> | null; varietal: ReturnType<typeof overlayShapes> | null }>({ valve: null, varietal: null });
  const labelHits = useRef<LabelHit[]>([]);
  /** qa-G: the label the popover was opened from, to re-anchor it after a resize. */
  const openLabel = useRef<{ kind: "valve" | "varietal"; id: string } | null>(null);
  const chipRef = useRef<HTMLDivElement>(null);
  const handlesRef = useRef<HTMLDivElement>(null);
  const miniGeom = useRef<{ x: number; y: number; w: number; h: number; pad: number } | null>(null);
  const rulerMemo = useMemo(() => buildRuler(doc, selection), [doc, selection]);
  const rulerMemoRef = useRef(rulerMemo);
  rulerMemoRef.current = rulerMemo;
  const previewRef = useRef<string[] | null>(null);
  const previewModelRef = useRef<RulerModel | null>(null);
  const hotRef = useRef<{ axis: RulerAxis; n: number } | null>(null);
  const engagedRef = useRef(false);
  const motionRef = useRef(reduceMotion());
  const animRef = useRef(0);
  const rulerFade = useRef({ a0: 0.55, a1: 0.55, t0: 0, ms: 0, delay: 0 });
  const rowFades = useRef(new Map<number, { a0: number; a1: number; t0: number; ms: number }>());
  const shownRows = useRef(new Set<number>());
  const fadeRuns = useRef(new Map<number, RulerRun[]>());
  const lastRunsRef = useRef<RulerRun[]>([]);
  const picksRef = useRef<RulerPicks>({ rows: new Set(), vines: new Set() });
  const committedRef = useRef<readonly string[] | null>(null);
  const picksFieldRef = useRef(doc.id);
  const propsRef = useRef({
    doc, tool, showValves, showVarietals, showCounts, showMini, selection, cursor, pin, previewEdges, walk, walkDir, snake, walkTurn, walked, walkBox, flagged, boxGesture, boxLive, expandBand, onTap, onMiss, onSelect, onResizeStart, onResize, onBoxPreview, onClearBox, onEdgeDrag, onEdgeReject, onLabelTap, labelOpen, onLabelClose, rulerOn, onRulerCommit,
  });
  propsRef.current = {
    doc, tool, showValves, showVarietals, showCounts, showMini, selection, cursor, pin, previewEdges, walk, walkDir, snake, walkTurn, walked, walkBox, flagged, boxGesture, boxLive, expandBand, onTap, onMiss, onSelect, onResizeStart, onResize, onBoxPreview, onClearBox, onEdgeDrag, onEdgeReject, onLabelTap, labelOpen, onLabelClose, rulerOn, onRulerCommit,
  };

  const draw = () => {
    labelHits.current = [];
    const canvas = canvasRef.current;
    const wrap = wrapRef.current;
    if (!canvas || !wrap) return;
    const {
      doc: field, showValves: valvesOn, showVarietals: varietalsOn, showCounts: countsOn, selection: keys, previewEdges: preview,
      walk: walker, walkDir: dir, snake: snakeOn, walkTurn: turning, walked: passed, walkBox, tool: mapTool, expandBand: band,
    } = propsRef.current;
    const width = wrap.clientWidth;
    const height = wrap.clientHeight;
    if (width >= 40 && height >= 40) {
      const prev = fitSizeRef.current;
      const decision = shouldAutoFit({
        prevW: prev.w,
        prevH: prev.h,
        width,
        height,
        userAdjusted: userAdjusted.current,
        walking: propsRef.current.tool === "walk",
      });
      const lock = height >= 160 || fittedReal.current || userAdjusted.current;
      if (decision === "fit") {
        viewRef.current = fitView(width, height, field);
        fitRef.current = viewRef.current.scale;
      }
      if (lock) {
        fitSizeRef.current = lockedFitSize(prev, width, height, decision === "fit" ? "fit" : "keep");
        if (height >= 160) fittedReal.current = true;
      }
    }
    const dpr = window.devicePixelRatio || 1;
    if (canvas.width !== Math.floor(width * dpr) || canvas.height !== Math.floor(height * dpr)) {
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
    }
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);
    ctx.fillStyle = BG;
    ctx.fillRect(0, 0, width, height);
    const view = viewRef.current;
    const size = BASE * view.scale;
    const edges = preview ?? field.edges;
    const v0 = Math.max(1, Math.floor((0 - view.x) / size) + 1);
    const v1 = Math.min(field.vinesPerRow, Math.ceil((width - view.x) / size));
    const r0 = Math.max(1, Math.floor((0 - view.y) / size) + 1);
    const r1 = Math.min(field.rows, Math.ceil((height - view.y) / size));
    const zoomX = reportedZoom(view.scale, fitRef.current);
    const paint = planVinePaint({
      rows: field.rows,
      cols: field.vinesPerRow,
      scale: view.scale,
      fit: fitRef.current,
      x: view.x,
      y: view.y,
      width,
      height,
    });
    const lod = paint.lod;
    const radius = paint.radius;
    const total = field.rows * field.vinesPerRow;

    if (walker && walker.r >= 1 && walker.r <= field.rows) {
      const bandY = view.y + (walker.r - 1) * size;
      ctx.fillStyle = "rgba(224,184,76,0.14)";
      ctx.fillRect(0, bandY, width, size);
    }

    const heatKey = `${field.id}:${field.version}:${field.rows}:${field.vinesPerRow}:${field.updatedAt}:${edges.map((e) => `${e.start}.${e.end}`).join(",")}`;
    if (paint.mode === "dots") {
      const buckets = new Map<string, number[]>();
      for (let r = r0; r <= r1; r += 1) {
        const rowEdge = edges[r - 1];
        for (let v = v0; v <= v1; v += 1) {
          const outside = !rowEdge || !inField(rowEdge, v);
          const state = field.states[cellIndex(field.vinesPerRow, r, v)] ?? "vacant";
          const color = outside ? VINE.black : vinePaint(state);
          let list = buckets.get(color);
          if (!list) {
            list = [];
            buckets.set(color, list);
          }
          list.push(view.x + (v - 0.5) * size, view.y + (r - 0.5) * size);
        }
      }
      for (const [color, pts] of buckets) {
        ctx.beginPath();
        for (let i = 0; i < pts.length; i += 2) {
          ctx.moveTo(pts[i] + radius, pts[i + 1]);
          ctx.arc(pts[i], pts[i + 1], radius, 0, Math.PI * 2);
        }
        ctx.fillStyle = color;
        ctx.fill();
      }
    }

    if (lod !== "heat" || mapTool === "edges") {
      for (let r = r0; r <= r1; r += 1) {
        const edge = edges[r - 1];
        if (!edge || edge.end < edge.start) continue;
        const y = view.y + (r - 0.5) * size;
        const left = view.x + (edge.start - 1.5) * size;
        const right = view.x + (edge.end + 0.5) * size;
        if (right > -20 && left < width + 20) {
          if (lod !== "heat") {
            ctx.globalAlpha = zoomX < POST_MIN_ZOOM ? 0.32 : 1;
            drawPost(ctx, left, y, size);
            drawPost(ctx, right, y, size);
            ctx.globalAlpha = 1;
          }
          if (mapTool === "edges") {
            const handle = (hx: number) => {
              ctx.beginPath();
              ctx.arc(hx, y, Math.max(7, size * 0.32), 0, Math.PI * 2);
              ctx.fillStyle = "rgba(11,16,12,0.92)";
              ctx.fill();
              ctx.lineWidth = 2;
              ctx.strokeStyle = GOLD;
              ctx.stroke();
            };
            handle(left);
            handle(right);
          }
        }
      }
    }

    const postCfg = postSettings(field);
    if (postCfg.show && lod !== "heat" && zoomX >= POST_MIN_ZOOM) {
      const behind = walker ? postHint(field, walker, dir) : null;
      const tickH = Math.max(6, Math.min(16, size * 0.72));
      ctx.save();
      ctx.lineCap = "round";
      for (let r = r0; r <= r1; r += 1) {
        const span = rowSpan(edges[r - 1], field.vinesPerRow);
        if (!span) continue;
        const y = view.y + (r - 0.5) * size;
        const onRow = !!walker && walker.r === r;
        const gaps = rowPosts(span, postCfg);
        for (let i = 0; i < gaps.length; i += 1) {
          const gap = gaps[i];
          if (gap < v0 - 1 || gap > v1) continue;
          const x = view.x + gap * size;
          const near = onRow && behind?.post === i + 1;
          const h = near ? tickH * 1.375 : tickH;
          ctx.strokeStyle = near ? GOLD : onRow ? "rgba(224,184,76,0.55)" : "rgba(169,113,66,0.5)";
          ctx.lineWidth = near ? 2 : 1.4;
          ctx.beginPath();
          ctx.moveTo(x, y - h / 2);
          ctx.lineTo(x, y + h / 2);
          ctx.stroke();
        }
      }
      ctx.restore();
    }

    // qa-G: name pills from both overlays; placed and painted together after both overlays (see 1d).
    const overlayOn = valvesOn || varietalsOn;
    let overlayKey = "";
    if (overlayOn) {
      const cachedSig = sigCache.current;
      overlayKey = cachedSig && cachedSig.field === field ? cachedSig.sig : overlaySig(field);
      sigCache.current = { field, sig: overlayKey };
    }
    const queued: { kind: "valve" | "varietal"; id: string; x: number; y: number; text: string; color: string; align: PillAlign }[] = [];
    const paintOverlay = (mode: "valve" | "varietal", pad: number) => {
      const edgeKey = edges.map((edge) => `${edge.start}.${edge.end}`).join(",");
      const heatBoxes = total > 8000;
      const want = `${heatKey}:${mode}:${edgeKey}:${overlayKey}${heatBoxes ? ":box" : ""}`;
      const cached = shapeRef.current[mode];
      const built = cached && cached.key === want ? cached : heatBoxes
        ? overlayBoxes(field, mode, edges, heatKey, overlayKey)
        : overlayShapes(field, mode, edges, heatKey, overlayKey);
      shapeRef.current[mode] = built;
      const insetPad = Math.min(pad, size * 0.45);
      for (const loop of built.loops) {
        const screen = loop.pts.map((pt) => ({ x: view.x + pt.x * size, y: view.y + pt.y * size }));
        const inset = insetLoop(screen, insetPad).map((pt) => ({ x: Math.round(pt.x), y: Math.round(pt.y) }));
        strokeLoop(ctx, inset, loop.color, loop.dashed, 3);
      }
      const used: { x: number; y: number }[] = [];
      const drop = mode === "varietal" && valvesOn ? 16 : 0;
      const queue = (x: number, y: number, text: string, color: string, align: PillAlign, id: string) => { queued.push({ kind: mode, id, x, y, text, color, align }); };
      for (const pill of built.pills) {
        const edgeY = view.y + pill.y * size - drop;
        const midX = view.x + pill.x * size;
        const leftX = view.x + pill.left * size;
        if (size >= 22) {
          queue(midX, edgeY, pill.label, pill.color, "center", pill.id);
          continue;
        }
        let right = leftX - 6;
        const py = edgeY;
        for (let n = 0; n < 4; n += 1) {
          const hit = used.some((item) => Math.abs(item.y - py) < 18 && Math.abs(item.x - right) < 56);
          if (!hit) break;
          right -= 8;
        }
        used.push({ x: right, y: py });
        if (right < 36) queue(midX, Math.max(10, edgeY - 10), pill.label, pill.color, "center", pill.id);
        else queue(right, py, pill.label, pill.color, "right", pill.id);
      }
    };
    if (valvesOn) paintOverlay("valve", 2);
    if (varietalsOn) paintOverlay("varietal", valvesOn ? 5 : 2);
    // qa-G: varietals first, then valves; a pill that would overlap one already placed moves by its height + 4 px
    // (below, then above, further steps if needed), clamped to the canvas. Hit boxes use the drawn spot (>= 44 px).
    const taken: PillBox[] = [];
    for (const kind of ["varietal", "valve"] as const) {
      for (const q of queued) {
        if (q.kind !== kind) continue;
        const want = pillBox(ctx, q.x, q.y, q.text, q.align);
        let x = q.x;
        const minLeft = 4;
        const maxRight = width - 4;
        if (want.left < minLeft) x += minLeft - want.left;
        else if (want.left + want.width > maxRight) x -= want.left + want.width - maxRight;
        if (want.width > maxRight - minLeft) x = q.align === "right" ? minLeft + want.width : minLeft + want.width / 2;
        const shifted = { ...want, left: want.left + (x - q.x) };
        const labelH = Math.max(shifted.height + 20, height - 78);
        const r = drawNamePill(ctx, x, q.y + freeTop(shifted, taken, labelH, 100) - want.top, q.text, q.color, q.align);
        taken.push(r);
        const cx = r.left + r.width / 2, cy = r.top + r.height / 2, hw = Math.max(44, r.width) / 2, hh = Math.max(44, r.height) / 2;
        labelHits.current.push({ kind, id: q.id, cx, cy, w: r.width, h: r.height, x0: cx - hw, y0: cy - hh, x1: cx + hw, y1: cy + hh });
      }
    }

    if (band) {
      const rA = Math.min(band.r0, band.r1);
      const rB = Math.max(band.r0, band.r1);
      const vA = Math.min(band.v0, band.v1);
      const vB = Math.max(band.v0, band.v1);
      const bandN = (rB - rA + 1) * (vB - vA + 1);
      if (bandN <= 4000) {
        for (let r = rA; r <= rB; r += 1) {
          for (let v = vA; v <= vB; v += 1) {
            const x = view.x + (v - 0.5) * size;
            const y = view.y + (r - 0.5) * size;
            if (x < -size || y < -size || x > width + size || y > height + size) continue;
            ctx.beginPath();
            ctx.arc(x, y, radius, 0, Math.PI * 2);
            ctx.fillStyle = NEW_CELL;
            ctx.fill();
          }
        }
      }
      const x = view.x + (vA - 1) * size;
      const y = view.y + (rA - 1) * size;
      const w = (vB - vA + 1) * size;
      const h = (rB - rA + 1) * size;
      ctx.setLineDash([4, 3]);
      ctx.strokeStyle = NEW_CELL;
      ctx.lineWidth = 2;
      ctx.strokeRect(x, y, w, h);
      ctx.setLineDash([]);
    }

    const draft = draftRef.current;
    const mode = propsRef.current.boxGesture;
    const keepSel = !!draft && (mode === "cut" || mode === "add") && keys.length > 0;
    const rulerPreview = previewRef.current;
    let boxScreen: { x: number; y: number; w: number; h: number } | null = null;
    let boxCount = 0;
    const screenOf = (rect: { r0: number; r1: number; v0: number; v1: number }) => {
      const rA = Math.min(rect.r0, rect.r1);
      const rB = Math.max(rect.r0, rect.r1);
      const vA = Math.min(rect.v0, rect.v1);
      const vB = Math.max(rect.v0, rect.v1);
      return {
        x: view.x + (vA - 1) * size,
        y: view.y + (rA - 1) * size,
        w: (vB - vA + 1) * size,
        h: (rB - rA + 1) * size,
      };
    };
    const paintDash = (rect: { r0: number; r1: number; v0: number; v1: number }, corners: boolean) => {
      const { x, y, w, h } = screenOf(rect);
      ctx.fillStyle = "rgba(224,184,76,0.10)";
      ctx.fillRect(x, y, w, h);
      ctx.setLineDash([6, 4]);
      ctx.strokeStyle = GOLD;
      ctx.lineWidth = 2;
      ctx.strokeRect(x + 1, y + 1, Math.max(0, w - 2), Math.max(0, h - 2));
      ctx.setLineDash([]);
      if (!corners || w < 14 || h < 14) return;
      const arm = Math.max(6, Math.min(14, Math.floor(Math.min(w, h) * 0.28)));
      ctx.save();
      ctx.strokeStyle = GOLD;
      ctx.lineWidth = 3.2;
      ctx.lineCap = "square";
      ctx.beginPath();
      ctx.moveTo(x + 1, y + 1 + arm);
      ctx.lineTo(x + 1, y + 1);
      ctx.lineTo(x + 1 + arm, y + 1);
      ctx.moveTo(x + w - 1 - arm, y + 1);
      ctx.lineTo(x + w - 1, y + 1);
      ctx.lineTo(x + w - 1, y + 1 + arm);
      ctx.moveTo(x + w - 1, y + h - 1 - arm);
      ctx.lineTo(x + w - 1, y + h - 1);
      ctx.lineTo(x + w - 1 - arm, y + h - 1);
      ctx.moveTo(x + 1 + arm, y + h - 1);
      ctx.lineTo(x + 1, y + h - 1);
      ctx.lineTo(x + 1, y + h - 1 - arm);
      ctx.stroke();
      ctx.restore();
    };
    const paintStrips = (model: RulerModel) => {
      const now = performance.now();
      const rowSet = new Set(model.runs.map((run) => run.r));
      if (rowSet.size !== shownRows.current.size || [...rowSet].some((r) => !shownRows.current.has(r))) {
        const msIn = motionRef.current ? 0 : 180;
        const msOut = motionRef.current ? 0 : 150;
        for (const r of rowSet) {
          if (!shownRows.current.has(r)) rowFades.current.set(r, { a0: 0, a1: 1, t0: now, ms: msIn });
        }
        for (const r of shownRows.current) {
          if (rowSet.has(r)) continue;
          const prev = rowFades.current.get(r);
          rowFades.current.set(r, { a0: prev ? fadeAlpha(prev, now) : 1, a1: 0, t0: now, ms: msOut });
          const kept = lastRunsRef.current.filter((run) => run.r === r);
          if (kept.length) fadeRuns.current.set(r, kept);
        }
        shownRows.current = rowSet;
      }
      lastRunsRef.current = model.runs;
      const paintRuns = [...model.runs];
      for (const [r, old] of fadeRuns.current) {
        if (rowSet.has(r)) continue;
        const fade = rowFades.current.get(r);
        if (!fade || fadeAlpha(fade, now) <= 0.02) {
          fadeRuns.current.delete(r);
          rowFades.current.delete(r);
          continue;
        }
        paintRuns.push(...old);
      }
      for (const run of paintRuns) {
        const fade = rowFades.current.get(run.r);
        const alpha = fade ? fadeAlpha(fade, now) : 1;
        if (alpha <= 0.02) continue;
        const x = view.x + (run.v0 - 1) * size;
        const y = view.y + (run.r - 1) * size + 1;
        const w = (run.v1 - run.v0 + 1) * size;
        const h = Math.max(1, size - 2);
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.beginPath();
        ctx.roundRect(x, y, w, h, Math.min(6, size / 2));
        ctx.fillStyle = "rgba(224,184,76,0.28)";
        ctx.fill();
        if (size >= 6) {
          ctx.strokeStyle = "#E0B84C";
          ctx.lineWidth = 1.5;
          ctx.stroke();
        }
        ctx.restore();
        if (lod === "heat" && run.v1 - run.v0 > 48) continue;
        for (let v = run.v0; v <= run.v1; v += 1) {
          if ((field.states[cellIndex(field.vinesPerRow, run.r, v)] ?? "vacant") !== "black") continue;
          ctx.beginPath();
          ctx.arc(view.x + (v - 0.5) * size, view.y + (run.r - 0.5) * size, radius, 0, Math.PI * 2);
          ctx.fillStyle = VINE.black;
          ctx.fill();
        }
      }
    };
    const rectHit = keys.length ? rectCache.current : null;
    const rectSame = !!rectHit && rectHit.keys === keys;
    const selRect = !keys.length ? null : rectSame ? rectHit.rect : boundingRect(keys);
    const rectYes = !keys.length ? false : rectSame ? rectHit.yes : isRectSelection(keys);
    if (keys.length && !rectSame) rectCache.current = { keys, yes: rectYes, rect: selRect };
    if (selRect) {
      boxScreen = screenOf(selRect);
      boxCount = keys.length;
    }
    if (!draft && rulerPreview && rulerPreview.length) {
      const rect = boundingRect(rulerPreview);
      if (rect) {
        boxScreen = screenOf(rect);
        boxCount = rulerPreview.length;
      }
      paintStrips(previewModelRef.current ?? buildRuler(field, rulerPreview));
    } else if (keys.length && (!draft || keepSel)) {
      if (!rulerMemoRef.current.rulerOwned && rectYes && selRect) paintDash(selRect, true);
      else paintStrips(rulerMemoRef.current);
    }
    if (draft && (Math.abs(draft.r1 - draft.r0) + 1) * (Math.abs(draft.v1 - draft.v0) + 1) > 0) {
      paintDash(draft, !keepSel);
    }

    const overview = lod === "mid" && zoomX < 2.2 && total <= 20000;
    const dockPad = walker ? 214 : 78;
    paintRuler(ctx, {
      view, size, width, height, dockPad, field, model: previewModelRef.current ?? rulerMemoRef.current,
      alpha: rulerAlpha(rulerFade.current, performance.now()),
      ticksAll: engagedRef.current && size >= 4,
      hot: hotRef.current,
    });
    if (lod !== "heat") {
      const focus = propsRef.current.cursor;
      if (focus && !walker) {
        const x = view.x + (focus.v - 0.5) * size;
        const y = view.y + (focus.r - 0.5) * size;
        ctx.beginPath();
        ctx.arc(x, y, Math.max(radius + 3, 5), 0, Math.PI * 2);
        ctx.strokeStyle = GOLD;
        ctx.lineWidth = 2;
        ctx.setLineDash([]);
        ctx.stroke();
      }
      for (const key of openIssueKeys(field)) {
        const c = parseCellKey(key);
        if (!c || c.r < r0 || c.r > r1 || c.v < v0 || c.v > v1) continue;
        const nx = view.x + (c.v - 0.5) * size + radius * 0.78;
        const ny = view.y + (c.r - 0.5) * size - radius * 0.78;
        ctx.beginPath();
        ctx.arc(nx, ny, Math.max(2.6, Math.min(4.6, size * 0.18)), 0, Math.PI * 2);
        ctx.fillStyle = "#F3D36B";
        ctx.fill();
      }
    }
    if (lod === "heat") {
      const focus = propsRef.current.cursor;
      if (focus && !walker) {
        const x = view.x + (focus.v - 0.5) * size;
        const y = view.y + (focus.r - 0.5) * size;
        if (x > -12 && y > -12 && x < width + 12 && y < height + 12) {
          ctx.beginPath();
          ctx.arc(x, y, Math.max(6, size * 0.7), 0, Math.PI * 2);
          ctx.strokeStyle = GOLD;
          ctx.lineWidth = 2;
          ctx.setLineDash([]);
          ctx.stroke();
        }
      }
    }
    const pinMark = propsRef.current.pin;
    if (pinMark && pinMark.r >= 1 && pinMark.v >= 1) {
      const x = view.x + (pinMark.v - 0.5) * size;
      const y = view.y + (pinMark.r - 0.5) * size;
      ctx.beginPath();
      ctx.arc(x, y, Math.max(radius + 3, 5), 0, Math.PI * 2);
      ctx.strokeStyle = GOLD;
      ctx.lineWidth = 2;
      ctx.setLineDash([]);
      ctx.stroke();
    }

    const flaggedKeys = propsRef.current.flagged;
    if (flaggedKeys && flaggedKeys.length > 0) {
      ctx.save();
      for (const key of flaggedKeys) {
        const c = parseCellKey(key);
        if (!c) continue;
        if (c.r < r0 || c.r > r1 || c.v < v0 || c.v > v1) continue;
        const fx = view.x + (c.v - 0.5) * size;
        const fy = view.y + (c.r - 0.5) * size;
        paintFlagGlyph(ctx, fx, fy, Math.max(radius, 4));
      }
      ctx.restore();
    }

    if (!overview) {
      const zoomText = `${zoomX >= 10 ? Math.round(zoomX) : Math.round(zoomX * 10) / 10}x`;
      ctx.font = "600 14px Outfit, sans-serif";
      const zoomW = Math.ceil(ctx.measureText(zoomText).width) + 16;
      const zx = width - 8 - zoomW;
      const zy = height - dockPad - 28;
      ctx.fillStyle = "rgba(11,16,12,0.9)";
      ctx.beginPath();
      ctx.roundRect(zx, zy, zoomW, 28, 14);
      ctx.fill();
      ctx.fillStyle = "#F2EFE6";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(zoomText, zx + zoomW / 2, zy + 14);
    }

    const liveBox = propsRef.current.boxLive && !draft && boxScreen && boxCount > 0;
    const node = chipRef.current;
    if (node) {
      node.style.display = "none";
    }

    const handles = handlesRef.current;
    if (handles) {
      const showHandles = liveBox && !!boxScreen && rectYes && !previewRef.current && !(previewModelRef.current ?? rulerMemoRef.current).rulerOwned;
      if (!showHandles || !boxScreen) handles.style.display = "none";
      else {
        handles.style.display = "block";
        const spots: Record<BoxHandle, { x: number; y: number }> = {
          nw: { x: boxScreen.x, y: boxScreen.y },
          n: { x: boxScreen.x + boxScreen.w / 2, y: boxScreen.y },
          ne: { x: boxScreen.x + boxScreen.w, y: boxScreen.y },
          e: { x: boxScreen.x + boxScreen.w, y: boxScreen.y + boxScreen.h / 2 },
          se: { x: boxScreen.x + boxScreen.w, y: boxScreen.y + boxScreen.h },
          s: { x: boxScreen.x + boxScreen.w / 2, y: boxScreen.y + boxScreen.h },
          sw: { x: boxScreen.x, y: boxScreen.y + boxScreen.h },
          w: { x: boxScreen.x, y: boxScreen.y + boxScreen.h / 2 },
        };
        handles.querySelectorAll("button").forEach((btn) => {
          const id = btn.getAttribute("data-handle") as BoxHandle | null;
          if (!id || !spots[id]) return;
          const hideMid =
            ((id === "n" || id === "s") && boxScreen.w < 36) ||
            ((id === "e" || id === "w") && boxScreen.h < 36);
          btn.style.display = hideMid ? "none" : "flex";
          btn.style.left = `${Math.round(spots[id].x - 18)}px`;
          btn.style.top = `${Math.round(spots[id].y - 18)}px`;
        });
      }
    }

    if (walker) {
      const rowKeys = passed.filter((key) => key.startsWith(`${walker.r}:`));
      if (rowKeys.length) {
        ctx.strokeStyle = GOLD;
        ctx.lineWidth = 2;
        ctx.lineCap = "round";
        ctx.beginPath();
        let moved = false;
        const ordered = rowKeys
          .map((key) => parseCellKey(key))
          .filter((cell): cell is Cell => !!cell && cell.r === walker.r)
          .sort((a, b) => a.v - b.v);
        for (const cell of ordered) {
          const x = view.x + (cell.v - 0.5) * size;
          const y = view.y + cell.r * size - Math.max(3, size * 0.12);
          if (!moved) {
            ctx.moveTo(x, y);
            moved = true;
          } else ctx.lineTo(x, y);
        }
        ctx.stroke();
      }

      const x = view.x + (walker.v - 0.5) * size;
      const y = view.y + (walker.r - 0.5) * size;
      const glow = ctx.createRadialGradient(x, y, radius, x, y, radius * 3.4);
      glow.addColorStop(0, "rgba(224,184,76,0.55)");
      glow.addColorStop(1, "rgba(224,184,76,0)");
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(x, y, radius * 3.4, 0, Math.PI * 2);
      ctx.fill();
      const state = field.states[cellIndex(field.vinesPerRow, walker.r, walker.v)] ?? "vacant";
      ctx.beginPath();
      ctx.arc(x, y, radius * 1.45, 0, Math.PI * 2);
      const walkEdge = edges[walker.r - 1];
      ctx.fillStyle = !walkEdge || !inField(walkEdge, walker.v) ? VINE.black : vinePaint(state);
      ctx.fill();

      const aim = nextWalkTarget(field, walkBox, walker, dir, snakeOn, turning);
      if (aim) {
        const next = aim.cell;
        const nx = view.x + (next.v - 0.5) * size;
        const ny = view.y + (next.r - 0.5) * size;
        const dx = nx - x;
        const dy = ny - y;
        const len = Math.hypot(dx, dy) || 1;
        const from = { x: x + (dx / len) * radius * 1.8, y: y + (dy / len) * radius * 1.8 };
        const to = { x: nx - (dx / len) * radius * 1.3, y: ny - (dy / len) * radius * 1.3 };
        const bend = aim.curved ? { x: (from.x + to.x) / 2 + size * 0.35, y: (from.y + to.y) / 2 } : null;
        drawArrow(ctx, from, to, bend);
      }
    }

    if (countsOn && lod !== "heat") {
      ctx.fillStyle = "#A9B5AA";
      ctx.font = "11px Outfit, sans-serif";
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      for (let r = r0; r <= r1; r += 1) {
        const edge = edges[r - 1];
        if (!edge || edge.end < edge.start) continue;
        let n = 0;
        for (let v = edge.start; v <= edge.end; v += 1) {
          if (!inField(edge, v)) continue;
          const state = field.states[cellIndex(field.vinesPerRow, r, v)] ?? "vacant";
          if (state !== "black") n += 1;
        }
        const x = view.x + (edge.end + 0.5) * size + Math.max(6, size * 0.2);
        const y = view.y + (r - 0.5) * size;
        if (x < width - 8 && y > 8 && y < height - 8) ctx.fillText(String(n), x, y);
      }
    }
    if (rulerBusy(rulerFade.current, rowFades.current, performance.now()) && !animRef.current) {
      animRef.current = requestAnimationFrame(() => {
        animRef.current = 0;
        draw();
      });
    }
  };

  const frameCell = (cell: Cell, across: number, down: number) => {
    const wrap = wrapRef.current;
    if (!wrap) return;
    const width = wrap.clientWidth;
    const height = wrap.clientHeight;
    const walking = propsRef.current.tool === "walk";
    const expanding = !!propsRef.current.expandBand;
    const top = 56;
    const bottom = walking ? 210 : expanding ? 340 : 0;
    const visH = Math.max(80, height - top - bottom);
    const raw = Math.min(width / (across * BASE), visH / (down * BASE));
    const scale = expanding ? Math.max(MAP_MIN_SCALE, Math.min(MAP_MAX_SCALE, raw)) : clampScale(raw, fitRef.current);
    const size = BASE * scale;
    viewRef.current = {
      scale,
      x: width / 2 - (cell.v - 0.5) * size,
      y: top + visH / 2 - (cell.r - 0.5) * size,
    };
    userAdjusted.current = true;
    draw();
  };

  useLayoutEffect(() => {
    const wrap = wrapRef.current;
    if (!wrap) return;
    userAdjusted.current = false;
    const fit = () => {
      const width = wrap.clientWidth;
      const height = wrap.clientHeight;
      if (width < 40 || height < 40) return;
      const prev = fitSizeRef.current;
      const live = propsRef.current;
      const nextKey = firstFitKey(
        { id: live.doc.id, rows: live.doc.rows, cols: live.doc.vinesPerRow },
        { width, height },
      );
      if (shouldFirstFit(firstFitRef.current, nextKey)) {
        userAdjusted.current = false;
        viewRef.current = fitView(width, height, live.doc);
        fitRef.current = viewRef.current.scale;
        firstFitRef.current = nextKey;
        fitSizeRef.current = { w: width, h: height };
        if (height >= 160) fittedReal.current = true;
        draw();
        return;
      }
      const grewFromThumb = !fittedReal.current && !userAdjusted.current && prev.h > 0 && prev.h < 160 && height - prev.h >= 80;
      // Height, keyboard, and a few pixels of width never fit and never frame a walk.
      if (!grewFromThumb && prev.w !== 0 && Math.abs(prev.w - width) < 64) {
        if (prev.h !== height) fitSizeRef.current = { w: prev.w, h: height };
        draw();
        return;
      }
      const decision = shouldAutoFit({
        prevW: prev.w,
        prevH: prev.h,
        width,
        height,
        userAdjusted: userAdjusted.current,
        walking: live.tool === "walk" && !!live.walk,
      });
      if (decision === "frame-walk") {
        // Walk's one frame is the toolbar effect. A resize must not zoom.
        fitSizeRef.current = lockedFitSize(prev, width, height, "keep");
        draw();
        return;
      }
      if (decision === "fit") {
        viewRef.current = fitView(width, height, live.doc);
        fitRef.current = viewRef.current.scale;
      }
      if (height >= 160 || fittedReal.current || userAdjusted.current) {
        fitSizeRef.current = lockedFitSize(prev, width, height, decision);
        if (height >= 160) fittedReal.current = true;
      }
      draw();
    };
    fit();
    const frame = window.requestAnimationFrame(() => fit());
    const late = window.setTimeout(() => fit(), 60);
    const later = window.setTimeout(() => { if (!fittedReal.current) fit(); }, 240);
    const onResize = () => fit();
    window.addEventListener("resize", onResize);
    // Keyboard viewport changes are not listened to. They must not refit the map.
    // qa-G: after a resize redraw (re-fit or not), move the open popover to its label's new spot; gone = close.
    const relabel = () => {
      const open = openLabel.current;
      if (!open || !propsRef.current.labelOpen) return;
      const hit = labelHits.current.find((l) => l.kind === open.kind && l.id === open.id);
      if (hit) propsRef.current.onLabelTap?.(hit.kind, hit.id, { x: hit.cx, y: hit.cy, w: hit.w, h: hit.h });
      else propsRef.current.onLabelClose?.();
    };
    const observer = new ResizeObserver(() => { fit(); relabel(); });
    observer.observe(wrap);
    if (wrap.parentElement) observer.observe(wrap.parentElement);
    return () => {
      window.cancelAnimationFrame(frame);
      window.clearTimeout(late);
      window.clearTimeout(later);
      window.removeEventListener("resize", onResize);
      observer.disconnect();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc.id, doc.rows, doc.vinesPerRow]);

  useEffect(() => {
    if (picksFieldRef.current !== doc.id) {
      picksFieldRef.current = doc.id;
      picksRef.current = { rows: new Set(), vines: new Set() };
      committedRef.current = null;
    } else if (selection !== committedRef.current) {
      picksRef.current = pruneRulerPicks(doc, picksRef.current, selection);
    }
    previewRef.current = null;
    previewModelRef.current = null;
    draw();
    // flagged is read from propsRef so a flag toggle redraws with the rest of the map props
  }, [flagged, doc, tool, showValves, showVarietals, showCounts, showMini, selection, cursor, pin, previewEdges, walk, walkDir, snake, walkTurn, walked, walkBox, boxGesture, boxLive, expandBand]);

  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const apply = () => { motionRef.current = mq.matches; };
    apply();
    mq.addEventListener("change", apply);
    return () => mq.removeEventListener("change", apply);
  }, []);

  useImperativeHandle(ref, () => ({
    fit: () => {
      const wrap = wrapRef.current;
      if (!wrap) return;
      const width = wrap.clientWidth;
      const height = wrap.clientHeight;
      if (width < 8 || height < 8) return;
      viewRef.current = fitView(width, height, propsRef.current.doc);
      fitRef.current = viewRef.current.scale;
      userAdjusted.current = false;
      fitSizeRef.current = { w: width, h: height };
      draw();
    },
    view: () => (wrapRef.current ? { ...viewRef.current, moved: userAdjusted.current } : null),
    restore: (saved) => {
      const el = wrapRef.current;
      if (!el) return;
      if (!saved) {
        viewRef.current = fitView(el.clientWidth, el.clientHeight, propsRef.current.doc);
        fitRef.current = viewRef.current.scale;
        userAdjusted.current = false;
        draw();
        return;
      }
      viewRef.current = { scale: saved.scale, x: saved.x, y: saved.y };
      userAdjusted.current = saved.moved;
      draw();
    },
    zoom: (factor: number, px?: number, py?: number) => {
      const wrap = wrapRef.current;
      if (!wrap) return;
      const view = viewRef.current;
      const cx = px ?? wrap.clientWidth / 2;
      const cy = py ?? wrap.clientHeight / 2;
      const next = clampScale(view.scale * factor, fitRef.current);
      const ratio = next / view.scale;
      viewRef.current = { scale: next, x: cx - (cx - view.x) * ratio, y: cy - (cy - view.y) * ratio };
      draw();
    },
    reveal: (cell: Cell, pad = 36) => {
      const wrap = wrapRef.current;
      if (!wrap) return;
      if (!userAdjusted.current && propsRef.current.tool !== "walk") return;
      const view = viewRef.current;
      const field = propsRef.current.doc;
      const size = BASE * view.scale;
      const fitted = fitView(wrap.clientWidth, wrap.clientHeight, field);
      if (Math.abs(view.scale - fitted.scale) < 0.02 && Math.abs(view.x - fitted.x) < 24 && Math.abs(view.y - fitted.y) < 24) return;
      const x = view.x + (cell.v - 0.5) * size;
      const y = view.y + (cell.r - 0.5) * size;
      const edge = Math.max(24, pad);
      let nx = view.x;
      let ny = view.y;
      if (x < edge) nx += edge - x;
      else if (x > wrap.clientWidth - edge) nx -= x - (wrap.clientWidth - edge);
      if (y < edge) ny += edge - y;
      else if (y > wrap.clientHeight - edge) ny -= y - (wrap.clientHeight - edge);
      if (nx === view.x && ny === view.y) return;
      viewRef.current = { ...view, x: nx, y: ny };
      draw();
    },
    frame: (cell: Cell, across: number, down: number) => frameCell(cell, across, down),
    visibleClearKeys: () => {
      const wrap = wrapRef.current;
      const props = propsRef.current;
      if (!wrap || !props.doc) return [];
      const width = wrap.clientWidth;
      const height = wrap.clientHeight;
      if (width < 2 || height < 2) return [];
      const view = viewRef.current;
      const size = BASE * view.scale;
      if (!(size > 0)) return [];
      const field = props.doc;
      const v0 = Math.max(1, Math.floor((0 - view.x) / size) + 1);
      const v1 = Math.min(field.vinesPerRow, Math.ceil((width - view.x) / size));
      const r0 = Math.max(1, Math.floor((0 - view.y) / size) + 1);
      const r1 = Math.min(field.rows, Math.ceil((height - view.y) / size));
      const lod = planVinePaint({
        rows: field.rows,
        cols: field.vinesPerRow,
        scale: view.scale,
        fit: fitRef.current,
        x: view.x,
        y: view.y,
        width,
        height,
      }).lod;
      const hits = (r: number, v: number) => {
        const x = view.x + (v - 1) * size;
        const y = view.y + (r - 1) * size;
        return x < width && x + size > 0 && y < height && y + size > 0;
      };
      if (props.selection.length > 0) {
        const onScreen = props.selection.some((key) => {
          const cell = parseCellKey(key);
          return !!cell && hits(cell.r, cell.v);
        });
        if (onScreen) return [...props.selection];
      }
      const cursor = props.cursor;
      if (lod === "near" && cursor && !props.walk && hits(cursor.r, cursor.v)) {
        return [cellKey(cursor.r, cursor.v)];
      }
      return [];
    },
  }));

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const pointers = new Map<number, { x: number; y: number }>();
    let pinch: { dist: number; scale: number; x: number; y: number; vx: number; vy: number } | null = null;
    let pinched = false;
    let gesture: {
      kind: "pan" | "draw" | "edge";
      mode: BoxGesture;
      x: number;
      y: number;
      ox: number;
      oy: number;
      cell: Cell | null;
      keys: string[];
      edgeRow?: number;
      edgeSide?: "start" | "end";
      autoPanned?: boolean;
    } | null = null;
    let anchor: {
      pointerId: number;
      mode: BoxGesture;
      cell: Cell;
      keys: string[];
      ox: number;
      oy: number;
      moved: boolean;
      zoomed: boolean;
    } | null = null;
    let resizing: {
      handle: BoxHandle;
      base: { r0: number; r1: number; v0: number; v1: number };
      id: number;
      ox: number;
      oy: number;
      x: number;
      y: number;
      grabX: number;
      grabY: number;
      moved: boolean;
      autoPanned?: boolean;
    } | null = null;
    let lastTap = 0;
    let labelDown: LabelHit | null = null;
    let labelDismiss = false;
    const labelAt = (x: number, y: number) => {
      let best: LabelHit | null = null;
      let dist = Infinity;
      for (const l of labelHits.current) {
        if (x < l.x0 || x > l.x1 || y < l.y0 || y > l.y1) continue;
        const d = Math.hypot(x - l.cx, y - l.cy);
        if (d < dist) { dist = d; best = l; }
      }
      return best;
    };
    let tapTimer = 0;
    let miniHop = false;
    // A touch pointerup is often missing, zeroed, or followed by a synthetic mouse up.
    // Touch start/end below finishes the same tap a click already takes. Pan, pinch, and box-draw stay on the pointer path.
    let touchStart: { x: number; y: number } | null = null;
    let touchEndedByPointer = false;
    let touchTapAt = 0;
    let panFrame = 0;
    let panLastTime = 0;
    let lastJump = 0;  // qa-F: time of the last reduced-motion jump

    const point = (event: PointerEvent) => {
      const rect = canvas.getBoundingClientRect();
      return { x: event.clientX - rect.left, y: event.clientY - rect.top };
    };
    const previewBox = (rect: { r0: number; r1: number; v0: number; v1: number } | null) => {
      draftRef.current = rect;
      if (!rect) propsRef.current.onBoxPreview?.(null);
      else propsRef.current.onBoxPreview?.((Math.abs(rect.r1 - rect.r0) + 1) * (Math.abs(rect.v1 - rect.v0) + 1));
      draw();
    };
    const commitDraft = () => {
      const draft = draftRef.current;
      const started = gesture;
      draftRef.current = null;
      propsRef.current.onBoxPreview?.(null);
      if (!draft || !started || started.kind !== "draw") return;
      const rectKeys = keysInRect(draft.r0, draft.r1, draft.v0, draft.v1);
      const next = applyBoxGesture(
        started.mode === "draw" || started.mode === "cut" || started.mode === "add" ? started.mode : "draw",
        started.keys,
        rectKeys,
      );
      propsRef.current.selection = next;
      propsRef.current.onSelect(next);
    };
    const cellUnder = (x: number, y: number) => cellNear(viewRef.current, x, y, propsRef.current.doc);
    const previewAnchor = (x: number, y: number) => {
      if (!anchor) return;
      const cell = cellUnder(x, y);
      previewBox({ r0: anchor.cell.r, r1: cell.r, v0: anchor.cell.v, v1: cell.v });
    };
    const applyHandleResize = (px: number, py: number) => {
      if (!resizing) return;
      const { doc: field } = propsRef.current;
      const view = viewRef.current;
      const size = Math.max(1, BASE * view.scale);
      const v = clamp(Math.round((px - resizing.grabX - view.x) / size + 0.5), 1, field.vinesPerRow);
      const r = clamp(Math.round((py - resizing.grabY - view.y) / size + 0.5), 1, field.rows);
      const next = movedRect(resizing.base, resizing.handle, { r, v });
      if (!resizing.moved) {
        resizing.moved = true;
        propsRef.current.onResizeStart?.();
      }
      const nextKeys = keysInRect(next.r0, next.r1, next.v0, next.v1);
      propsRef.current.selection = nextKeys;
      propsRef.current.onResize?.(nextKeys);
      draw();
    };
    const stopAutoPan = () => {
      if (panFrame) {
        window.cancelAnimationFrame(panFrame);
        panFrame = 0;
      }
      panLastTime = 0;
    };
    const computeAutoPanVel = (px: number, py: number, ox: number, oy: number, alreadyPanned: boolean) => {
      const wrap = wrapRef.current;
      if (!wrap) return { vx: 0, vy: 0 };
      const width = wrap.clientWidth;
      const height = wrap.clientHeight;
      const dockPad = propsRef.current.walk ? 214 : 78;
      const leftEdge = 52;
      const rightEdge = Math.max(leftEdge + 20, width - 52);
      const topEdge = 88;
      const bottomEdge = Math.max(topEdge + 20, height - dockPad - 48);
      let vx = 0;
      let vy = 0;
      if (px < leftEdge && (px < ox - 4 || alreadyPanned)) {
        const t = clamp((leftEdge - px) / leftEdge, 0, 1);
        vx = 3.5 + 10.5 * t * t;
      } else if (px > rightEdge && (px > ox + 4 || alreadyPanned)) {
        const t = clamp((px - rightEdge) / 52, 0, 1);
        vx = -(3.5 + 10.5 * t * t);
      }
      if (py < topEdge && (py < oy - 4 || alreadyPanned)) {
        const t = clamp((topEdge - py) / topEdge, 0, 1);
        vy = 3.5 + 10.5 * t * t;
      } else if (py > bottomEdge && (py > oy + 4 || alreadyPanned)) {
        const t = clamp((py - bottomEdge) / 52, 0, 1);
        vy = -(3.5 + 10.5 * t * t);
      }
      return { vx, vy };
    };
    const stepAutoPan = (now: number) => {
      panFrame = 0;
      const wrap = wrapRef.current;
      const { doc: field } = propsRef.current;
      const drawing =
        gesture &&
        gesture.kind === "draw" &&
        gesture.cell &&
        (anchor?.moved || gesture.autoPanned || Math.hypot(gesture.x - gesture.ox, gesture.y - gesture.oy) > 6);
      const draggingHandle = resizing && resizing.moved;
      if (!wrap || (!drawing && !draggingHandle)) {
        panLastTime = 0;
        return;
      }
      const px = drawing ? gesture!.x : resizing!.x;
      const py = drawing ? gesture!.y : resizing!.y;
      const ox = drawing ? gesture!.ox : resizing!.ox;
      const oy = drawing ? gesture!.oy : resizing!.oy;
      const panned = drawing ? !!gesture!.autoPanned : !!resizing!.autoPanned;
      const { vx, vy } = computeAutoPanVel(px, py, ox, oy, panned);
      if (vx === 0 && vy === 0) {
        panLastTime = 0;
        return;
      }
      const rm = reduceMotion();
      if (rm && now - lastJump < 500) { panFrame = window.requestAnimationFrame(stepAutoPan); return; }
      const dt = panLastTime ? clamp((now - panLastTime) / 16.67, 0.5, 2.5) : 1;
      panLastTime = now;
      const view = viewRef.current;
      const size = BASE * view.scale;
      const width = wrap.clientWidth;
      const height = wrap.clientHeight;
      const dockPad = propsRef.current.walk ? 214 : 78;
      const maxX = Math.max(view.x, 56 + size * 0.5);
      const minX = Math.min(view.x, width - 48 - (field.vinesPerRow + 0.5) * size);
      const maxY = Math.max(view.y, 76 + size * 0.5);
      const minY = Math.min(view.y, height - dockPad - 36 - (field.rows + 0.5) * size);
      const nx = clamp(view.x + (rm ? Math.sign(vx) * width * 0.5 : vx * dt), minX, maxX);
      const ny = clamp(view.y + (rm ? Math.sign(vy) * height * 0.5 : vy * dt), minY, maxY);
      if (nx === view.x && ny === view.y) {
        panLastTime = 0;
        return;
      }
      viewRef.current = { ...view, x: nx, y: ny };
      userAdjusted.current = true;
      if (drawing && gesture && gesture.cell) {
        gesture.autoPanned = true;
        if (anchor) anchor.moved = true;
        const cell = cellNear(viewRef.current, gesture.x, gesture.y, field);
        previewBox({ r0: gesture.cell.r, r1: cell.r, v0: gesture.cell.v, v1: cell.v });
      } else if (draggingHandle && resizing) {
        resizing.autoPanned = true;
        applyHandleResize(resizing.x, resizing.y);
      }
      if (rm) lastJump = now;
      panFrame = window.requestAnimationFrame(stepAutoPan);
    };
    const syncAutoPan = () => {
      const drawing =
        gesture &&
        gesture.kind === "draw" &&
        gesture.cell &&
        (anchor?.moved || gesture.autoPanned || Math.hypot(gesture.x - gesture.ox, gesture.y - gesture.oy) > 6);
      const draggingHandle = resizing && resizing.moved;
      if (!drawing && !draggingHandle) {
        stopAutoPan();
        return;
      }
      const px = drawing ? gesture!.x : resizing!.x;
      const py = drawing ? gesture!.y : resizing!.y;
      const ox = drawing ? gesture!.ox : resizing!.ox;
      const oy = drawing ? gesture!.oy : resizing!.oy;
      const panned = drawing ? !!gesture!.autoPanned : !!resizing!.autoPanned;
      const { vx, vy } = computeAutoPanVel(px, py, ox, oy, panned);
      if (vx === 0 && vy === 0) {
        stopAutoPan();
        return;
      }
      if (!panFrame) {
        panLastTime = performance.now();
        panFrame = window.requestAnimationFrame(stepAutoPan);
      }
    };

    const postAt = (x: number, y: number) => {
      const { doc: field, previewEdges: preview } = propsRef.current;
      const view = viewRef.current;
      const size = BASE * view.scale;
      const edges = preview ?? field.edges;
      let best: { row: number; side: "start" | "end"; d: number } | null = null;
      const slop = Math.max(22, size * 0.65);
      const rowGuess = Math.round((y - view.y) / size + 0.5);
      const rLo = Math.max(1, rowGuess - 2);
      const rHi = Math.min(field.rows, rowGuess + 2);
      for (let r = rLo; r <= rHi; r += 1) {
        const edge = edges[r - 1];
        if (!edge || edge.end < edge.start) continue;
        const cy = view.y + (r - 0.5) * size;
        const spots = [
          { side: "start" as const, slot: edge.start - 1 },
          { side: "end" as const, slot: edge.end + 1 },
        ];
        for (const spot of spots) {
          const cx = view.x + (spot.slot - 0.5) * size;
          const d = Math.hypot(x - cx, y - cy);
          if (d <= slop && (!best || d < best.d)) best = { row: r, side: spot.side, d };
        }
      }
      return best;
    };
    const moveEdge = (x: number) => {
      if (!gesture || gesture.kind !== "edge" || !gesture.edgeRow || !gesture.edgeSide) return;
      const { doc: field, previewEdges: preview, onEdgeDrag, onEdgeReject } = propsRef.current;
      if (!onEdgeDrag) return;
      const view = viewRef.current;
      const size = BASE * view.scale;
      const slot = Math.round((x - view.x) / size + 0.5);
      const vine = gesture.edgeSide === "start"
        ? Math.min(field.vinesPerRow, Math.max(1, slot + 1))
        : Math.min(field.vinesPerRow, Math.max(1, slot - 1));
      const base = preview ?? field.edges;
      const current = base[gesture.edgeRow - 1];
      if (!current) return;
      const patch = {
        start: gesture.edgeSide === "start" ? vine : current.start,
        end: gesture.edgeSide === "end" ? vine : current.end,
      };
      const check = proposeEdge(field, gesture.edgeRow, patch);
      if (!check.ok) {
        onEdgeReject?.(check.reason);
        return;
      }
      if (check.edge.start === current.start && check.edge.end === current.end) return;
      const next = base.map((edge, index) => (index === gesture!.edgeRow! - 1 ? check.edge : { ...edge }));
      onEdgeDrag(next);
    };
    type RulerDrag = { id: number; axis: RulerAxis; start: number; current: number; ox: number; oy: number; moved: boolean; add: boolean; base: string[]; basePicks: RulerPicks };
    let rulerDrag: RulerDrag | null = null;
    let hoverOn = false;
    const aimRuler = (to: number, ms: number, delay: number) => {
      const now = performance.now();
      const snap = motionRef.current;
      rulerFade.current = { a0: rulerAlpha(rulerFade.current, now), a1: to, t0: now, ms: snap ? 0 : ms, delay: snap ? 0 : delay };
      draw();
    };
    const dropRuler = () => {
      if (!rulerDrag && !previewRef.current) return;
      rulerDrag = null;
      previewRef.current = null;
      previewModelRef.current = null;
      engagedRef.current = hoverOn;
      aimRuler(hoverOn ? 1 : 0.55, 220, hoverOn ? 0 : 200);
    };
    const zonesLive = () => {
      const live = propsRef.current;
      if (!live.rulerOn) return false;
      if (live.tool !== "vine" && live.tool !== "box") return false;
      if (anchor || resizing) return false;
      if (gesture && (gesture.kind === "draw" || gesture.kind === "edge")) return false;
      return true;
    };
    const zoneOf = (x: number, y: number): RulerAxis | null => {
      const wrap = wrapRef.current;
      if (!wrap) return null;
      const bottom = wrap.clientHeight - (propsRef.current.walk ? 214 : 78) - 68;
      if (x < 44 && y < 96) return null;
      if (x >= 0 && x <= 44 && y >= 96 && y <= bottom) return "row";
      if (y >= 52 && y <= 96 && x >= 44 && x <= wrap.clientWidth) return "vine";
      return null;
    };
    const numAt = (axis: RulerAxis, x: number, y: number) => {
      const cell = cellNear(viewRef.current, x, y, propsRef.current.doc);
      return axis === "row" ? cell.r : cell.v;
    };
    const onDown = (event: PointerEvent) => {
      if ((event.target as HTMLElement | null)?.closest?.("button")) return;
      if (event.cancelable) event.preventDefault();
      if (event.isPrimary) {
        for (const id of [...pointers.keys()]) pointers.delete(id);
      }
      const p = point(event);
      pointers.set(event.pointerId, p);
      try { canvas.setPointerCapture(event.pointerId); } catch { /* pointer already gone */ }
      if (pointers.size >= 2) {
        if (rulerDrag) dropRuler();
        stopAutoPan();
        const [a, b] = [...pointers.values()];
        pinch = {
          dist: Math.max(8, Math.hypot(a.x - b.x, a.y - b.y)),
          scale: viewRef.current.scale,
          x: (a.x + b.x) / 2,
          y: (a.y + b.y) / 2,
          vx: viewRef.current.x,
          vy: viewRef.current.y,
        };
        pinched = true;
        labelDown = null;
        if (propsRef.current.labelOpen) propsRef.current.onLabelClose?.(); // qa-G: a second finger = zoom, not a tap
        if (anchor) anchor.zoomed = true;
        else draftRef.current = null;
        gesture = null;
        window.clearTimeout(tapTimer);
        if (anchor) {
          const held = pointers.get(anchor.pointerId);
          if (held) previewAnchor(held.x, held.y);
        }
        return;
      }
      if (zonesLive()) {
        const axis = zoneOf(p.x, p.y);
        if (axis) {
          const n = numAt(axis, p.x, p.y);
          const model = rulerMemoRef.current;
          const lit = axis === "row" ? model.litRowSet.has(n) : model.litVineSet.has(n);
          rulerDrag = {
            id: event.pointerId, axis, start: n, current: n, ox: p.x, oy: p.y, moved: false, add: !lit,
            base: [...propsRef.current.selection],
            basePicks: { rows: new Set(picksRef.current.rows), vines: new Set(picksRef.current.vines) },
          };
          engagedRef.current = true;
          aimRuler(1, 180, 0);
          return;
        }
      }
      const { tool: current, doc: field, selection: keys, boxGesture: mode } = propsRef.current;
      const mini = miniGeom.current;
      if (mini && p.x >= mini.x && p.y >= mini.y && p.x <= mini.x + mini.w && p.y <= mini.y + mini.h) {
        propsRef.current.onLabelClose?.();
        stopAutoPan();
        const wrap = wrapRef.current;
        if (wrap) {
          const fx = Math.max(0, Math.min(1, (p.x - mini.x - mini.pad) / Math.max(1, mini.w - mini.pad * 2)));
          const fy = Math.max(0, Math.min(1, (p.y - mini.y - mini.pad) / Math.max(1, mini.h - mini.pad * 2)));
          const view = viewRef.current;
          const cellSize = BASE * view.scale;
          viewRef.current = {
            scale: view.scale,
            x: wrap.clientWidth / 2 - fx * field.vinesPerRow * cellSize,
            y: wrap.clientHeight / 2 - fy * field.rows * cellSize,
          };
          userAdjusted.current = true;
        }
        miniHop = true;
        gesture = null;
        draftRef.current = null;
        window.clearTimeout(tapTimer);
        draw();
        return;
      }
      if (current === "edges" && propsRef.current.onEdgeDrag) {
        const hit = postAt(p.x, p.y);
        if (hit) {
          gesture = { kind: "edge", mode: "pan", x: p.x, y: p.y, ox: p.x, oy: p.y, cell: null, keys: [], edgeRow: hit.row, edgeSide: hit.side };
          return;
        }
      }
      const label = propsRef.current.onLabelTap ? labelAt(p.x, p.y) : null;
      if (label) {
        labelDown = label;
        anchor = null;
        gesture = { kind: "pan", mode: "pan", x: p.x, y: p.y, ox: p.x, oy: p.y, cell: null, keys: [] };
        return;
      }
      if (propsRef.current.labelOpen) {
        labelDismiss = true;
        propsRef.current.onLabelClose?.();
        anchor = null;
        gesture = { kind: "pan", mode: "pan", x: p.x, y: p.y, ox: p.x, oy: p.y, cell: null, keys: [] };
        return;
      }
      const cell = cellAt(viewRef.current, p.x, p.y, field) ?? ((mode === "draw" || mode === "cut" || mode === "add") ? cellNear(viewRef.current, p.x, p.y, field) : null);
      if ((mode === "draw" || mode === "cut" || mode === "add") && cell) {
        anchor = { pointerId: event.pointerId, mode, cell, keys: [...keys], ox: p.x, oy: p.y, moved: false, zoomed: false };
        gesture = { kind: "draw", mode, x: p.x, y: p.y, ox: p.x, oy: p.y, cell, keys: [...keys], autoPanned: false };
        return;
      }
      anchor = null;
      gesture = { kind: "pan", mode, x: p.x, y: p.y, ox: p.x, oy: p.y, cell, keys: [...keys] };
    };
    const onMove = (event: PointerEvent) => {
      if (event.cancelable) event.preventDefault();
      const p = point(event);
      if (event.buttons === 0) {
        const on = zonesLive() && zoneOf(p.x, p.y) != null;
        if (on !== hoverOn) {
          hoverOn = on;
          if (!rulerDrag) {
            engagedRef.current = on;
            aimRuler(on ? 1 : 0.55, on ? 180 : 220, on ? 0 : 200);
          }
        }
        return;
      }
      pointers.set(event.pointerId, p);
      if (rulerDrag && rulerDrag.id === event.pointerId && pointers.size < 2) {
        const n = numAt(rulerDrag.axis, p.x, p.y);
        rulerDrag.current = n;
        if (n !== rulerDrag.start || Math.hypot(p.x - rulerDrag.ox, p.y - rulerDrag.oy) >= 8) rulerDrag.moved = true;
        if (rulerDrag.moved) {
          const next = applyRulerPick(propsRef.current.doc, rulerDrag.base, rulerDrag.basePicks, rulerDrag.axis, rulerDrag.start, n, rulerDrag.add).keys;
          previewRef.current = next;
          previewModelRef.current = buildRuler(propsRef.current.doc, next);
        }
        draw();
        return;
      }
      if (miniHop) return;
      if (pointers.size >= 2) {
        if (rulerDrag) dropRuler();
        stopAutoPan();
        const [a, b] = [...pointers.values()];
        if (!pinch) {
          pinch = {
            dist: Math.max(8, Math.hypot(a.x - b.x, a.y - b.y)),
            scale: viewRef.current.scale,
            x: (a.x + b.x) / 2,
            y: (a.y + b.y) / 2,
            vx: viewRef.current.x,
            vy: viewRef.current.y,
          };
        }
        pinched = true;
        gesture = null;
        const dist = Math.max(8, Math.hypot(a.x - b.x, a.y - b.y));
        const next = clampScale(pinch.scale * (dist / pinch.dist), fitRef.current);
        const cx = (a.x + b.x) / 2;
        const cy = (a.y + b.y) / 2;
        const ratio = next / pinch.scale;
        viewRef.current = {
          scale: next,
          x: cx - (pinch.x - pinch.vx) * ratio,
          y: cy - (pinch.y - pinch.vy) * ratio,
        };
        userAdjusted.current = true;
        if (anchor) {
          anchor.zoomed = true;
          const held = pointers.get(anchor.pointerId);
          if (held) previewAnchor(held.x, held.y);
          else draw();
        } else {
          draftRef.current = null;
          draw();
        }
        return;
      }
      if (!gesture) return;
      if (gesture.kind === "edge") {
        moveEdge(p.x);
        gesture.x = p.x;
        gesture.y = p.y;
        return;
      }
      if (gesture.kind === "pan") {
        if (Math.hypot(p.x - gesture.ox, p.y - gesture.oy) > 8) {
          labelDown = null; // qa-G: past the tap slop it is a pan, not a label tap
          if (propsRef.current.labelOpen) propsRef.current.onLabelClose?.();
        }
        viewRef.current = {
          ...viewRef.current,
          x: viewRef.current.x + (p.x - gesture.x),
          y: viewRef.current.y + (p.y - gesture.y),
        };
        gesture.x = p.x;
        gesture.y = p.y;
        userAdjusted.current = true;
        draw();
        return;
      }
      gesture.x = p.x;
      gesture.y = p.y;
      if (gesture.kind !== "draw") return;
      if (anchor && event.pointerId === anchor.pointerId && Math.hypot(p.x - anchor.ox, p.y - anchor.oy) > 6) anchor.moved = true;
      const { doc: field } = propsRef.current;
      const cell = cellNear(viewRef.current, p.x, p.y, field);
      if (!gesture.cell) return;
      previewBox({ r0: gesture.cell.r, r1: cell.r, v0: gesture.cell.v, v1: cell.v });
      syncAutoPan();
    };
    const onUp = (event: PointerEvent) => {
      stopAutoPan();
      // A finger tap also synthesizes a mouse up. That second up was clearing the tap and zooming instead of selecting.
      if (event.pointerType !== "touch" && touchTapAt && performance.now() - touchTapAt < 700) {
        pointers.delete(event.pointerId);
        try { if (canvas.hasPointerCapture?.(event.pointerId)) canvas.releasePointerCapture(event.pointerId); } catch { /* already released */ }
        gesture = null;
        anchor = null;
        return;
      }
      if (event.pointerType === "touch" && event.type !== "pointercancel") touchEndedByPointer = true;
      let p = point(event);
      // iOS reports clientX/clientY as 0 on pointerup after setPointerCapture. A pan tap still ends where the finger went down.
      if (event.pointerType === "touch" && event.clientX === 0 && event.clientY === 0 && gesture?.kind === "pan") {
        p = { x: gesture.x, y: gesture.y };
      }
      const liftingAnchor = anchor?.pointerId === event.pointerId;
      pointers.delete(event.pointerId);
      try { if (canvas.hasPointerCapture?.(event.pointerId)) canvas.releasePointerCapture(event.pointerId); } catch { /* already released */ }
      if (rulerDrag && rulerDrag.id === event.pointerId) {
        const drag = rulerDrag;
        const cancel = event.type === "pointercancel";
        rulerDrag = null;
        engagedRef.current = false;
        gesture = null;
        anchor = null;
        if (cancel) {
          previewRef.current = null;
          previewModelRef.current = null;
          aimRuler(0.55, 220, 200);
          return;
        }
        const n = numAt(drag.axis, p.x, p.y);
        const dist = Math.hypot(p.x - drag.ox, p.y - drag.oy);
        const tap = !drag.moved && dist < 8 && n === drag.start;
        const end = tap ? drag.start : drag.current;
        const picked = applyRulerPick(propsRef.current.doc, drag.base, drag.basePicks, drag.axis, drag.start, end, drag.add);
        const next = picked.keys;
        picksRef.current = picked.picks;
        committedRef.current = next;
        previewRef.current = next;
        previewModelRef.current = buildRuler(propsRef.current.doc, next);
        hotRef.current = { axis: drag.axis, n: end };
        aimRuler(0.55, 220, 200);
        propsRef.current.onSelect(next);
        if (next.length) propsRef.current.onRulerCommit?.();
        draw();
        return;
      }
      if (liftingAnchor && anchor) {
        const end = cellUnder(p.x, p.y);
        const changed = !!end && (end.r !== anchor.cell.r || end.v !== anchor.cell.v);
        const drawn = anchor.moved || Boolean(gesture?.autoPanned) || Math.hypot(p.x - anchor.ox, p.y - anchor.oy) > 6 || (anchor.zoomed && changed);
        if (drawn && end) {
          gesture = { kind: "draw", mode: anchor.mode, x: p.x, y: p.y, ox: anchor.ox, oy: anchor.oy, cell: anchor.cell, keys: [...anchor.keys] };
          previewBox({ r0: anchor.cell.r, r1: end.r, v0: anchor.cell.v, v1: end.v });
          commitDraft();
          anchor = null;
          gesture = null;
          draftRef.current = null;
          pinch = null;
          pinched = false;
          draw();
          return;
        }
        anchor = null;
      }
      if (miniHop && pointers.size === 0) {
        miniHop = false;
        gesture = null;
        draftRef.current = null;
        return;
      }
      if (pointers.size >= 2) return;
      if (pointers.size === 1) {
        pinch = null;
        if (anchor && pointers.has(anchor.pointerId)) {
          const held = pointers.get(anchor.pointerId);
          if (held) {
            gesture = { kind: "draw", mode: anchor.mode, x: held.x, y: held.y, ox: anchor.ox, oy: anchor.oy, cell: anchor.cell, keys: [...anchor.keys] };
            previewAnchor(held.x, held.y);
          }
          return;
        }
        gesture = null;
        draftRef.current = null;
        return;
      }
      const wasPinch = pinched;
      pinch = null;
      pinched = false;
      const moved = gesture ? Math.hypot(p.x - gesture.ox, p.y - gesture.oy) : 0;
      const started = gesture;
      const tappedLabel = labelDown;
      labelDown = null;
      const dismissed = labelDismiss;
      labelDismiss = false;
      if ((tappedLabel || dismissed) && started && !wasPinch && moved <= 8) {
        window.clearTimeout(tapTimer);
        lastTap = 0;
        gesture = null;
        draftRef.current = null;
        if (tappedLabel) { openLabel.current = { kind: tappedLabel.kind, id: tappedLabel.id }; propsRef.current.onLabelTap?.(tappedLabel.kind, tappedLabel.id, { x: tappedLabel.cx, y: tappedLabel.cy, w: tappedLabel.w, h: tappedLabel.h }); }
        draw();
        return;
      }
      if (started && started.kind === "draw" && (moved > 6 || started.autoPanned)) {
        started.x = p.x;
        started.y = p.y;
        commitDraft();
        gesture = null;
        draftRef.current = null;
        draw();
        return;
      }
      draftRef.current = null;
      gesture = null;
      if (wasPinch || !started || moved > 8 || started.kind === "edge") {
        // A zeroed or jumped pointerup looks like a pan. Let touchend measure the real finger travel before dropping the tap.
        if (event.pointerType === "touch" && event.type !== "pointercancel" && started?.kind === "pan" && moved > 8 && !wasPinch) touchEndedByPointer = false;
        draw();
        return;
      }
      if (propsRef.current.boxGesture === "scatter") {
        const cell = cellAt(viewRef.current, p.x, p.y, propsRef.current.doc);
        if (cell) {
          const key = cellKey(cell.r, cell.v);
          const next = new Set(propsRef.current.selection);
          if (next.has(key)) {
            if (next.size <= 1) return;
            next.delete(key);
          } else next.add(key);
          propsRef.current.onSelect([...next]);
        }
        return;
      }
      const now = event.timeStamp;
      if (now - lastTap < 300) {
        window.clearTimeout(tapTimer);
        const view = viewRef.current;
        const next = clampScale(view.scale * 1.8, fitRef.current);
        const ratio = next / view.scale;
        viewRef.current = { scale: next, x: p.x - (p.x - view.x) * ratio, y: p.y - (p.y - view.y) * ratio };
        userAdjusted.current = true;
        lastTap = 0;
        draw();
        return;
      }
      lastTap = now;
      window.clearTimeout(tapTimer);
      if (event.pointerType === "touch") touchTapAt = performance.now();
      tapTimer = window.setTimeout(() => {
        const cell = cellAt(viewRef.current, p.x, p.y, propsRef.current.doc);
        if (!cell) {
          if (propsRef.current.tool === "vine") propsRef.current.onMiss?.();
          return;
        }
        if (propsRef.current.tool === "box" && propsRef.current.selection.length > 0) return;
        propsRef.current.onTap(cell);
      }, 240);
    };
    const blockTouch = (event: TouchEvent) => {
      if (event.cancelable) event.preventDefault();
    };
    const onTouchStart = (event: TouchEvent) => {
      blockTouch(event);
      touchEndedByPointer = false;
      if (event.touches.length !== 1) {
        touchStart = null;
        return;
      }
      const t = event.touches[0]!;
      const rect = canvas.getBoundingClientRect();
      touchStart = { x: t.clientX - rect.left, y: t.clientY - rect.top };
    };
    const scheduleTap = (at: { x: number; y: number }, timeStamp: number) => {
      const now = timeStamp;
      if (now - lastTap < 300) {
        window.clearTimeout(tapTimer);
        const view = viewRef.current;
        const next = clampScale(view.scale * 1.8, fitRef.current);
        const ratio = next / view.scale;
        viewRef.current = { scale: next, x: at.x - (at.x - view.x) * ratio, y: at.y - (at.y - view.y) * ratio };
        userAdjusted.current = true;
        lastTap = 0;
        draw();
        return;
      }
      lastTap = now;
      window.clearTimeout(tapTimer);
      touchTapAt = performance.now();
      tapTimer = window.setTimeout(() => {
        const cell = cellAt(viewRef.current, at.x, at.y, propsRef.current.doc);
        if (!cell) {
          if (propsRef.current.tool === "vine") propsRef.current.onMiss?.();
          return;
        }
        if (propsRef.current.tool === "box" && propsRef.current.selection.length > 0) return;
        propsRef.current.onTap(cell);
      }, 240);
    };
    // Pointerup often never arrives for a finger tap (or arrives at 0,0 and is thrown out as a pan).
    // touchend carries the real point. Skip when the pointer path already ended the gesture, and never take over a pinch or a box drag.
    const onTouchEnd = (event: TouchEvent) => {
      if (event.cancelable) event.preventDefault();
      const start = touchStart;
      touchStart = null;
      if (touchEndedByPointer || !start || event.touches.length > 0 || pinched) return;
      if (gesture && gesture.kind !== "pan") return;
      const t = event.changedTouches[0];
      if (!t) return;
      const rect = canvas.getBoundingClientRect();
      const p = { x: t.clientX - rect.left, y: t.clientY - rect.top };
      const moved = Math.hypot(p.x - start.x, p.y - start.y);
      gesture = null;
      anchor = null;
      draftRef.current = null;
      pointers.clear();
      if (moved > 8) {
        draw();
        return;
      }
      scheduleTap(p, event.timeStamp);
    };
    const onCancel = (event: PointerEvent) => {
      // A touch cancel is not a click. Leave the tap to touchend so a zeroed cancel point cannot swallow it.
      // Mouse, pinch, and box-draw still finish through the pointer path.
      if (event.pointerType === "touch" && !pinched && (!gesture || gesture.kind === "pan")) {
        pointers.delete(event.pointerId);
        try { if (canvas.hasPointerCapture?.(event.pointerId)) canvas.releasePointerCapture(event.pointerId); } catch { /* already released */ }
        return;
      }
      onUp(event);
    };
    canvas.addEventListener("pointerdown", onDown);
    canvas.addEventListener("pointermove", onMove);
    canvas.addEventListener("pointerup", onUp);
    canvas.addEventListener("pointercancel", onCancel);
    canvas.addEventListener("touchstart", onTouchStart, { passive: false });
    canvas.addEventListener("touchmove", blockTouch, { passive: false });
    canvas.addEventListener("touchend", onTouchEnd, { passive: false });
    canvas.addEventListener("touchcancel", onTouchEnd, { passive: false });
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const rect = canvas.getBoundingClientRect();
      const px = event.clientX - rect.left;
      const py = event.clientY - rect.top;
      const view = viewRef.current;
      const factor = event.deltaY > 0 ? 0.9 : 1.1;
      const next = clampScale(view.scale * factor, fitRef.current);
      const ratio = next / view.scale;
      viewRef.current = { scale: next, x: px - (px - view.x) * ratio, y: py - (py - view.y) * ratio };
      userAdjusted.current = true;
      draw();
    };
    canvas.addEventListener("wheel", onWheel, { passive: false });
    const onHandleDown = (event: PointerEvent) => {
      const btn = (event.target as HTMLElement).closest?.("button[data-handle]");
      if (!btn) return;
      event.preventDefault();
      event.stopPropagation();
      const handle = btn.getAttribute("data-handle") as BoxHandle | null;
      const live = propsRef.current;
      if (!handle || !live.boxLive) return;
      const base = boundingRect(live.selection);
      if (!base || !isRectSelection(live.selection)) return;
      const p = point(event);
      const view = viewRef.current;
      const size = Math.max(1, BASE * view.scale);
      const edgeV = handle.includes("w") ? base.v0 : handle.includes("e") ? base.v1 : (base.v0 + base.v1) / 2;
      const edgeR = handle.includes("n") ? base.r0 : handle.includes("s") ? base.r1 : (base.r0 + base.r1) / 2;
      const grabX = p.x - (view.x + (edgeV - 0.5) * size);
      const grabY = p.y - (view.y + (edgeR - 0.5) * size);
      try { (btn as HTMLElement).setPointerCapture?.(event.pointerId); } catch { /* pointer already gone */ }
      resizing = { handle, base, id: event.pointerId, ox: p.x, oy: p.y, x: p.x, y: p.y, grabX, grabY, moved: false, autoPanned: false };
    };
    const onHandleMove = (event: PointerEvent) => {
      if (!resizing || resizing.id !== event.pointerId) return;
      if (event.cancelable) event.preventDefault();
      const p = point(event);
      resizing.x = p.x;
      resizing.y = p.y;
      if (!resizing.moved && Math.hypot(p.x - resizing.ox, p.y - resizing.oy) < 3) return;
      applyHandleResize(p.x, p.y);
      syncAutoPan();
    };
    const onHandleUp = (event: PointerEvent) => {
      if (!resizing || resizing.id !== event.pointerId) return;
      stopAutoPan();
      resizing = null;
    };
    const handles = handlesRef.current;
    handles?.addEventListener("touchstart", blockTouch, { passive: false });
    handles?.addEventListener("touchmove", blockTouch, { passive: false });
    handles?.addEventListener("pointerdown", onHandleDown);
    window.addEventListener("pointermove", onHandleMove);
    window.addEventListener("pointerup", onHandleUp);
    window.addEventListener("pointercancel", onHandleUp);
    return () => {
      stopAutoPan();
      if (animRef.current) cancelAnimationFrame(animRef.current);
      window.clearTimeout(tapTimer);
      canvas.removeEventListener("pointerdown", onDown);
      canvas.removeEventListener("pointermove", onMove);
      canvas.removeEventListener("pointerup", onUp);
      canvas.removeEventListener("pointercancel", onCancel);
      canvas.removeEventListener("touchstart", onTouchStart);
      canvas.removeEventListener("touchmove", blockTouch);
      canvas.removeEventListener("touchend", onTouchEnd);
      canvas.removeEventListener("touchcancel", onTouchEnd);
      canvas.removeEventListener("wheel", onWheel);
      handles?.removeEventListener("touchstart", blockTouch);
      handles?.removeEventListener("touchmove", blockTouch);
      handles?.removeEventListener("pointerdown", onHandleDown);
      window.removeEventListener("pointermove", onHandleMove);
      window.removeEventListener("pointerup", onHandleUp);
      window.removeEventListener("pointercancel", onHandleUp);
    };
  }, [doc.id]);

  return (
    <div ref={wrapRef} className="map-stage">
      <canvas ref={canvasRef} aria-hidden="true" />
      <div ref={chipRef} className="map-boxchip" style={{ display: "none" }} hidden />
      <div ref={handlesRef} className="map-handles" style={{ display: "none" }}>
        <button type="button" data-handle="nw" className="map-handle is-nw" aria-label="Resize top-left corner" />
        <button type="button" data-handle="n" className="map-handle is-n" aria-label="Resize top edge" />
        <button type="button" data-handle="ne" className="map-handle is-ne" aria-label="Resize top-right corner" />
        <button type="button" data-handle="e" className="map-handle is-e" aria-label="Resize right edge" />
        <button type="button" data-handle="se" className="map-handle is-se" aria-label="Resize bottom-right corner" />
        <button type="button" data-handle="s" className="map-handle is-s" aria-label="Resize bottom edge" />
        <button type="button" data-handle="sw" className="map-handle is-sw" aria-label="Resize bottom-left corner" />
        <button type="button" data-handle="w" className="map-handle is-w" aria-label="Resize left edge" />
      </div>
    </div>
  );
}

function XMark() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
      <path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}
