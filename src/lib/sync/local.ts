import { CELL_STATES, type BookSettings, type CellState, type FieldDoc, type Op } from "../field/types.ts";
import type { StockBottle } from "../field/stock";
import type { WxSnapshot } from "../field/weather";
import { compactBases, expandBases, stateKeyFor } from "./phone-keep.ts";

export type RejectedEdit = { id: string; summary: string; reason: string; at: string; op?: Op };

/** One mark, in order. `state` is the exact previous state of that cell. */
export type MarkUndoSnap = {
  id: string;
  fieldId: string;
  count: number;
  /** Previous state when every cell shares it. Those cells omit `state`. */
  state?: CellState;
  cells: { r: number; v: number; state?: CellState }[];
};

export type LocalState = {
  fields: FieldDoc[];
  bases: FieldDoc[];
  ops: Op[];
  rejected: RejectedEdit[];
  paused: boolean;
  settings: BookSettings;
  activeId: string;
  settingsDirty: boolean;
  markUndo: MarkUndoSnap[];
  /** Bottle inventory. On this phone only. Absent on older saves. */
  bottles?: StockBottle[];
  /** Increments on every save. A newer journal beats an older IndexedDB copy. */
  phoneRev?: number;
};

/** Newest mark snapshots stay. Older ones drop once the stack passes this many cells. */
export const MARK_UNDO_CELL_CAP = 30_000;

function snapCellCount(snap: MarkUndoSnap): number {
  return snap.count > 0 ? snap.count : snap.cells.length;
}

/** Keep the newest snapshots up to 30,000 cells. The latest snapshot is always kept. */
export function capMarkUndo(stack: readonly MarkUndoSnap[]): MarkUndoSnap[] {
  if (stack.length <= 1) return stack.slice();
  const kept: MarkUndoSnap[] = [];
  let cells = 0;
  for (let i = stack.length - 1; i >= 0; i -= 1) {
    const snap = stack[i]!;
    const n = snapCellCount(snap);
    if (kept.length > 0 && cells + n > MARK_UNDO_CELL_CAP) break;
    kept.push(snap);
    cells += n;
  }
  return kept.reverse();
}

/** Hoist a shared previous state onto the snapshot. Mixed befores stay on each cell. */
export function compactMarkUndo(snap: MarkUndoSnap): MarkUndoSnap {
  const cells = snap.cells;
  if (cells.length === 0) return { ...snap, count: snap.count || 0, cells: [] };
  const state = cells[0]?.state ?? snap.state;
  if (!state) return { ...snap, count: snap.count || cells.length };
  for (const cell of cells) {
    if ((cell.state ?? snap.state) !== state) return { ...snap, count: snap.count || cells.length };
  }
  return {
    id: snap.id,
    fieldId: snap.fieldId,
    count: cells.length,
    state,
    cells: cells.map((cell) => ({ r: cell.r, v: cell.v })),
  };
}

export function markUndoStates(snap: MarkUndoSnap): { r: number; v: number; state: CellState }[] {
  const out: { r: number; v: number; state: CellState }[] = [];
  for (const cell of snap.cells) {
    const state = cell.state ?? snap.state;
    if (typeof state === "string" && (CELL_STATES as readonly string[]).includes(state)) {
      out.push({ r: cell.r, v: cell.v, state: state as CellState });
    }
  }
  return out;
}

/** Push and drop undo snapshots. The cell cap applies only when a snapshot is pushed. */
export function touchMarkUndo(stack: readonly MarkUndoSnap[], touch: { push?: MarkUndoSnap; dropId?: string }): MarkUndoSnap[] {
  let next = stack.slice();
  if (touch.dropId) next = next.filter((item) => item.id !== touch.dropId);
  if (!touch.push) return next;
  return capMarkUndo([...next, compactMarkUndo(touch.push)]);
}

/** Newest snapshot for this field. Other fields' snapshots stay where they are. */
export function newestFieldMark(stack: readonly MarkUndoSnap[], fieldId: string): MarkUndoSnap | undefined {
  for (let i = stack.length - 1; i >= 0; i -= 1) {
    if (stack[i]?.fieldId === fieldId) return stack[i];
  }
  return undefined;
}

const DB = "fieldview";
const STORE = "kv";

/** Serializes IndexedDB work so a read cannot overlap a write on this database. */
export function createAsyncGate() {
  let tail = Promise.resolve();
  return function gate<T>(work: () => Promise<T>): Promise<T> {
    const run = tail.then(work, work);
    tail = run.then(() => undefined, () => undefined);
    return run;
  };
}

/**
 * True when a snapshot was published after an IndexedDB read started.
 * The read is stale and must not be written back over that snapshot.
 */
export function loadWasOvertaken(atStart: unknown, current: unknown): boolean {
  return current !== atStart;
}

const gate = createAsyncGate();
let dbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB, 2);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE);
        if (!db.objectStoreNames.contains("lab-files")) db.createObjectStore("lab-files");
      };
      req.onsuccess = () => {
        const db = req.result;
        db.onversionchange = () => {
          db.close();
          dbPromise = null;
        };
        resolve(db);
      };
      req.onerror = () => {
        dbPromise = null;
        reject(req.error);
      };
      req.onblocked = () => {
        dbPromise = null;
        reject(req.error ?? new Error("indexedDB blocked"));
      };
    });
  }
  return dbPromise;
}

export type LocalLoad = { ok: true; state: LocalState | null } | { ok: false };

function stateKey(accountId?: string | null, farmId?: string | null): string | null {
  if (accountId === null) return null;
  if (!accountId) return "state";
  const farm = farmId != null ? farmId : ((typeof localStorage !== "undefined" ? localStorage.getItem("fv.liveFarm") : null) || "");
  return stateKeyFor(accountId, farm);
}

export async function loadLocalDetailed(accountId?: string | null): Promise<LocalLoad> {
  const key = stateKey(accountId);
  if (key == null) return { ok: true, state: null };
  if (typeof indexedDB === "undefined") return { ok: false };
  return gate(async () => {
    try {
      const db = await openDb();
      const state = await new Promise<LocalState | null>((resolve, reject) => {
        const tx = db.transaction(STORE, "readonly");
        const req = tx.objectStore(STORE).get(key);
        req.onsuccess = () => resolve((req.result as LocalState | undefined) ?? null);
        req.onerror = () => reject(req.error);
      });
      return { ok: true, state: state ? expandBases(state) : null };
    } catch {
      return { ok: false };
    }
  });
}

export async function loadLocal(accountId?: string | null): Promise<LocalState | null> {
  const loaded = await loadLocalDetailed(accountId);
  if (!loaded.ok) return null;
  return loaded.state;
}

export async function saveLocal(state: LocalState, accountId?: string | null, farmId?: string | null): Promise<void> {
  const key = stateKey(accountId, farmId);
  if (key == null || typeof indexedDB === "undefined") return;
  return gate(async () => {
    try {
      const db = await openDb();
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE, "readwrite");
        tx.objectStore(STORE).put(compactBases(state), key);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    } catch {
      /* private mode still works in memory */
    }
  });
}

export async function wipeCaches(): Promise<void> {
  if (typeof caches !== "undefined") {
    const keys = await caches.keys();
    await Promise.all(keys.map((key) => caches.delete(key)));
  }
  if (typeof navigator !== "undefined" && navigator.serviceWorker?.controller) {
    navigator.serviceWorker.controller.postMessage("wipe");
  }
}

export async function wipeLocal(): Promise<void> {
  if (typeof indexedDB === "undefined") return;
  return gate(async () => {
    try {
      const db = await openDb();
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE, "readwrite");
        const owner = (typeof localStorage !== "undefined" ? localStorage.getItem("fv.liveOwner") : null) || "";
        const farm = (typeof localStorage !== "undefined" ? localStorage.getItem("fv.liveFarm") : null) || "";
        const keys = ["state"];
        if (owner) keys.push("state::" + owner);
        if (owner && farm) keys.push("state::" + owner + "::" + farm);
        for (const k of keys) tx.objectStore(STORE).delete(k);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    } catch { /* private */ }
  });
}

export async function adoptStateFarm(uid: string, farmId: string): Promise<void> {
  if (!uid || !farmId) return;
  const dest = "state::" + uid + "::" + farmId;
  const src = "state::" + uid;
  return gate(async () => {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, "readwrite");
      const store = tx.objectStore(STORE);
      const destReq = store.get(dest);
      destReq.onsuccess = () => {
        if (destReq.result != null) { resolve(); return; }
        const srcReq = store.get(src);
        srcReq.onsuccess = () => {
          if (srcReq.result == null) { resolve(); return; }
          store.put(srcReq.result, dest);
          store.delete(src);
          resolve();
        };
        srcReq.onerror = () => reject(srcReq.error);
      };
      destReq.onerror = () => reject(destReq.error);
    });
  });
}

export async function loadWxCache(fieldId: string): Promise<WxSnapshot | null> {
  if (typeof indexedDB === "undefined") return null;
  return gate(async () => {
    try {
      const db = await openDb();
      return await new Promise<WxSnapshot | null>((resolve, reject) => {
        const tx = db.transaction(STORE, "readonly");
        const req = tx.objectStore(STORE).get(`wx:${fieldId}`);
        req.onsuccess = () => resolve((req.result as WxSnapshot | undefined) ?? null);
        req.onerror = () => reject(req.error);
      });
    } catch {
      return null;
    }
  });
}

export async function saveWxCache(snapshot: WxSnapshot): Promise<void> {
  if (typeof indexedDB === "undefined") return;
  return gate(async () => {
    try {
      const db = await openDb();
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE, "readwrite");
        tx.objectStore(STORE).put(snapshot, `wx:${snapshot.fieldId}`);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    } catch {
      /* the in-memory copy still paints */
    }
  });
}

export type NamedDevice = { id: string; label: string };

let memoryDevice: NamedDevice | null = null;

function browserName(ua: string): string {
  if (/Edg\//.test(ua)) return "Edge";
  if (/Firefox\//.test(ua)) return "Firefox";
  if (/Chrome\//.test(ua) || /CriOS\//.test(ua)) return "Chrome";
  if (/Safari\//.test(ua)) return "Safari";
  return "Browser";
}

function osName(ua: string): string {
  if (/Android/.test(ua)) return "Android";
  if (/iPhone|iPad|iPod/.test(ua)) return "iOS";
  if (/Mac OS X|Macintosh/.test(ua)) return "macOS";
  if (/Windows/.test(ua)) return "Windows";
  if (/Linux/.test(ua)) return "Linux";
  return "OS";
}

function suffix(): string {
  const alphabet = "abcdefghijklmnopqrstuvwxyz0123456789";
  const bytes = new Uint8Array(4);
  crypto.getRandomValues(bytes);
  return [...bytes].map((byte) => alphabet[byte % alphabet.length]).join("");
}

export function deviceLabelFrom(ua: string): string {
  return `${browserName(ua)} ${osName(ua)} ${suffix()}`;
}

async function kvGet<T>(key: string): Promise<T | null> {
  if (typeof indexedDB === "undefined") return null;
  return gate(async () => {
    const db = await openDb();
    return await new Promise<T | null>((resolve, reject) => {
      const tx = db.transaction(STORE, "readonly");
      const req = tx.objectStore(STORE).get(key);
      req.onsuccess = () => resolve((req.result as T | undefined) ?? null);
      req.onerror = () => reject(req.error);
    });
  });
}

async function kvPut(key: string, value: unknown): Promise<void> {
  if (typeof indexedDB === "undefined") return;
  return gate(async () => {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, "readwrite");
      tx.objectStore(STORE).put(value, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  });
}

export function peekDevice(): NamedDevice | null {
  return memoryDevice;
}

/** First sign-in on this browser. The id stays in IndexedDB. */
export async function ensureDevice(): Promise<NamedDevice> {
  if (memoryDevice) return memoryDevice;
  try {
    const stored = await kvGet<NamedDevice>("device");
    if (stored?.id && stored.label) {
      memoryDevice = { id: stored.id, label: stored.label };
      return memoryDevice;
    }
  } catch {
    /* private mode keeps the id in memory */
  }
  const created = {
    id: crypto.randomUUID(),
    label: deviceLabelFrom(typeof navigator === "undefined" ? "" : navigator.userAgent),
  };
  memoryDevice = created;
  try {
    await kvPut("device", created);
  } catch {
    /* the memory copy still stamps writes */
  }
  return created;
}

