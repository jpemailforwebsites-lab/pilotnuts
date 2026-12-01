import { cellIndex } from "./math.ts";
import type { FieldDoc } from "./types.ts";

/** Rows that already belong to a varietal. One varietal per row. */
export function occupiedRows(doc: FieldDoc, exceptId = ""): Set<number> {
  const rows = new Set<number>();
  const ids = doc.varietalIds;
  for (let r = 1; r <= doc.rows; r += 1) {
    for (let v = 1; v <= doc.vinesPerRow; v += 1) {
      const id = ids[cellIndex(doc.vinesPerRow, r, v)] ?? "";
      if (id && id !== exceptId) {
        rows.add(r);
        break;
      }
    }
  }
  return rows;
}

export function rowRangeClash(doc: FieldDoc, from: number, to: number, exceptId = ""): string | null {
  if (!Number.isInteger(from) || !Number.isInteger(to) || from < 1 || to > doc.rows || from > to) {
    return `Rows are whole numbers from 1 to ${doc.rows}, low then high.`;
  }
  const taken = occupiedRows(doc, exceptId);
  for (let r = from; r <= to; r += 1) {
    if (taken.has(r)) return `Rows ${from}–${to} overlap another varietal. Each varietal needs its own rows.`;
  }
  return null;
}

/** Rows touched by a drawn box. Rejects a row another varietal already owns. */
export function rowsClash(doc: FieldDoc, rows: readonly number[], exceptId = ""): string | null {
  const taken = occupiedRows(doc, exceptId);
  for (const row of rows) {
    if (taken.has(row)) return `Row ${row} already belongs to another varietal.`;
  }
  return null;
}

export function cellsForRows(doc: FieldDoc, from: number, to: number): { r: number; v: number; before: string }[] {
  const cells: { r: number; v: number; before: string }[] = [];
  for (let r = from; r <= to; r += 1) {
    const edge = doc.edges[r - 1];
    const start = edge && edge.end >= edge.start ? edge.start : 1;
    const end = edge && edge.end >= edge.start ? edge.end : doc.vinesPerRow;
    for (let v = start; v <= end; v += 1) {
      const index = cellIndex(doc.vinesPerRow, r, v);
      cells.push({ r, v, before: doc.varietalIds[index] ?? "" });
    }
  }
  return cells;
}

/** First open run of rows, so a new varietal can start without covering another. */
export function firstOpenRun(doc: FieldDoc, exceptId = ""): { from: number; to: number } | null {
  const taken = occupiedRows(doc, exceptId);
  let from = 0;
  for (let r = 1; r <= doc.rows + 1; r += 1) {
    const open = r <= doc.rows && !taken.has(r);
    if (open && !from) from = r;
    if (!open && from) return { from, to: r - 1 };
  }
  return null;
}

/** Rows this varietal already sits on. Empty when it has no vines. */
export function varietalRowSpan(doc: FieldDoc, id: string): { from: number; to: number } | null {
  let from = 0;
  let to = 0;
  for (let r = 1; r <= doc.rows; r += 1) {
    for (let v = 1; v <= doc.vinesPerRow; v += 1) {
      if ((doc.varietalIds[cellIndex(doc.vinesPerRow, r, v)] ?? "") !== id) continue;
      if (!from) from = r;
      to = r;
      break;
    }
  }
  return from ? { from, to } : null;
}
