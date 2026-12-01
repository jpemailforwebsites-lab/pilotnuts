import { cellIndex, inField, parseCellKey } from "./math.ts";
import type { Edge, FieldDoc } from "./types.ts";

export type Pt = { x: number; y: number };
export type Cell = { r: number; v: number };

/**
 * Cells that belong to a valve or varietal outline: assigned to it, inside the
 * row edges, any vine state except black. Empty spots count. Black cells and
 * anything outside the posts stay outside.
 */
export function assignedCells(doc: FieldDoc, kind: "valve" | "varietal", id: string, edges: Edge[] = doc.edges): Cell[] {
  if (!id) return [];
  const ids = kind === "valve" ? doc.valveIds : doc.varietalIds;
  const cells: Cell[] = [];
  for (let r = 1; r <= doc.rows; r += 1) {
    const edge = edges[r - 1];
    if (!edge || edge.end < edge.start) continue;
    for (let v = edge.start; v <= edge.end; v += 1) {
      if (!inField(edge, v)) continue;
      const index = cellIndex(doc.vinesPerRow, r, v);
      if ((ids[index] ?? "") !== id) continue;
      const state = doc.states[index] ?? "vacant";
      if (state === "black") continue;
      cells.push({ r, v });
    }
  }
  return cells;
}

/** Same filter, starting from map keys (a drawn box or a saved area). */
export function cellsFromKeys(doc: FieldDoc, keys: Iterable<string>, edges: Edge[] = doc.edges): Cell[] {
  const cells: Cell[] = [];
  for (const key of keys) {
    const cell = parseCellKey(key);
    if (!cell) continue;
    if (cell.r < 1 || cell.v < 1 || cell.r > doc.rows || cell.v > doc.vinesPerRow) continue;
    const edge = edges[cell.r - 1];
    if (!edge || !inField(edge, cell.v)) continue;
    const state = doc.states[cellIndex(doc.vinesPerRow, cell.r, cell.v)] ?? "vacant";
    if (state === "black") continue;
    cells.push(cell);
  }
  return cells;
}

function parseGrid(key: string): Pt {
  const [x, y] = key.split(",");
  return { x: Number(x), y: Number(y) };
}

/**
 * One closed polyline per connected boundary. Holes are their own loops.
 * Points sit on the cell edge, halfway between vine centres. Collinear runs
 * collapse to a single segment. Interior stays on the right.
 */
export function traceContours(cells: Cell[]): Pt[][] {
  if (cells.length === 0) return [];
  const set = new Set(cells.map((cell) => `${cell.r}:${cell.v}`));
  const outgoing = new Map<string, number[]>();
  const add = (x: number, y: number, dir: number) => {
    const key = `${x},${y}`;
    const list = outgoing.get(key);
    if (list) {
      if (!list.includes(dir)) list.push(dir);
    } else outgoing.set(key, [dir]);
  };
  for (const cell of cells) {
    const x0 = cell.v - 1;
    const y0 = cell.r - 1;
    if (!set.has(`${cell.r - 1}:${cell.v}`)) add(x0, y0, 0);
    if (!set.has(`${cell.r}:${cell.v + 1}`)) add(x0 + 1, y0, 1);
    if (!set.has(`${cell.r + 1}:${cell.v}`)) add(x0 + 1, y0 + 1, 2);
    if (!set.has(`${cell.r}:${cell.v - 1}`)) add(x0, y0 + 1, 3);
  }
  const step = [[1, 0], [0, 1], [-1, 0], [0, -1]];
  const used = new Set<string>();
  const loops: Pt[][] = [];
  for (const [key, dirs] of outgoing) {
    for (const startDir of dirs) {
      if (used.has(`${key}:${startDir}`)) continue;
      const start = parseGrid(key);
      const loop: Pt[] = [start];
      let x = start.x;
      let y = start.y;
      let dir = startDir;
      let closed = false;
      for (let guard = 0; guard < 200000; guard += 1) {
        const mark = `${x},${y}:${dir}`;
        if (used.has(mark)) break;
        used.add(mark);
        x += step[dir][0];
        y += step[dir][1];
        if (x === start.x && y === start.y) {
          closed = true;
          break;
        }
        loop.push({ x, y });
        const options = outgoing.get(`${x},${y}`);
        if (!options) break;
        let next = -1;
        for (const rel of [1, 0, 3, 2]) {
          const nd = (dir + rel) & 3;
          if (options.includes(nd) && !used.has(`${x},${y}:${nd}`)) {
            next = nd;
            break;
          }
        }
        if (next < 0) break;
        dir = next;
      }
      if (closed && loop.length >= 4) loops.push(simplifyLoop(loop));
    }
  }
  return loops;
}

function simplifyLoop(pts: Pt[]): Pt[] {
  const out: Pt[] = [];
  for (let i = 0; i < pts.length; i += 1) {
    const prev = pts[(i - 1 + pts.length) % pts.length];
    const cur = pts[i];
    const next = pts[(i + 1) % pts.length];
    const dx1 = cur.x - prev.x;
    const dy1 = cur.y - prev.y;
    const dx2 = next.x - cur.x;
    const dy2 = next.y - cur.y;
    if (dx1 * dy2 === dy1 * dx2 && dx1 * dx2 + dy1 * dy2 > 0) continue;
    out.push(cur);
  }
  return out.length >= 4 ? out : pts;
}

/** Inward normal. Contours keep the area on the right (screen y grows downward). */
function inwardNorm(a: Pt, b: Pt): Pt {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy) || 1;
  return { x: -dy / len, y: dx / len };
}

/** Pull a closed contour `pad` units into its own area so shared edges sit side by side. */
export function insetLoop(pts: Pt[], pad: number): Pt[] {
  if (pad === 0 || pts.length < 3) return pts;
  const out: Pt[] = [];
  for (let i = 0; i < pts.length; i += 1) {
    const prev = pts[(i - 1 + pts.length) % pts.length];
    const cur = pts[i];
    const next = pts[(i + 1) % pts.length];
    const n1 = inwardNorm(prev, cur);
    const n2 = inwardNorm(cur, next);
    let denom = 1 + n1.x * n2.x + n1.y * n2.y;
    if (Math.abs(denom) < 0.25) denom = denom < 0 ? -0.25 : 0.25;
    const m = pad / denom;
    out.push({ x: cur.x + (n1.x + n2.x) * m, y: cur.y + (n1.y + n2.y) * m });
  }
  return out;
}
