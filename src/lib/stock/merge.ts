/**
 * Stock records merge by id. A stale copy cannot drop a row another tab or
 * device already stored. The same id counts once. A newer updatedAt wins.
 */
import type { Lot, Movement } from "./ledger.ts";
import { LEDGER_STORAGE_KEY, notifyStockLedger, readStoredLedger, writeStoredLedger } from "./ledger.ts";
import type { StockBottle } from "../field/stock.ts";

export const LOTS_STORAGE_KEY = "fieldview.stock.lots.v1";
export const BOTTLES_STORAGE_KEY = "fieldview.stock.bottles.v1";

export type StockKind = "movement" | "lot" | "bottle";

export type StockRecord = {
  id: string;
  kind: StockKind;
  updatedAt: string;
  deletedAt: string | null;
  body: any;
};

export type StockBook = {
  movements: Movement[];
  lots: Lot[];
  bottles: StockBottle[];
};

export type StockConflict = {
  id: string;
  kind: StockKind;
  kept: unknown;
  other: unknown;
};

function timeOf(value: string | undefined): number | null {
  if (!value) return null;
  const n = Date.parse(value);
  return Number.isFinite(n) ? n : null;
}

function stable(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stable).join(",")}]`;
  if (value && typeof value === "object") {
    const record = value as Record<string, unknown>;
    return `{${Object.keys(record).sort().map((key) => `${JSON.stringify(key)}:${stable(record[key])}`).join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}

function normalizeStockBody(value: unknown): unknown {
  if (!value || typeof value !== "object" || Array.isArray(value)) return value;
  const copy = { ...(value as Record<string, unknown>) };
  delete copy.updatedAt;
  // null and missing optional fields are the same. At least deletedAt.
  if (copy.deletedAt == null) delete copy.deletedAt;
  return copy;
}

/** True when two stock rows are the same record aside from updatedAt.
 *  Null and missing optional fields (deletedAt) count as the same.
 *  Key order does not matter (stable sorts keys). */
export function sameStockBody(a: unknown, b: unknown): boolean {
  return stable(normalizeStockBody(a)) === stable(normalizeStockBody(b));
}

export function unionById<T extends { id: string; updatedAt?: string }>(
  stored: readonly T[],
  incoming: readonly T[],
): { rows: T[]; conflicts: { id: string; kept: T; other: T }[] } {
  const map = new Map<string, T>();
  const conflicts: { id: string; kept: T; other: T }[] = [];
  for (const row of stored) {
    if (row?.id) map.set(row.id, row);
  }
  for (const row of incoming) {
    if (!row?.id) continue;
    const prior = map.get(row.id);
    if (!prior) {
      map.set(row.id, row);
      continue;
    }
    if (stable(prior) === stable(row)) continue;
    if (sameStockBody(prior, row)) {
      const a = timeOf(prior.updatedAt);
      const b = timeOf(row.updatedAt);
      if (b != null && (a == null || b > a)) map.set(row.id, row);
      continue;
    }
    const a = timeOf(prior.updatedAt);
    const b = timeOf(row.updatedAt);
    if (b != null && (a == null || b > a)) {
      map.set(row.id, row);
      continue;
    }
    if (a != null && (b == null || a > b)) continue;
    conflicts.push({ id: row.id, kept: prior, other: row });
  }
  return { rows: [...map.values()], conflicts };
}

export function unionMovements(stored: readonly Movement[], incoming: readonly Movement[]) {
  return unionById(stored, incoming);
}

function notifyLedger() {
  notifyStockLedger(LEDGER_STORAGE_KEY);
}

function readJson<T>(key: string, fallback: T): T {
  if (typeof localStorage === "undefined") return fallback;
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeJson(key: string, value: unknown) {
  try {
    if (typeof localStorage === "undefined") return;
    localStorage.setItem(key, JSON.stringify(value));
  } catch { /* private mode keeps the rows in memory */ }
}

/** Re-read storage and union by id, then write. A stale in-memory array cannot drop a row. */
export function commitStoredLedger(incoming: readonly Movement[]): { rows: Movement[]; conflicts: { id: string; kept: Movement; other: Movement }[] } {
  const first = unionMovements(readStoredLedger(), incoming);
  const second = unionMovements(readStoredLedger(), first.rows);
  const rows = second.rows;
  if (stable(readStoredLedger()) !== stable(rows)) {
    writeStoredLedger(rows);
    notifyLedger();
  }
  return { rows, conflicts: [...first.conflicts, ...second.conflicts] };
}

/** Re-read the stored ledger and union by id. Never writes a stale in-memory copy over another tab. */
export function appendStoredLedger(extra: readonly Movement[]): { rows: Movement[]; conflicts: { id: string; kept: Movement; other: Movement }[] } {
  if (extra.length === 0) return { rows: readStoredLedger(), conflicts: [] };
  const now = new Date().toISOString();
  const incoming = extra.map((row) => ({ ...row, updatedAt: row.updatedAt || now }));
  return commitStoredLedger(incoming);
}

export function readStoredLots(): Lot[] {
  const rows = readJson<Lot[]>(LOTS_STORAGE_KEY, []);
  return Array.isArray(rows) ? rows : [];
}

export function commitStoredLots(incoming: readonly Lot[]): { rows: Lot[]; conflicts: { id: string; kept: Lot; other: Lot }[] } {
  const first = unionById(readStoredLots(), incoming);
  const second = unionById(readStoredLots(), first.rows);
  const rows = second.rows;
  if (stable(readStoredLots()) !== stable(rows)) {
    writeJson(LOTS_STORAGE_KEY, rows);
    notifyStockLedger(LOTS_STORAGE_KEY);
  }
  return { rows, conflicts: [...first.conflicts, ...second.conflicts] };
}

export function appendStoredLots(extra: readonly Lot[]): Lot[] {
  if (extra.length === 0) return readStoredLots();
  const now = new Date().toISOString();
  const incoming = extra.map((row) => ({ ...row, updatedAt: row.updatedAt || now }));
  return commitStoredLots(incoming).rows;
}

export function readStoredBottles(): StockBottle[] {
  const rows = readJson<StockBottle[]>(BOTTLES_STORAGE_KEY, []);
  return Array.isArray(rows) ? rows : [];
}

export function commitStoredBottles(incoming: readonly StockBottle[]): { rows: StockBottle[]; conflicts: { id: string; kept: StockBottle; other: StockBottle }[] } {
  const first = unionById(readStoredBottles(), incoming);
  const second = unionById(readStoredBottles(), first.rows);
  const rows = second.rows;
  if (stable(readStoredBottles()) !== stable(rows)) {
    writeJson(BOTTLES_STORAGE_KEY, rows);
    notifyStockLedger(BOTTLES_STORAGE_KEY);
  }
  return { rows, conflicts: [...first.conflicts, ...second.conflicts] };
}

function stampOf(row: { updatedAt?: string; date?: string; receivedDate?: string }): string {
  if (row.updatedAt) return row.updatedAt;
  if (row.date) return `${row.date}T00:00:00.000Z`;
  if (row.receivedDate) return `${row.receivedDate}T00:00:00.000Z`;
  return "1970-01-01T00:00:00.000Z";
}

export function recordsFromBook(book: StockBook): StockRecord[] {
  const movements: StockRecord[] = book.movements.filter((row) => row.id).map((row) => ({
    id: row.id,
    kind: "movement",
    updatedAt: stampOf(row),
    deletedAt: row.deletedAt ?? null,
    body: { ...row, updatedAt: row.updatedAt || stampOf(row) },
  }));
  const lots: StockRecord[] = book.lots.filter((row) => row.id).map((row) => ({
    id: row.id,
    kind: "lot",
    updatedAt: stampOf(row as Lot & { updatedAt?: string }),
    deletedAt: null,
    body: row,
  }));
  const bottles: StockRecord[] = book.bottles.filter((row) => row.id).map((row) => ({
    id: row.id,
    kind: "bottle",
    updatedAt: row.updatedAt || "1970-01-01T00:00:00.000Z",
    deletedAt: (row as { deletedAt?: string | null }).deletedAt ?? null,
    body: row,
  }));
  return [...movements, ...lots, ...bottles];
}

export function bookFromRecords(records: readonly StockRecord[]): StockBook {
  const movements: Movement[] = [];
  const lots: Lot[] = [];
  const bottles: StockBottle[] = [];
  for (const record of records) {
    if (!record) continue;
    let body = record.body;
    if (typeof body === "string") {
      try { body = JSON.parse(body) as unknown; } catch { body = null; }
    }
    if (!body || typeof body !== "object") continue;
    if (record.kind === "movement") movements.push(body as Movement);
    else if (record.kind === "lot") lots.push(body as Lot);
    else if (record.kind === "bottle") {
      const bottle = body as StockBottle;
      bottles.push({ ...bottle, deletedAt: record.deletedAt ?? (bottle as { deletedAt?: string | null }).deletedAt ?? null });
    }
  }
  return { movements, lots, bottles };
}

export function mergeBooks(local: StockBook, remote: StockBook): { book: StockBook; conflicts: StockConflict[] } {
  const movements = unionMovements(local.movements, remote.movements);
  const lots = unionById(local.lots, remote.lots);
  const bottles = unionById(local.bottles, remote.bottles);
  return {
    book: { movements: movements.rows, lots: lots.rows, bottles: bottles.rows },
    conflicts: [
      ...movements.conflicts.map((row) => ({ id: row.id, kind: "movement" as const, kept: row.kept, other: row.other })),
      ...lots.conflicts.map((row) => ({ id: row.id, kind: "lot" as const, kept: row.kept, other: row.other })),
      ...bottles.conflicts.map((row) => ({ id: row.id, kind: "bottle" as const, kept: row.kept, other: row.other })),
    ],
  };
}

/** Upload each book in order onto the server copy. Repeat uploads of the same ids are no-ops. */
export function syncStockBooks(server: StockBook, uploads: readonly StockBook[]): { server: StockBook; conflicts: number } {
  let current = server;
  let conflicts = 0;
  for (const upload of uploads) {
    const merged = mergeBooks(current, upload);
    current = merged.book;
    conflicts += merged.conflicts.length;
  }
  return { server: current, conflicts };
}

export function emptyStockBook(): StockBook {
  return { movements: [], lots: [], bottles: [] };
}

/** QF-9: drop stored outbox conflicts whose two sides are identical after normalize.
 *  Applies to stock- and any other collection that now compares equal under sameStockBody.
 *  Writes the trimmed list back. One-time flag. Does not touch farm stock records. */
export function sweepIdenticalPayloadConflicts(flag = "farm.outbox.conflicts.qf9"): number {
  if (typeof localStorage === "undefined") return 0;
  const key = "farm.outbox.conflicts.v1";
  try {
    if (localStorage.getItem(flag) === "1") return 0;
    let rows: { collection?: string; local?: { value?: unknown }; remote?: { value?: unknown } }[] = [];
    try {
      const raw = JSON.parse(localStorage.getItem(key) || "[]") as unknown;
      rows = Array.isArray(raw) ? raw as typeof rows : [];
    } catch {
      localStorage.setItem(flag, "1");
      return 0;
    }
    const next = rows.filter((row) => {
      if (!row || typeof row !== "object") return true;
      const localVal = row.local?.value;
      const remoteVal = row.remote?.value;
      // Drop when the two sides now compare equal under the normalize rule.
      return !sameStockBody(localVal, remoteVal);
    });
    const dropped = rows.length - next.length;
    if (dropped > 0) localStorage.setItem(key, JSON.stringify(next));
    localStorage.setItem(flag, "1");
    return dropped;
  } catch {
    return 0;
  }
}
