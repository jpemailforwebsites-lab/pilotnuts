/**
 * Stage advance records live here, not on the field snapshot.
 * A write only adds an id or tombstones one. It never stores a list read earlier.
 */
import { clearStorageFull, markStorageFull } from "../sync/storage-full.ts";
import { isoStamp, stampMs } from "./stage-keys.ts";

export const STAGE_LOG_KEY = "fieldview.stages.v1";

export type StageRecord = {
  id: string;
  fieldId: string;
  varietalId: string | null;
  season: number;
  fromStage: string | null;
  toStage: string;
  advancedAt: string;
  authorUserId: string | null;
  updatedAt: string;
  deletedAt: string | null;
};

function readRaw(): StageRecord[] {
  if (typeof localStorage === "undefined") return [];
  try {
    const raw = localStorage.getItem(STAGE_LOG_KEY);
    const parsed = raw ? JSON.parse(raw) as StageRecord[] : [];
    return Array.isArray(parsed) ? parsed.filter((row) => row && typeof row.id === "string" && row.id) : [];
  } catch {
    return [];
  }
}

function writeRaw(rows: StageRecord[]) {
  try {
    if (typeof localStorage === "undefined") return;
    localStorage.setItem(STAGE_LOG_KEY, JSON.stringify(rows));
    clearStorageFull();
  } catch {
    markStorageFull();
  }
}

export function readStageLog(): StageRecord[] {
  return readRaw();
}

/** Add ids the log does not have. An id already stored is left as it is. */
export function appendStages(rows: readonly StageRecord[]): StageRecord[] {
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

export function tombstoneStages(ids: readonly string[], nowIso: string = new Date().toISOString()): StageRecord[] {
  const drop = new Set(ids.map((id) => id.trim()).filter(Boolean));
  if (drop.size === 0) return readRaw();
  const now = nowIso;
  const next = readRaw().map((row) => {
    if (!drop.has(row.id) || row.deletedAt) return row;
    return { ...row, deletedAt: now, updatedAt: now };
  });
  writeRaw(next);
  return next;
}

/** Replace by id when the incoming updatedAt is newer (by time, not string), else insert. One row per id. */
export function upsertStages(rows: readonly StageRecord[]): StageRecord[] {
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

/** Newest wins against the server, including reviving a tombstone after a re-advance on another device. Stored as ISO. */
export function absorbRemoteStages(remote: readonly StageRecord[]): number {
  const local = new Map(readRaw().map((row) => [row.id, row]));
  const take: StageRecord[] = [];
  for (const row of remote) {
    if (!row?.id) continue;
    const have = local.get(row.id);
    if (have && stampMs(row.updatedAt) <= stampMs(have.updatedAt)) continue;
    const now = new Date().toISOString();
    take.push({
      ...row,
      advancedAt: isoStamp(row.advancedAt, now),
      updatedAt: isoStamp(row.updatedAt, now),
      deletedAt: row.deletedAt ? isoStamp(row.deletedAt, now) : null,
    });
  }
  if (take.length) upsertStages(take);
  return take.length;
}

/** FX-12. Adds only ids the log doesn't have (step-back tombstones for rows never pulled). Writes only when something is added. */
export function addMissingStageTombstones(rows: readonly StageRecord[]): StageRecord[] {
  const have = new Set(readRaw().map((row) => row.id));
  const missing = rows.filter((row) => row?.id && !have.has(row.id));
  if (missing.length) upsertStages(missing);
  return missing;
}

