/**
 * Sends live here, not on the field snapshot.
 * A write only adds an id or tombstones one. It never stores a list read earlier.
 */
import type { FertilizerEntry, FieldDoc, Spray } from "./types.ts";
import type { Movement } from "../stock/ledger.ts";
import { appendStoredLedger } from "../stock/merge.ts";
import { clearStorageFull, markStorageFull } from "../sync/storage-full.ts";
import { nutrientEffect, type PkBasis } from "./season-plan.ts";

export const SEND_LOG_KEY = "fieldview.sends.v1";

export type SendKind = "soil" | "foliar";

export type SendRecord = {
  id: string;
  fieldId: string;
  kind: SendKind;
  updatedAt: string;
  deletedAt: string | null;
  recovered: boolean;
  /** Movement sourceId. The same id links this send to its stock rows. */
  stockId: string;
  entry: FertilizerEntry | Spray;
};

function readRaw(): SendRecord[] {
  if (heldSends) return heldSends;
  if (typeof localStorage === "undefined") return [];
  try {
    const raw = localStorage.getItem(SEND_LOG_KEY);
    const parsed = raw ? JSON.parse(raw) as SendRecord[] : [];
    return Array.isArray(parsed) ? parsed.filter((row) => row && typeof row.id === "string" && row.id) : [];
  } catch {
    return [];
  }
}

const SEND_LOG_KEY_HELD = true;
let heldSends: SendRecord[] | null = null;

function writeRaw(rows: SendRecord[]) {
  try {
    if (typeof localStorage === "undefined") return;
    localStorage.setItem(SEND_LOG_KEY, JSON.stringify(rows));
    heldSends = null;
    clearStorageFull();
  } catch {
    heldSends = rows.map((row) => ({ ...row }));
    markStorageFull();
  }
}

export function readSendLog(): SendRecord[] {
  return readRaw();
}

function sameLog(a: readonly SendRecord[], b: readonly SendRecord[]): boolean {
  if (a.length !== b.length) return false;
  return a.every((row, index) => {
    const other = b[index];
    return !!other && row.id === other.id && row.updatedAt === other.updatedAt && row.deletedAt === other.deletedAt;
  });
}

/** Add ids the log does not have. An id already stored is left as it is. A stale read is not written. */
export function appendSends(rows: readonly SendRecord[]): SendRecord[] {
  const incoming = rows.filter((row) => row?.id);
  let stored = readRaw();
  for (let attempt = 0; attempt < 5; attempt++) {
    const map = new Map(stored.map((row) => [row.id, row]));
    let changed = false;
    for (const row of incoming) {
      if (map.has(row.id)) continue;
      map.set(row.id, row);
      changed = true;
    }
    if (!changed) return stored;
    const fresh = readRaw();
    if (!sameLog(fresh, stored)) {
      stored = fresh;
      continue;
    }
    const next = [...map.values()];
    writeRaw(next);
    const after = readRaw();
    if (sameLog(after, next) || next.every((row) => after.some((item) => item.id === row.id))) return after;
    stored = after;
  }
  return readRaw();
}

/** Add a missing send, or replace one when the file's copy is newer. Never drops a stored id. */
export function saveMergedSends(incoming: readonly SendRecord[]): SendRecord[] {
  const extra = incoming.filter((row) => row?.id);
  if (extra.length === 0) return readRaw();
  let stored = readRaw();
  for (let attempt = 0; attempt < 5; attempt++) {
    const map = new Map(stored.map((row) => [row.id, row]));
    let changed = false;
    for (const row of extra) {
      const prev = map.get(row.id);
      if (!prev) {
        map.set(row.id, row);
        changed = true;
        continue;
      }
      if (row.updatedAt && (!prev.updatedAt || row.updatedAt > prev.updatedAt)) {
        map.set(row.id, row);
        changed = true;
      }
    }
    if (!changed) return stored;
    const fresh = readRaw();
    if (!sameLog(fresh, stored)) {
      stored = fresh;
      continue;
    }
    writeRaw([...map.values()]);
    return readRaw();
  }
  return readRaw();
}

export function tombstoneSends(ids: readonly string[]): SendRecord[] {
  const drop = new Set(ids.map((id) => id.trim()).filter(Boolean));
  if (drop.size === 0) return readRaw();
  let stored = readRaw();
  for (let attempt = 0; attempt < 5; attempt++) {
    const now = new Date().toISOString();
    let changed = false;
    const next = stored.map((row) => {
      if (!drop.has(row.id) || row.deletedAt) return row;
      changed = true;
      return { ...row, deletedAt: now, updatedAt: now };
    });
    if (!changed) return stored;
    const fresh = readRaw();
    if (!sameLog(fresh, stored)) {
      stored = fresh;
      continue;
    }
    writeRaw(next);
    const after = readRaw();
    if (drop.size === 0 || [...drop].every((id) => after.some((row) => row.id === id && row.deletedAt))) return after;
    stored = after;
  }
  return readRaw();
}

/** Undo of a delete. Does not invent a send that was never stored. */
export function reviveSends(ids: readonly string[]): SendRecord[] {
  const drop = new Set(ids.map((id) => id.trim()).filter(Boolean));
  if (drop.size === 0) return readRaw();
  let stored = readRaw();
  for (let attempt = 0; attempt < 5; attempt++) {
    const now = new Date().toISOString();
    let changed = false;
    const next = stored.map((row) => {
      if (!drop.has(row.id) || !row.deletedAt) return row;
      changed = true;
      return { ...row, deletedAt: null, updatedAt: now };
    });
    if (!changed) return stored;
    const fresh = readRaw();
    if (!sameLog(fresh, stored)) {
      stored = fresh;
      continue;
    }
    writeRaw(next);
    return readRaw();
  }
  return readRaw();
}

export function sendFromEntry(fieldId: string, kind: SendKind, entry: FertilizerEntry | Spray, stockId?: string): SendRecord {
  const eventId = typeof entry.eventId === "string" && entry.eventId ? entry.eventId : entry.id;
  return {
    id: entry.id,
    fieldId,
    kind,
    updatedAt: new Date().toISOString(),
    deletedAt: null,
    recovered: false,
    stockId: stockId || eventId,
    entry,
  };
}

function mergeSendRows<T extends { id: string }>(docRows: readonly T[] | undefined, logRows: readonly T[], tombstoned: ReadonlySet<string>): T[] {
  const map = new Map<string, T>();
  for (const row of docRows ?? []) {
    if (!row?.id || tombstoned.has(row.id)) continue;
    map.set(row.id, row);
  }
  for (const row of logRows) {
    if (!row?.id || tombstoned.has(row.id) || map.has(row.id)) continue;
    map.set(row.id, row);
  }
  return [...map.values()];
}

/** Copy the log onto a field. A send that exists only on the phone stays. A tombstone still removes one. */
export function projectSends(doc: FieldDoc): FieldDoc {
  if (typeof localStorage === "undefined") return doc;
  const rows = readRaw().filter((row) => row.fieldId === doc.id);
  if (rows.length === 0) return doc;
  const tombstoned = new Set(rows.filter((row) => row.deletedAt).map((row) => row.id));
  const live = rows.filter((row) => !row.deletedAt);
  return {
    ...doc,
    fertilizers: mergeSendRows(doc.fertilizers, live.filter((row) => row.kind === "soil").map((row) => row.entry as FertilizerEntry), tombstoned),
    sprays: mergeSendRows(doc.sprays, live.filter((row) => row.kind === "foliar").map((row) => row.entry as Spray), tombstoned),
  };
}

/** Copy sends off a field into the log. Missing ids only. Tombstoned ids stay dead. */
export function adoptDocSends(doc: FieldDoc): void {
  const known = new Set(readRaw().map((row) => row.id));
  const incoming: SendRecord[] = [];
  for (const entry of doc.fertilizers ?? []) {
    if (!entry?.id || known.has(entry.id)) continue;
    incoming.push(sendFromEntry(doc.id, "soil", entry));
  }
  for (const spray of doc.sprays ?? []) {
    if (!spray?.id || known.has(spray.id)) continue;
    incoming.push(sendFromEntry(doc.id, "foliar", spray));
  }
  if (incoming.length) appendSends(incoming);
}

/** A field save may change vines and settings. It must not replace the send log. */
export function saveFieldKeepingSends(doc: FieldDoc): FieldDoc {
  adoptDocSends(doc);
  return projectSends(doc);
}

function sameSendIds(a: FieldDoc, b: FieldDoc): boolean {
  const ids = (rows: { id: string }[] | undefined) => (rows ?? []).map((row) => row.id).join("\0");
  return ids(a.fertilizers) === ids(b.fertilizers) && ids(a.sprays) === ids(b.sprays);
}

export function sealFieldList(fields: readonly FieldDoc[]): FieldDoc[] {
  if (typeof localStorage === "undefined") return fields as FieldDoc[];
  for (const doc of fields) adoptDocSends(doc);
  const next = fields.map((doc) => projectSends(doc));
  const same = next.length === fields.length && next.every((doc, index) => sameSendIds(doc, fields[index]!));
  return same ? (fields as FieldDoc[]) : next;
}

/** Data's send rows. A server list is folded into the phone log before the fields are sealed, so the first paint is not missing an older send. */
export function projectSendsForDisplay(fields: readonly FieldDoc[], remote?: readonly SendRecord[]): FieldDoc[] {
  if (remote && remote.length) {
    const local = new Map(readSendLog().map((row) => [row.id, row]));
    const fresh = remote.filter((row) => row.id && !local.has(row.id));
    if (fresh.length) appendSends(fresh);
    const kill: string[] = [];
    for (const row of remote) {
      const have = local.get(row.id);
      if (!have || have.deletedAt || !row.deletedAt) continue;
      if (row.updatedAt >= have.updatedAt) kill.push(row.id);
    }
    if (kill.length) tombstoneSends(kill);
  }
  return sealFieldList(fields);
}

/** Write the send and its stock movements together. The same id is not stored twice. */
export function commitSendPair(sends: readonly SendRecord[], movements: readonly Movement[]): { sends: SendRecord[]; movements: Movement[] } {
  const storedSends = appendSends(sends);
  const storedMoves = movements.length ? appendStoredLedger(movements).rows : [];
  return { sends: storedSends, movements: storedMoves };
}

function coveredIds(rows: readonly SendRecord[]): Set<string> {
  const ids = new Set<string>();
  for (const row of rows) {
    if (row.deletedAt) continue;
    ids.add(row.id);
    if (row.stockId) ids.add(row.stockId);
    const eventId = row.entry?.eventId;
    if (typeof eventId === "string" && eventId) ids.add(eventId);
  }
  return ids;
}

function localClock(iso: string | undefined): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
}

function methodWord(text: string): string {
  if (/fertig/i.test(text)) return "fertigation";
  if (/broadcast/i.test(text)) return "broadcast";
  if (/foliar/i.test(text)) return "foliar";
  return "";
}

function movementText(row: Movement): string {
  return `${row.sourceLabel ?? ""} ${row.reason ?? ""}`;
}

export type RecoveredProduct = {
  form: "liquid" | "dry";
  unit: string;
  density: number | null;
  analysis: Partial<Record<string, number>>;
  pkBasis?: PkBasis;
};

type SendField = {
  id: string;
  updatedAt?: string;
  deletedAt?: string | null;
  purgedAt?: string | null;
  fertilizers?: readonly { id?: string; eventId?: string; note?: string }[];
  sprays?: readonly { id?: string; eventId?: string; note?: string }[];
};

type ClockLot = { id: string; updatedAt?: string; receivedDate?: string };

function mutateLog(edit: (rows: SendRecord[]) => { next: SendRecord[]; changed: number }): number {
  let stored = readRaw();
  for (let attempt = 0; attempt < 5; attempt++) {
    const { next, changed } = edit(stored);
    if (changed === 0) return 0;
    const fresh = readRaw();
    if (!sameLog(fresh, stored)) {
      stored = fresh;
      continue;
    }
    writeRaw(next);
    const after = readRaw();
    if (sameLog(after, next)) return changed;
    stored = after;
  }
  return 0;
}

function entryNote(row: SendRecord): string {
  return row.entry?.note ?? "";
}

/** A real send whose note was painted with Recovered. Method alone is not enough: a true recovery can learn broadcast from its movement. */
function isRelabeledReal(row: SendRecord): boolean {
  if (row.deletedAt || row.id.startsWith("recover-")) return false;
  const note = entryNote(row);
  const marked = row.recovered || /^Recovered\b/.test(note);
  if (!marked) return false;
  if (/broadcast|fertigation|foliar|spray/i.test(note)) return true;
  if (/\bac\b/i.test(note) && !/^Recovered · [\d.]+ \S+ total$/.test(note)) return true;
  return false;
}

function stripRecoveredNote(note: string): string {
  return note.replace(/^Recovered\s*·\s*/i, "").replace(/^Recovered\b\s*/i, "").trim();
}

/**
 * The movement this recovered row was built from.
 * A collided event id is not a link: that is how a recovered row was merged into a real send.
 */
function ownMovement(row: SendRecord, movements: readonly Movement[]): Movement | undefined {
  if (row.deletedAt) return undefined;
  const direct = row.id.startsWith("recover-") ? row.id.slice("recover-".length) : "";
  const byId = movements.find((move) => move && !move.deletedAt && move.type === "Used" && (move.id === direct || (row.stockId !== "" && move.id === row.stockId)));
  if (byId) return byId;
  if (row.id.startsWith("recover-")) return undefined;
  const hits = movements.filter((move) => move && !move.deletedAt && move.type === "Used" && !!move.sourceId && (move.sourceId === row.id || move.sourceId === row.stockId));
  return hits.length === 1 ? hits[0] : undefined;
}

function sharesRealSend(row: SendRecord, real: ReadonlySet<string>): boolean {
  return [row.id, row.stockId, row.entry?.eventId].some((key) => !!key && real.has(key));
}

/**
 * Un-label real sends wrongly marked Recovered, and split a recovered row
 * that was merged into a real send back out. Used movements with no real
 * send are not written to any field. Movements are not removed.
 * A second call adds nothing.
 */
export function recoverSendsFromMovements(
  movements: readonly Movement[],
  fields: readonly SendField[],
  _names: ReadonlyMap<string, string>,
  _products: ReadonlyMap<string, RecoveredProduct> = new Map(),
  _lots: readonly ClockLot[] = [],
): number {
  let changes = restoreRelabeledSends();
  const real = realSendKeys(readRaw(), fields);
  changes += detachMergedRecoveries(movements, real);
  return changes;
}

/** Live Used movements whose sourceId matches no live non-recovered send and no field entry. Read-only. */
export function orphanUsedMovements(movements: readonly Movement[], sends: readonly SendRecord[], fields: readonly SendField[]): Movement[] {
  const owned = realSendKeys(sends, fields);
  return movements.filter((row) => row && !row.deletedAt && row.type === "Used" && row.sourceId && row.id && !owned.has(row.sourceId));
}

function restoreRelabeledSends(): number {
  return mutateLog((stored) => {
    const now = new Date().toISOString();
    let changed = 0;
    const next = stored.map((row) => {
      if (!isRelabeledReal(row)) return row;
      const note = stripRecoveredNote(entryNote(row));
      if (!row.recovered && note === entryNote(row)) return row;
      changed += 1;
      return { ...row, recovered: false, updatedAt: now, entry: { ...row.entry, note } };
    });
    return { next, changed };
  });
}

function detachMergedRecoveries(movements: readonly Movement[], real: ReadonlySet<string>): number {
  return mutateLog((stored) => {
    const now = new Date().toISOString();
    let changed = 0;
    const next = stored.map((row) => {
      if (row.deletedAt || !isRecovered(row) || isRelabeledReal(row)) return row;
      if (!sharesRealSend(row, real)) return row;
      const move = ownMovement(row, movements);
      const claimed = !!move?.sourceId && real.has(move.sourceId);
      if (!move || claimed) {
        changed += 1;
        return { ...row, deletedAt: now, updatedAt: now };
      }
      const id = recoverSendId(move.id);
      const eventId = row.entry?.eventId || "";
      if (row.id !== id) {
        changed += 1;
        return { ...row, deletedAt: now, updatedAt: now };
      }
      if (eventId === id && row.stockId === move.id && row.entry.id === id) return row;
      changed += 1;
      return {
        ...row,
        stockId: move.id,
        updatedAt: now,
        entry: { ...row.entry, id, eventId: id },
      };
    });
    return { next, changed };
  });
}

function isRecovered(row: SendRecord): boolean {
  if (row.deletedAt) return false;
  if (row.recovered) return true;
  return /^Recovered\b/.test(row.entry?.note ?? "");
}

export function recoverSendId(movementId: string): string {
  return `recover-${movementId}`;
}

function realSendKeys(log: readonly SendRecord[], fields: readonly SendField[]): Set<string> {
  const keys = new Set<string>();
  for (const row of log) {
    if (row.deletedAt || isRecovered(row)) continue;
    keys.add(row.id);
    if (row.stockId) keys.add(row.stockId);
    const eventId = row.entry?.eventId;
    if (eventId) keys.add(eventId);
  }
  for (const doc of fields) {
    if (!doc?.id || doc.deletedAt || doc.purgedAt) continue;
    for (const entry of [...(doc.fertilizers ?? []), ...(doc.sprays ?? [])]) {
      if (!entry?.id || /^Recovered\b/.test(entry.note ?? "")) continue;
      keys.add(entry.id);
      if (entry.eventId) keys.add(entry.eventId);
    }
  }
  return keys;
}

function whenForMovement(move: Movement, movements: readonly Movement[], lots: readonly ClockLot[]): { date: string; time: string } {
  const dated = move.date && /^\d{4}-\d{2}-\d{2}/.test(move.date) ? move.date.slice(0, 10) : "";
  const iso = clockIso(move, movements, lots);
  const parts = iso ? localParts(iso) : null;
  return {
    date: dated || parts?.date || new Date().toISOString().slice(0, 10),
    time: parts?.time || "12:00",
  };
}

function clockIso(move: Movement, movements: readonly Movement[], lots: readonly ClockLot[]): string {
  if (hasClock(move.updatedAt)) return move.updatedAt!;
  if (hasClock(move.date) && move.date.includes("T")) return move.date;
  const lot = move.lotId ? lots.find((row) => row.id === move.lotId) : undefined;
  if (hasClock(lot?.updatedAt)) return lot!.updatedAt!;
  if (lot?.receivedDate && hasClock(lot.receivedDate) && lot.receivedDate.includes("T")) return lot.receivedDate;
  const stamped = movements.filter((row) => row && row.id !== move.id && !row.deletedAt && hasClock(row.updatedAt));
  const sameLot = move.lotId ? stamped.filter((row) => row.lotId === move.lotId) : [];
  const fromLot = nearestStamp(move.date || "", sameLot);
  if (fromLot) return fromLot;
  const sameProduct = stamped.filter((row) => row.productId === move.productId);
  const fromBook = nearestStamp(move.date || "", sameProduct);
  if (fromBook) return fromBook;
  const received = sameProduct.filter((row) => row.type === "Received");
  return nearestStamp(move.date || "", received) || nearestStamp(move.date || "", stamped);
}

function nearestStamp(target: string, pool: readonly Movement[]): string {
  if (!pool.length) return "";
  const aim = dayNum(target);
  let best = pool[0]!;
  let gap = Math.abs(dayNum(best.date || best.updatedAt || "") - aim);
  for (const row of pool) {
    const next = Math.abs(dayNum(row.date || row.updatedAt || "") - aim);
    if (next < gap) {
      best = row;
      gap = next;
    }
  }
  return best.updatedAt || "";
}

function dayNum(iso: string): number {
  const parsed = Date.parse(`${iso.slice(0, 10)}T00:00:00Z`);
  return Number.isNaN(parsed) ? 0 : parsed;
}

function hasClock(iso: string | undefined): boolean {
  return !!iso && !Number.isNaN(new Date(iso).getTime());
}

function localParts(iso: string): { date: string; time: string } | null {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return {
    date: `${y}-${m}-${d}`,
    time: `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`,
  };
}

function movementsFor(row: SendRecord, movements: readonly Movement[]): Movement[] {
  const direct = row.id.startsWith("recover-") ? row.id.slice("recover-".length) : "";
  if (direct) {
    const hit = movements.find((move) => move && !move.deletedAt && move.id === direct);
    return hit ? [hit] : [];
  }
  const byMoveId = row.stockId
    ? movements.find((move) => move && !move.deletedAt && move.type === "Used" && move.id === row.stockId)
    : undefined;
  if (byMoveId && isRecovered(row)) return [byMoveId];
  const ids = new Set([row.id, row.stockId].filter(Boolean));
  const eventId = typeof row.entry?.eventId === "string" ? row.entry.eventId : "";
  if (eventId && (eventId === row.id || eventId === row.stockId)) ids.add(eventId);
  const bottle = "bottleId" in row.entry ? row.entry.bottleId || "" : "";
  return movements.filter((move) => {
    if (!move || move.deletedAt || move.type !== "Used" || !move.sourceId || !ids.has(move.sourceId)) return false;
    if (bottle && move.productId && move.productId !== bottle) return false;
    return true;
  });
}

/**
 * Fill date, clock, product, and method on a recovered row that was rebuilt without them.
 * The id stays. A second call changes nothing. A row with no clock of its own uses the
 * lot, the nearest ledger stamp, or the time the bottle was received.
 */
export function stampRecoveredClocks(
  movements: readonly Movement[],
  names: ReadonlyMap<string, string> = new Map(),
  lots: readonly ClockLot[] = [],
): number {
  let stored = readRaw();
  for (let attempt = 0; attempt < 5; attempt++) {
    let changed = 0;
    const now = new Date().toISOString();
    const next = stored.map((row) => {
      if (!isRecovered(row)) return row;
      const hits = movementsFor(row, movements);
      if (hits.length === 0 && row.entry?.time) return row;
      const latest = [...hits].sort((a, b) => (b.updatedAt || "").localeCompare(a.updatedAt || ""))[0];
      const seed = latest ?? {
        id: row.id,
        productId: "bottleId" in row.entry ? row.entry.bottleId || "" : "",
        type: "Used" as const,
        quantity: 0,
        unit: "lb",
        date: row.entry?.date || "",
      };
      const when = whenForMovement(seed, movements, lots);
      const method = methodWord(hits.map(movementText).join(" "));
      const bottle = ("bottleId" in row.entry ? row.entry.bottleId : "") || latest?.productId || "";
      const named = names.get(bottle) || names.get(latest?.productId || "") || "";
      const entry = row.entry;
      const product = !entry.product || entry.product === "Recovered product" ? (named || entry.product) : entry.product;
      const patch: { date?: string; time?: string; product?: string; method?: string } = {};
      if (when && when.date && entry.date !== when.date) patch.date = when.date;
      if (when && when.time && entry.time !== when.time) patch.time = when.time;
      if (product && entry.product !== product) patch.product = product;
      if (method && entry.method !== method) patch.method = method;
      if (Object.keys(patch).length === 0) return row;
      changed += 1;
      return { ...row, updatedAt: now, entry: { ...entry, ...patch } };
    });
    if (changed === 0) return 0;
    const fresh = readRaw();
    if (!sameLog(fresh, stored)) {
      stored = fresh;
      continue;
    }
    writeRaw(next);
    const after = readRaw();
    const stuck = next.every((row) => {
      const found = after.find((item) => item.id === row.id);
      return !!found && found.updatedAt === row.updatedAt && found.entry?.time === row.entry?.time && found.entry?.date === row.entry?.date && found.entry?.product === row.entry?.product && found.entry?.method === row.entry?.method;
    });
    if (stuck) return changed;
    stored = after;
  }
  return 0;
}
