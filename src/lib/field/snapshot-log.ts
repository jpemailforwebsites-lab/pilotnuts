/**
 * Season snapshots. Local queue like stage records and sends.
 * Cleared once the server acks the ids.
 */
import { clearStorageFull, markStorageFull } from "../sync/storage-full.ts";
import { stampMs } from "./stage-keys.ts";

export const SNAPSHOT_LOG_KEY = "fieldview.snapshots.v1";

export type SeasonSnapshot = {
  id: string;
  fieldId: string;
  varietalId: string | null;
  season: number;
  kind: "stage" | "season_close";
  stage: string | null;
  takenAt: string;
  authorUserId: string | null;
  payload: unknown;
  updatedAt: string;
  deletedAt?: string | null;
};

function readRaw(): SeasonSnapshot[] {
  if (typeof localStorage === "undefined") return [];
  try {
    const raw = localStorage.getItem(SNAPSHOT_LOG_KEY);
    const parsed = raw ? JSON.parse(raw) as SeasonSnapshot[] : [];
    return Array.isArray(parsed) ? parsed.filter((row) => row && typeof row.id === "string" && row.id) : [];
  } catch {
    return [];
  }
}

function writeRaw(rows: SeasonSnapshot[]) {
  try {
    if (typeof localStorage === "undefined") return;
    localStorage.setItem(SNAPSHOT_LOG_KEY, JSON.stringify(rows));
    clearStorageFull();
  } catch {
    markStorageFull();
  }
}

export function readSnapshotLog(): SeasonSnapshot[] {
  return readRaw();
}

export function appendSnapshots(rows: readonly SeasonSnapshot[]): SeasonSnapshot[] {
  const incoming = rows.filter((row) => row?.id);
  let stored = readRaw();
  const map = new Map(stored.map((row) => [row.id, row]));
  let changed = false;
  for (const row of incoming) {
    if (map.has(row.id)) continue;
    map.set(row.id, row);
    changed = true;
  }
  if (!changed) return stored;
  const next = [...map.values()];
  writeRaw(next);
  return next;
}

/** Replace by id when the incoming updatedAt is newer, else insert. A queued unsent snapshot is updated, never duplicated. */
export function upsertSnapshots(rows: readonly SeasonSnapshot[]): SeasonSnapshot[] {
  const incoming = rows.filter((row) => row?.id);
  const stored = readRaw();
  const map = new Map(stored.map((row) => [row.id, row]));
  let changed = false;
  for (const row of incoming) {
    const have = map.get(row.id);
    if (have && stampMs(row.updatedAt) <= stampMs(have.updatedAt)) continue;
    map.set(row.id, row);
    changed = true;
  }
  if (!changed) return stored;
  const next = [...map.values()];
  writeRaw(next);
  return next;
}

/** Drop only the rows the server acked. A row re-written during the send (same id, newer updatedAt) stays queued. */
export function clearAckedSnapshotRows(sent: readonly Pick<SeasonSnapshot, "id" | "updatedAt">[]): void {
  const acked = new Map(sent.map((row) => [row.id, row.updatedAt]));
  const stored = readRaw();
  const next = stored.filter((row) => acked.get(row.id) !== row.updatedAt);
  if (next.length !== stored.length) writeRaw(next);
}

/** Verification only: the server's snapshot rows without payload, so a count survives the queue draining. No UI reads it. */
export const SNAPSHOT_INDEX_KEY = "fieldview.snapshots.index.v1";

export type SnapshotIndexRow = {
  id: string;
  fieldId: string;
  varietalId: string | null;
  season: number;
  kind: "stage" | "season_close";
  stage: string | null;
  takenAt: string;
  updatedAt: string;
  deletedAt: string | null;
};

export function writeSnapshotIndex(rows: readonly SnapshotIndexRow[]): void {
  if (typeof localStorage === "undefined") return;
  try {
    localStorage.setItem(SNAPSHOT_INDEX_KEY, JSON.stringify(rows));
  } catch {
    // Verification index only. A full phone keeps the sends; nothing to flag here.
  }
}

export function readSnapshotIndex(): SnapshotIndexRow[] {
  if (typeof localStorage === "undefined") return [];
  try {
    const parsed = JSON.parse(localStorage.getItem(SNAPSHOT_INDEX_KEY) || "[]") as SnapshotIndexRow[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}


/** Remove snapshots once the server has acked their ids. */
export function clearAckedSnapshots(ackedIds: readonly string[]): void {
  const drop = new Set(ackedIds);
  const next = readRaw().filter((row) => !drop.has(row.id));
  writeRaw(next);
}
