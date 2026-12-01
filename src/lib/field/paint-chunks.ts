import { compactPaintOp } from "./ops.ts";
import type { Op } from "./types.ts";

/** Wire paints stay at the tick's existing per-batch cell budget. */
export const PAINT_CHUNK = 1200;

type PaintOp = Extract<Op, { type: "paint" }>;

export function paintNeedsChunk(op: Op): boolean {
  return op.type === "paint" && op.cells.length > PAINT_CHUNK;
}

export function paintChunkId(opId: string, index: number, total: number): string {
  return `${opId}:${index}/${total}`;
}

export function paintChunkIds(op: PaintOp): string[] {
  const total = Math.ceil(op.cells.length / PAINT_CHUNK);
  const ids: string[] = [];
  for (let index = 0; index < total; index += 1) ids.push(paintChunkId(op.id, index, total));
  return ids;
}

function orderedCells(op: PaintOp): PaintOp["cells"] {
  return op.cells
    .map((cell, index) => ({ cell, index }))
    .sort((a, b) => a.cell.r - b.cell.r || a.cell.v - b.cell.v || a.index - b.index)
    .map((item) => item.cell);
}

function shareUniformBefore(op: PaintOp): PaintOp {
  const counts = new Map<string, number>();
  for (const cell of op.cells) {
    const key = cell.before ?? "";
    if (!key) continue;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  let before = "";
  let best = 0;
  for (const [key, n] of counts) {
    if (n > best) {
      before = key;
      best = n;
    }
  }
  if (!before || best < 2) return op;
  return {
    ...op,
    before: before as PaintOp["before"],
    cells: op.cells.map((cell) => {
      const next: PaintOp["cells"][number] = { r: cell.r, v: cell.v };
      if (cell.before && cell.before !== before) next.before = cell.before;
      if (cell.state) next.state = cell.state;
      if (cell.plantedOn) next.plantedOn = cell.plantedOn;
      if (cell.keepPlanted) next.keepPlanted = true;
      return next;
    }),
  };
}

/** Remaining row-major wire chunks. Already-acked chunk ids are left out. */
export function paintWireChunks(op: PaintOp): PaintOp[] {
  const cells = orderedCells(op);
  const total = Math.ceil(cells.length / PAINT_CHUNK);
  if (total < 2) return [];
  const acked = new Set(op.ackedChunks ?? []);
  const parentClient = op.clientId || op.id;
  const chunks: PaintOp[] = [];
  for (let index = 0; index < total; index += 1) {
    const id = paintChunkId(op.id, index, total);
    if (acked.has(id)) continue;
    const chunk: PaintOp = {
      ...op,
      id,
      clientId: `${parentClient}:${index}/${total}`,
      cells: cells.slice(index * PAINT_CHUNK, (index + 1) * PAINT_CHUNK),
    };
    delete chunk.ackedChunks;
    chunks.push(shareUniformBefore(compactPaintOp(chunk)));
  }
  return chunks;
}

export function nextPaintChunk(op: PaintOp): PaintOp | null {
  return paintWireChunks(op)[0] ?? null;
}

/** A paint whose every chunk is already acked is finished. The cells stay as they were. */
export function sweepFinishedChunks(ops: readonly Op[]): Op[] {
  let changed = false;
  const next = ops.filter((op) => {
    if (op.type !== "paint" || !paintNeedsChunk(op)) return true;
    const acked = new Set(op.ackedChunks ?? []);
    const done = paintChunkIds(op).every((id) => acked.has(id));
    if (done) changed = true;
    return !done;
  });
  return changed ? next : (ops as Op[]);
}

/**
 * Remember chunk ids the server applied or rejected.
 * The queued paint leaves only when every chunk is done.
 */
export function foldChunkAcks(ops: readonly Op[], appliedIds: readonly string[], rejectedIds: readonly string[]): Op[] {
  const done = new Set<string>();
  for (const id of appliedIds) if (id) done.add(id);
  for (const id of rejectedIds) if (id) done.add(id);
  if (done.size === 0) return ops.slice();
  const next: Op[] = [];
  for (const op of ops) {
    if (op.type !== "paint" || !paintNeedsChunk(op)) {
      next.push(op);
      continue;
    }
    const ids = paintChunkIds(op);
    const acked = new Set(op.ackedChunks ?? []);
    let changed = false;
    for (const id of ids) {
      if (!done.has(id) || acked.has(id)) continue;
      acked.add(id);
      changed = true;
    }
    if (ids.every((id) => acked.has(id))) continue;
    next.push(changed ? { ...op, ackedChunks: ids.filter((id) => acked.has(id)) } : op);
  }
  return next;
}

/** True when this id or its clientId is already an applied row. A duplicate paint chunk is not written again. */
export function appliedOpRepeat(
  existing: readonly { op_id: string; status: string }[],
  opId: string,
  clientId: string,
  labor: boolean,
): boolean {
  const exact = existing.find((row) => row.op_id === opId);
  const prior = exact ?? existing[0];
  return prior?.status === "applied" && (!!exact || !labor);
}

/** FX-12: an applied_ops row only counts for its own field. A same-id op for another field is a new op. */
export function opRowsForField<T extends { field_id: string }>(rows: readonly T[], fieldId: string): T[] {
  return rows.filter((row) => row.field_id === fieldId);
}

export type HistoryChunkRow = {
  op_id: string;
  summary: string;
  status?: string;
};

function chunkRef(opId: string): { prefix: string } | null {
  const match = /^(.*):(\d+)\/(\d+)$/.exec(opId);
  if (!match?.[1]) return null;
  const index = Number(match[2]);
  const total = Number(match[3]);
  if (!Number.isInteger(index) || !Number.isInteger(total) || total < 2 || index < 0 || index >= total) return null;
  return { prefix: match[1] };
}

function paintedCount(summary: string): number | null {
  const match = /^Painted ([\d,]+) (?:vine|vines)$/.exec(summary.trim());
  if (!match) return null;
  const n = Number(match[1].replace(/,/g, ""));
  return Number.isFinite(n) ? n : null;
}

function vineLine(n: number): string {
  const text = Math.max(0, Math.floor(n)).toLocaleString("en-US");
  return `Painted ${text} ${n === 1 ? "vine" : "vines"}`;
}

/** One line per chunked paint. Other rows stay in order for the 60s grouping. */
export function collapsePaintChunks<T extends HistoryChunkRow>(rows: readonly T[]): T[] {
  const sums = new Map<string, number>();
  for (const row of rows) {
    const part = chunkRef(row.op_id);
    if (!part) continue;
    sums.set(part.prefix, (sums.get(part.prefix) ?? 0) + (paintedCount(row.summary) ?? 0));
  }
  const seen = new Set<string>();
  const out: T[] = [];
  for (const row of rows) {
    const part = chunkRef(row.op_id);
    if (!part) {
      out.push(row);
      continue;
    }
    if (seen.has(part.prefix)) continue;
    seen.add(part.prefix);
    out.push({ ...row, op_id: part.prefix, summary: vineLine(sums.get(part.prefix) ?? 0) });
  }
  return out;
}
