import type { FieldDoc } from "../field/types.ts";
import { mergeFieldLogs } from "../field/send-union.ts";
import type { LocalState } from "./local.ts";

export const PHONE_JOURNAL_KEY = "fv.phone.book.v1";

export function journalKeyFor(uid: string, farm: string): string {
  if (!uid) return PHONE_JOURNAL_KEY;
  if (farm) return PHONE_JOURNAL_KEY + "::" + uid + "::" + farm;
  return PHONE_JOURNAL_KEY + "::" + uid;
}

export function stateKeyFor(uid: string, farm: string): string {
  if (!uid) return "state";
  if (farm) return "state::" + uid + "::" + farm;
  return "state::" + uid;
}

export function activePickKeyFor(uid: string, farm: string): string {
  if (!uid) return "fv.activePick";
  if (farm) return "fv.activePick::" + uid + "::" + farm;
  return "fv.activePick::" + uid;
}

export type PhoneJournal = { rev: number; state: LocalState };

/**
 * /api/sync does not write the field tables. A 200 from that route must not
 * delete the phone's queued edits. Signed-in saves go through the existing
 * field sync, which is what is allowed to clear an op.
 */
export function opsAfterThinAck<T extends { id: string }>(ops: readonly T[], acked: readonly string[], signedIn: boolean): T[] {
  if (!signedIn) return ops as T[];
  const drop = new Set(acked);
  return ops.filter((op) => !drop.has(op.id));
}

/** An IndexedDB miss is not an empty book. Only a successful empty read may seed. */
export function shouldSeedEmptyBook(readOk: boolean, picked: LocalState | null): boolean {
  return readOk && picked == null;
}

/** A field that was never stored (version 0) stays when the server list omits it. */
export function keepPhoneOnlyFields<T extends { id: string; version?: number; deletedAt?: string | null }>(
  local: readonly T[],
  remote: readonly T[],
): T[] {
  const seen = new Set(remote.map((row) => row?.id).filter((id): id is string => !!id));
  const extra: T[] = [];
  for (const row of local) {
    if (!row?.id || seen.has(row.id) || row.deletedAt) continue;
    if ((row.version ?? 0) !== 0) continue;
    seen.add(row.id);
    extra.push(row);
  }
  return extra.length ? [...remote, ...extra] : (remote as T[]);
}

/** Every phone-only field stays, queued or not. A deleted row is not brought back. */
export function unionLocalFields<T extends { id: string; deletedAt?: string | null }>(
  local: readonly T[],
  remote: readonly T[],
): T[] {
  const seen = new Set(remote.map((row) => row?.id).filter((id): id is string => !!id));
  const extra: T[] = [];
  for (const row of local) {
    if (!row?.id || seen.has(row.id) || row.deletedAt) continue;
    seen.add(row.id);
    extra.push(row);
  }
  return extra.length ? [...remote, ...extra] : (remote as T[]);
}

function unionMissing<T extends { id: string }>(remote: readonly T[] | undefined, local: readonly T[] | undefined): T[] {
  const base = [...(remote ?? [])];
  const seen = new Set(base.map((row) => row?.id).filter((id): id is string => !!id));
  let added = false;
  for (const row of local ?? []) {
    if (!row?.id || seen.has(row.id)) continue;
    seen.add(row.id);
    base.push(row);
    added = true;
  }
  return added ? base : (remote as T[] | undefined) ?? base;
}

/**
 * Keep this phone's grid when the server copy is older or blank.
 * Same version keeps the phone's cells, and any labor, scout, run, or vigor
 * row the server list does not already have. A higher server version with a
 * real grid is left alone.
 */
export function keepPhoneField(local: FieldDoc, remote: FieldDoc): FieldDoc {
  const localV = local.version ?? 0;
  const remoteV = remote.version ?? 0;
  const remoteBlank = (remote.states?.length ?? 0) === 0 && (local.states?.length ?? 0) > 0;
  if (remoteBlank || localV > remoteV) return mergeFieldLogs(local, remote, "local");
  if (localV !== remoteV) return remote;
  let next: FieldDoc = remote;
  if (
    Array.isArray(local.states) &&
    Array.isArray(remote.states) &&
    local.states.length === remote.states.length &&
    local.states.some((cell, index) => cell !== remote.states[index])
  ) {
    next = {
      ...next,
      states: local.states.slice(),
      ...(local.plantedSeason ? { plantedSeason: local.plantedSeason } : {}),
      ...(local.plantedDate ? { plantedDate: local.plantedDate } : {}),
    };
  }
  const labor = unionMissing(next.labor, local.labor);
  const scouts = unionMissing(next.scouts, local.scouts);
  const runs = unionMissing(next.runs, local.runs);
  const vigor = unionMissing(next.vigor, local.vigor);
  if (labor !== next.labor || scouts !== next.scouts || runs !== next.runs || vigor !== next.vigor) {
    next = { ...next, labor, scouts, runs, vigor };
  }
  return next;
}

/** FX-9 storage marker for a base that deep-equals its field. Only ever on disk, never in memory. */
type BaseMarker = { id: string; version: number; fx9: "eq" };

function isBaseMarker(row: unknown): row is BaseMarker {
  if (!row || typeof row !== "object") return false;
  const marker = row as Partial<BaseMarker>;
  return marker.fx9 === "eq" && typeof marker.id === "string" && marker.id !== "" && typeof marker.version === "number";
}

/** Deep equality for two normalized docs. Cheap checks first; a mismatch there can never be equal. */
function sameStoredDoc(base: FieldDoc, field: FieldDoc): boolean {
  if (base === field) return true;
  if (base.version !== field.version || base.updatedAt !== field.updatedAt) return false;
  if ((base.states?.length ?? -1) !== (field.states?.length ?? -1)) return false;
  return JSON.stringify(base) === JSON.stringify(field);
}

/**
 * FX-9: persist bases that deep-equal their field as { id, version, fx9: "eq" }.
 * Returns a new state; the input (in-memory) state is never changed. Every other base stays full.
 */
export function compactBases(state: LocalState): LocalState {
  if (!state || !Array.isArray(state.fields) || !Array.isArray(state.bases)) return state;
  const fieldsById = new Map<string, FieldDoc>();
  for (const field of state.fields) if (field?.id) fieldsById.set(field.id, field);
  let changed = false;
  const bases = state.bases.map((base) => {
    if (!base?.id || typeof base.version !== "number" || isBaseMarker(base)) return base;
    const field = fieldsById.get(base.id);
    if (!field || typeof field.version !== "number" || !sameStoredDoc(base, field)) return base;
    changed = true;
    const marker: BaseMarker = { id: base.id, version: base.version, fx9: "eq" };
    return marker as unknown as FieldDoc;
  });
  return changed ? { ...state, bases } : state;
}

/**
 * FX-9: expand every marker back to a fresh clone of its field (no shared references).
 * A marker with no matching field is dropped, never kept as a stub.
 */
export function expandBases(state: LocalState): LocalState {
  if (!state || !Array.isArray(state.fields) || !Array.isArray(state.bases)) return state;
  if (!state.bases.some(isBaseMarker)) return state;
  const fieldsById = new Map<string, FieldDoc>();
  for (const field of state.fields) if (field?.id) fieldsById.set(field.id, field);
  const bases: FieldDoc[] = [];
  for (const base of state.bases) {
    if (!isBaseMarker(base)) {
      bases.push(base);
      continue;
    }
    const field = fieldsById.get(base.id);
    if (!field) continue;
    const clone = structuredClone(field);
    clone.version = base.version;
    bases.push(clone);
  }
  return { ...state, bases };
}

function slimField(field: FieldDoc): FieldDoc {
  let scouts = field.scouts;
  let vigor = field.vigor;
  if (scouts?.some((row) => row.photos?.some((photo) => photo.length > 180))) {
    scouts = scouts.map((row) => (row.photos?.some((photo) => photo.length > 180) ? { ...row, photos: [] } : row));
  }
  if (vigor?.some((row) => row.photos?.some((photo) => photo.length > 180))) {
    vigor = vigor.map((row) => (row.photos?.some((photo) => photo.length > 180) ? { ...row, photos: [] } : row));
  }
  if (scouts === field.scouts && vigor === field.vigor) return field;
  return { ...field, scouts, vigor };
}

function slimState(state: LocalState): LocalState {
  return {
    ...state,
    fields: state.fields.map(slimField),
    bases: state.bases.map(slimField),
  };
}

function photosOf(rows: { id: string; photos?: string[] }[] | undefined): Map<string, string[]> {
  const map = new Map<string, string[]>();
  for (const row of rows ?? []) {
    if (row?.id && row.photos?.some((photo) => photo.length > 0)) map.set(row.id, row.photos);
  }
  return map;
}

function restorePhotoRows<T extends { id: string; photos?: string[] }>(rows: T[] | undefined, saved: Map<string, string[]>): T[] | undefined {
  if (!rows) return rows;
  let changed = false;
  const next = rows.map((row) => {
    const photos = saved.get(row.id);
    if (!photos || (row.photos?.some((photo) => photo.length > 0))) return row;
    changed = true;
    return { ...row, photos };
  });
  return changed ? next : rows;
}

function mergeKeptPhotos(primary: LocalState, fallback: LocalState): LocalState {
  const byId = new Map(fallback.fields.map((field) => [field.id, field]));
  return {
    ...primary,
    fields: primary.fields.map((field) => {
      const prior = byId.get(field.id);
      if (!prior) return field;
      const scouts = restorePhotoRows(field.scouts, photosOf(prior.scouts)) ?? field.scouts;
      const vigor = restorePhotoRows(field.vigor, photosOf(prior.vigor)) ?? field.vigor;
      if (scouts === field.scouts && vigor === field.vigor) return field;
      return { ...field, scouts, vigor };
    }),
  };
}

export function readPhoneJournal(accountId?: string | null, farmId?: string | null): PhoneJournal | null {
  if (accountId === null) return null;
  if (typeof localStorage === "undefined") return null;
  const farm = farmId != null ? farmId : ((typeof localStorage !== "undefined" ? localStorage.getItem("fv.liveFarm") : null) || "");
  const key = accountId ? journalKeyFor(accountId, farm) : PHONE_JOURNAL_KEY;
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { rev?: unknown; state?: LocalState };
    const state = parsed?.state;
    if (!state || !Array.isArray(state.fields) || !Array.isArray(state.bases) || !Array.isArray(state.ops)) return null;
    const rev = typeof parsed.rev === "number" && Number.isFinite(parsed.rev)
      ? parsed.rev
      : (typeof state.phoneRev === "number" ? state.phoneRev : 0);
    return { rev, state: expandBases(state) };
  } catch {
    return null;
  }
}

/** Synchronous copy so a reload during an IndexedDB write still has the book. Photos stay in IndexedDB. */
export function writePhoneJournal(state: LocalState, accountId?: string | null, farmId?: string | null): void {
  if (accountId === null) return;
  if (typeof localStorage === "undefined") return;
  const farm = farmId != null ? farmId : ((typeof localStorage !== "undefined" ? localStorage.getItem("fv.liveFarm") : null) || "");
  const key = accountId ? journalKeyFor(accountId, farm) : PHONE_JOURNAL_KEY;
  try {
    localStorage.setItem(key, JSON.stringify({ rev: state.phoneRev ?? 0, state: slimState(compactBases(state)) }));
  } catch {
    /* IndexedDB still holds the book, including photos */
  }
}

/** Higher journal rev wins. Equal rev keeps IndexedDB so photos are not replaced by the slim copy. */
export function pickPhoneBook(idb: LocalState | null, journal: PhoneJournal | null): LocalState | null {
  if (!idb && !journal) return null;
  if (!journal) return idb;
  if (!idb) return journal.state;
  const idbRev = typeof idb.phoneRev === "number" ? idb.phoneRev : 0;
  if (journal.rev > idbRev) return mergeKeptPhotos(journal.state, idb);
  return idb;
}
