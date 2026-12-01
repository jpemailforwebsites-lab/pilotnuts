/**
 * First copy, then edits, then the pull. The old keys stay.
 * The outbox and the pre-migration snapshot live in IndexedDB, not localStorage.
 */
import { ensureDevice } from "@/lib/sync/local";
import { saveConflict } from "@/lib/sync/queue";
import { getLabFileLocal } from "./lab-files.ts";
import { noteDeviceWrite, onDeviceWrite } from "./device-queue.ts";
import { dropYieldLookConflicts, readMigratedYieldIds } from "./season-plan.ts";
import {
  DEVICE_KEY_LIST,
  SNAPSHOT_IDB_KEY,
  bagFromRecords,
  changedWrites,
  commitSent,
  conflictsToLog,
  editedKeys,
  devsyncFlagKey,
  flagValue,
  hashText,
  labFilesFromReports,
  mergeDeviceRecords,
  parseDeviceStorage,
  readFlagStores,
  recordChunks,
  recordsFromBag,
  outboxAfterWrite,
  rowsForUpload,
  snapshotId,
  snapshotKeys,
  storesToFlag,
  takeSnapshot,
  upsertLive,
  type DeviceBag,
  type DeviceRecord,
  type StampBook,
} from "./device-records.ts";
import { putLabFile, saveDeviceSnapshot, syncDeviceRecords } from "./device-sync.ts";
import { isUnreachable } from "./offline.ts";
import { kick, registerTask } from "@/lib/sync/scheduler";

import { LIVE_OWNER_KEY, UNCLAIMED, DEVSYNC_ADOPT_FLAG, adoptDevsyncLegacyPure, scopedFor, readActiveFarmId } from "./account-scope.ts";

const STAMP_BASE = "stamps:v1";
const OUTBOX_BASE = "outbox:v1";
const FILE_BASE = "files:v1";

function liveOwner(): string {
  try {
    return (typeof localStorage !== "undefined" ? localStorage.getItem(LIVE_OWNER_KEY) : null) || "";
  } catch { return ""; }
}

function liveFarm(): string {
  try {
    return (typeof localStorage !== "undefined" ? localStorage.getItem("fv.liveFarm") : null) || "";
  } catch { return ""; }
}

export async function adoptDevsyncLegacy(): Promise<void> {
  await adoptDevsyncLegacyPure({
    get: (k) => idbGet(k),
    put: (k, v) => idbPut(k, v),
    del: (k) => idbDelete(k),
    liveOwner: liveOwner(),
    storage: typeof localStorage !== "undefined" ? localStorage : null,
  });
}

async function idbDelete(key: string): Promise<void> {
  if (typeof indexedDB === "undefined") return;
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, "readwrite");
    tx.objectStore(STORE).delete(key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

const DB = "fv-devsync";
const STORE = "kv";

type Snapshot = { keys: Record<string, string | null> };

function readCurrent(): Record<string, string | null> {
  const current: Record<string, string | null> = {};
  if (typeof localStorage === "undefined") return current;
  for (const key of DEVICE_KEY_LIST) current[key] = localStorage.getItem(key);
  return current;
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function idbGet<T>(key: string): Promise<T | null> {
  if (typeof indexedDB === "undefined") return null;
  const db = await openDb();
  return await new Promise<T | null>((resolve, reject) => {
    const tx = db.transaction(STORE, "readonly");
    const req = tx.objectStore(STORE).get(key);
    req.onsuccess = () => resolve((req.result as T | undefined) ?? null);
    req.onerror = () => reject(req.error);
  });
}

async function idbPut(key: string, value: unknown): Promise<void> {
  if (typeof indexedDB === "undefined") return;
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, "readwrite");
    tx.objectStore(STORE).put(value, key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function adoptFarmDevsync(uid: string, farmId: string): Promise<void> {
  if (!uid || !farmId) return;
  const bases = ["stamps:v1", "outbox:v1", "files:v1"];
  for (const base of bases) {
    const ownerKey = base + "::" + uid;
    const farmKey = base + "::" + uid + "::" + farmId;
    const existing = await idbGet(farmKey);
    if (existing != null) continue;
    const legacy = await idbGet(ownerKey);
    if (legacy == null) continue;
    await idbPut(farmKey, legacy);
    await idbDelete(ownerKey);
  }
}

let enqueueChain: Promise<void> = Promise.resolve();

/**
 * FX-10: a device-store write persists its dirty rows to outbox:v1 at once, online or offline.
 * Reads only localStorage and IndexedDB and never POSTs; the device task still does every send.
 * Calls are chained so two quick saves can't write the outbox out of order.
 */
function enqueueDirtyNow(): Promise<void> {
  enqueueChain = enqueueChain.then(async () => {
    if (typeof localStorage === "undefined") return;
    try {
      const owner = liveOwner();
      const farm = liveFarm();
      const OUTBOX_KEY = scopedFor(OUTBOX_BASE, owner, farm);
      const STAMP_KEY = scopedFor(STAMP_BASE, owner, farm);
      const bag = parseDeviceStorage(readCurrent());
      const stamps = (await idbGet<StampBook>(STAMP_KEY)) ?? {};
      const stored = (await idbGet<DeviceRecord[]>(OUTBOX_KEY)) ?? [];
      const flagged = readFlagStores((key) => localStorage.getItem(key));
      const live = recordsFromBag(bag, { skipYieldFields: readMigratedYieldIds() });
      const next = outboxAfterWrite(live, stamps, stored, flagged, new Date().toISOString());
      if (next) await idbPut(OUTBOX_KEY, next);
    } catch {
      /* best effort: the next online run recomputes the same rows from stamps */
    }
  });
  return enqueueChain;
}

function announce() {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new Event("fv-plan-evidence"));
  window.dispatchEvent(new Event("fv-soil"));
  window.dispatchEvent(new Event("fv-lab-tests"));
  window.dispatchEvent(new Event("fv-device-stores"));
  window.dispatchEvent(new Event("fv-wx"));
}

function applyBag(current: Record<string, string | null>, bag: DeviceBag) {
  const writes = changedWrites(current, bag);
  if (typeof localStorage === "undefined") return writes;
  for (const write of writes) localStorage.setItem(write.key, write.value);
  return writes;
}

async function rememberSnapshot(deviceId: string, keys: Record<string, string | null>): Promise<boolean> {
  const existing = await idbGet<Snapshot>(SNAPSHOT_IDB_KEY);
  const snapshot = takeSnapshot(existing, { keys });
  if (!existing) await idbPut(SNAPSHOT_IDB_KEY, snapshot);
  const id = snapshotId(deviceId, snapshot.keys);
  const saved = await saveDeviceSnapshot({ data: { id, deviceId, keys: snapshot.keys, farmId: readActiveFarmId(liveOwner()) } });
  return saved.ok;
}

/** Puts a picked body back into the same key and queues it. */
export function applyDevicePick(collection: string, recordId: string, body: any): void {
  if (!collection.startsWith("device-") || typeof localStorage === "undefined") return;
  const store = collection.slice("device-".length);
  const current = readCurrent();
  const prev = parseDeviceStorage(current);
  const next = upsertLive(prev, {
    store,
    id: recordId,
    fieldId: "",
    body,
    updatedAt: new Date().toISOString(),
    deletedAt: null,
  });
  applyBag(current, next);
  noteDeviceWrite();
}

/** Signed-in editors. The scheduler runs this every 20 seconds, on online, and after a save. */
export function startDeviceSync(): () => void {
  if (typeof window === "undefined") return () => undefined;
  let dead = false;
  const stop = registerTask({
    name: "device",
    interval: 20000,
    cap: 5 * 60 * 1000,
    run: async () => {
      if (dead) return { ok: true };
      if (typeof navigator !== "undefined" && navigator.onLine === false) return { ok: true, offline: true };
      const startOwner = liveOwner();
      const startFarm = liveFarm();
      const STAMP_KEY = scopedFor(STAMP_BASE, startOwner, startFarm);
      const OUTBOX_KEY = scopedFor(OUTBOX_BASE, startOwner, startFarm);
      const FILE_KEY = scopedFor(FILE_BASE, startOwner, startFarm);
      try {
        await adoptDevsyncLegacy();
        await adoptFarmDevsync(startOwner, startFarm);
        const device = await ensureDevice();
        const keys = snapshotKeys(readCurrent());
        const snapped = await rememberSnapshot(device.id, keys);
        if (!snapped) return { ok: false, errorKind: "device", status: 0, retryIn: 90_000 };
        if (liveOwner() !== startOwner || liveFarm() !== startFarm) return { ok: true };
        const current = readCurrent();
        const bag = parseDeviceStorage(current);
        const stamps = (await idbGet<StampBook>(STAMP_KEY)) ?? {};
        const outbox = (await idbGet<DeviceRecord[]>(OUTBOX_KEY)) ?? [];
        const flagged = readFlagStores((key) => localStorage.getItem(key));
        const now = new Date().toISOString();
        const skipYieldFields = readMigratedYieldIds();
        const live = recordsFromBag(bag, { skipYieldFields });
        const send = rowsForUpload(live, stamps, outbox, flagged, now);
        const edited = editedKeys(send, stamps);
        if (liveOwner() !== startOwner || liveFarm() !== startFarm) return { ok: true };
        if (send.length > 0) await idbPut(OUTBOX_KEY, send);
        let returned: DeviceRecord[] = [];
        const chunks = send.length === 0 ? [[]] : recordChunks(send);
        for (const chunk of chunks) {
          if (liveOwner() !== startOwner || liveFarm() !== startFarm) return { ok: true };
          const result = await syncDeviceRecords({ data: { records: chunk, deviceId: device.id, farmId: readActiveFarmId(liveOwner()) } });
          if (!result.ok) return { ok: false, errorKind: "device", status: 0, retryIn: 90_000 };
          returned = result.records;
        }
        if (liveOwner() !== startOwner || liveFarm() !== startFarm) return { ok: true };
        const known = (await idbGet<Record<string, string>>(FILE_KEY)) ?? {};
        let filesOk = true;
        const files = labFilesFromReports(bag.reports);
        for (const report of bag.reports) {
          const reportId = typeof report.id === "string" ? report.id : "";
          if (!reportId || files.some((file) => file.reportId === reportId)) continue;
          const fileId = typeof report.fileId === "string" ? report.fileId : "";
          if (!fileId) continue;
          const data = await getLabFileLocal(fileId);
          if (!data) continue;
          const fileName = typeof report.fileName === "string" ? report.fileName : "";
          files.push({ reportId, fileName, data });
        }
        for (const file of files) {
          const mark = hashText(file.data);
          if (known[file.reportId] === mark) continue;
          const put = await putLabFile({ data: { ...file, updatedAt: now, farmId: readActiveFarmId(liveOwner()) } });
          if (!put.ok) { filesOk = false; continue; }
          known[file.reportId] = mark;
        }
        if (liveOwner() !== startOwner || liveFarm() !== startFarm) return { ok: true };
        await idbPut(FILE_KEY, known);
        const stamped = commitSent(stamps, send);
        await idbPut(STAMP_KEY, stamped);
        await idbPut(OUTBOX_KEY, []);
        for (const row of storesToFlag(live, returned, { filesOk, already: flagged })) {
          localStorage.setItem(devsyncFlagKey(row.store), flagValue(row.count, now));
        }
        const fresh = readCurrent();
        const freshBag = parseDeviceStorage(fresh);
        const pending = rowsForUpload(recordsFromBag(freshBag, { skipYieldFields }), stamped, [], readFlagStores((key) => localStorage.getItem(key)), now);
        if (pending.length > 0) {
          kick("device");
          return { ok: true };
        }
        if (liveOwner() !== startOwner || liveFarm() !== startFarm) return { ok: true };
        const localRows = recordsFromBag(freshBag, { skipYieldFields }).map((rec) => {
          const stamp = stamped[rec.store + "\t" + rec.id];
          return stamp ? { ...rec, updatedAt: stamp.at, deletedAt: null } : rec;
        });
        const merged = mergeDeviceRecords(localRows, returned);
        const mergedBag = bagFromRecords(freshBag, merged.records);
        if (liveOwner() !== startOwner || liveFarm() !== startFarm) return { ok: true };
        const writes = applyBag(fresh, mergedBag);
        const after = commitSent(stamped, merged.records);
        await idbPut(STAMP_KEY, after);
        for (const conflict of conflictsToLog(merged.conflicts, edited)) {
          if (conflict.store === "plan-yield") continue;
          saveConflict({
            recordId: conflict.id,
            collection: "device-" + conflict.store,
            local: { value: conflict.local.body, updatedAt: conflict.local.updatedAt, author: "This device" },
            remote: { value: conflict.remote.body, updatedAt: conflict.remote.updatedAt, author: "Another device" },
          }, true);
        }
        dropYieldLookConflicts();
        if (writes.length > 0) announce();
        return { ok: true };
      } catch (err) {
        if (isUnreachable(err)) return { ok: false, errorKind: "device", status: 0, retryIn: 90_000 };
        return { ok: false, errorKind: "device", status: 0 };
      }
    },
  });
  const off = onDeviceWrite(() => {
    void enqueueDirtyNow();
    kick("device");
  });
  return () => {
    dead = true;
    off();
    stop();
  };
}
