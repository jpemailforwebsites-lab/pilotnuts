import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { blankField } from "./doc.ts";
import { fieldStage } from "./phenology.ts";
import { completeBackupFile, mergeRows, restoreFieldOps } from "./order-5a.ts";
import { saveSeasonTarget, seasonTable, stripModel } from "./season-plan.ts";
import {
  DEVICE_KEY_LIST,
  DEVICE_KEYS,
  SNAPSHOT_IDB_KEY,
  bagFromRecords,
  changedWrites,
  commitSent,
  countByStore,
  devsyncFlagKey,
  flagValue,
  labFilesFromReports,
  mergeDeviceRecords,
  parseDeviceStorage,
  readFlagStores,
  recordChunks,
  recordsFromBag,
  rowsForUpload,
  snapshotId,
  snapshotKeys,
  stampKey,
  storesToFlag,
  takeSnapshot,
  type DeviceRecord,
  type StampBook,
} from "./device-records.ts";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");

const PDF = "data:application/pdf,r5-test-pdf";

function r5Storage(): Record<string, string | null> {
  const current: Record<string, string | null> = {};
  for (const key of DEVICE_KEY_LIST) current[key] = null;
  current[DEVICE_KEYS["plan-target"]] = JSON.stringify({
    "R5 Test|2026|field|N": 40,
    "R5 Test|2026|field|P": 18,
    "R5 Test|2026|field|K": 70,
    "R5 Test|2026|cab|N": 40,
  });
  current[DEVICE_KEYS["plan-yield"]] = JSON.stringify({ "R5 Test|2025|cab": 4.2 });
  current[DEVICE_KEYS["lab-report"]] = JSON.stringify({
    reports: [
      {
        id: "soil-r5", fieldId: "R5 Test", scopeId: "field", kind: "soil", tissue: "", timing: "",
        date: "2026-03-01", lab: "Valley", method: "Olsen", depth: "0-12",
        fileName: "soil.pdf", fileData: PDF,
        results: [{ nutrient: "N", value: "12", unit: "ppm" }], savedAt: "2026-03-01",
      },
      {
        id: "pet-r5", fieldId: "R5 Test", scopeId: "cab", kind: "tissue", tissue: "petiole", timing: "bloom",
        date: "2026-05-20", lab: "Valley", method: "Lab", depth: "",
        fileName: "bloom.pdf", fileData: "",
        results: [{ nutrient: "N", value: "1.1", unit: "%" }], savedAt: "2026-05-20",
      },
    ],
    jars: [{
      fieldId: "R5 Test", scopeId: "field", unit: "%", sand: "40", silt: "40", clay: "20",
      note: "jar texture", started: "2026-04-01", clear: true, status: "saved", texture: "Loam", savedAt: "2026-04-01",
    }],
  });
  current[DEVICE_KEYS.soil] = JSON.stringify({
    readings: [{ id: "rd-r5", fieldId: "R5 Test", zoneId: "", side: "soil", element: "N", value: 22, method: "Lab", date: "2026-03-01", status: "logged", test: "" }],
    tests: [], notes: [], dismissed: [], labs: [], runs: [], results: [],
  });
  current[DEVICE_KEYS.cabinet] = JSON.stringify([{ id: "cab-r5", name: "Barn", place: "Shed", color: "#9a8560" }]);
  current[DEVICE_KEYS["cabinet-place"]] = JSON.stringify({ "prod-r5": "cab-r5" });
  current[DEVICE_KEYS["cabinet-order"]] = JSON.stringify(["prod-r5"]);
  current[DEVICE_KEYS.supplier] = JSON.stringify([{ id: "sup-r5", name: "Valley Supply" }]);
  current[DEVICE_KEYS.location] = JSON.stringify([{ id: "loc-r5", name: "Pump house" }]);
  current[DEVICE_KEYS.rei] = JSON.stringify({ "prod-r5": { reiHours: 12, phiDays: 1 } });
  current[DEVICE_KEYS.clearance] = JSON.stringify({ "R4 Test": { reiUntil: "2026-06-01", phiUntil: null } });
  current[DEVICE_KEYS.reorder] = JSON.stringify({ "prod-r5": 5 });
  current[DEVICE_KEYS.greenhouse] = JSON.stringify([{ id: "gh-r6", name: "House 1" }]);
  return current;
}

function memoryServer() {
  const records = new Map<string, DeviceRecord>();
  const snapshots = new Map<string, { id: string; deviceId: string; keys: unknown }>();
  const files = new Map<string, { reportId: string; fileName: string; data: string; updatedAt: string }>();
  return {
    records, snapshots, files,
    sync(incoming: DeviceRecord[]) {
      for (const rec of incoming.slice(0, 400)) {
        const key = stampKey(rec.store, rec.id);
        const prev = records.get(key);
        if (!prev || Date.parse(rec.updatedAt) > Date.parse(prev.updatedAt)) records.set(key, { ...rec, body: rec.body ?? {} });
      }
      return [...records.values()];
    },
    snap(id: string, deviceId: string, keys: unknown) {
      if (!snapshots.has(id)) snapshots.set(id, { id, deviceId, keys });
      return { ok: true as const, id };
    },
  };
}

function phone(current: Record<string, string | null>) {
  return {
    current,
    stamps: {} as StampBook,
    outbox: [] as DeviceRecord[],
    flagged: new Set<string>(),
    flags: {} as Record<string, string>,
    snapshot: null as { keys: Record<string, string | null> } | null,
  };
}

function tick(state: ReturnType<typeof phone>, srv: ReturnType<typeof memoryServer>, deviceId: string, now: string, online: boolean) {
  const keys = snapshotKeys(state.current);
  const snapshot = takeSnapshot(state.snapshot, { keys });
  state.snapshot = snapshot;
  const bag = parseDeviceStorage(state.current);
  const live = recordsFromBag(bag);
  const send = rowsForUpload(live, state.stamps, state.outbox, state.flagged, now);
  if (!online) {
    state.outbox = send;
    return { send, returned: [] as DeviceRecord[], conflicts: [] as { store: string; id: string }[] };
  }
  srv.snap(snapshotId(deviceId, snapshot.keys), deviceId, snapshot.keys);
  const chunks = send.length === 0 ? [[]] : recordChunks(send);
  let returned: DeviceRecord[] = [];
  for (const chunk of chunks) returned = srv.sync(chunk);
  let filesOk = true;
  for (const file of labFilesFromReports(bag.reports)) {
    const prev = srv.files.get(file.reportId);
    if (!prev || Date.parse(now) >= Date.parse(prev.updatedAt)) srv.files.set(file.reportId, { ...file, updatedAt: now });
  }
  state.stamps = commitSent(state.stamps, send);
  state.outbox = [];
  for (const row of storesToFlag(live, returned, { filesOk, already: state.flagged })) {
    state.flagged.add(row.store);
    state.flags[devsyncFlagKey(row.store)] = flagValue(row.count, now);
  }
  const localRows = live.map((rec) => {
    const stamp = state.stamps[stampKey(rec.store, rec.id)];
    return stamp ? { ...rec, updatedAt: stamp.at, deletedAt: null } : rec;
  });
  const merged = mergeDeviceRecords(localRows, returned);
  const next = bagFromRecords(bag, merged.records);
  for (const write of changedWrites(state.current, next)) state.current[write.key] = write.value;
  state.stamps = commitSent(state.stamps, merged.records);
  return { send, returned, conflicts: merged.conflicts };
}

function bagOf(state: ReturnType<typeof phone>) {
  return parseDeviceStorage(state.current);
}

test("A two devices share R5 Test settings and a newer edit or delete wins", () => {
  const srv = memoryServer();
  const a = phone(r5Storage());
  tick(a, srv, "device-a", "2026-11-14T12:00:00.000Z", true);
  const b = phone(Object.fromEntries(DEVICE_KEY_LIST.map((key) => [key, null])));
  tick(b, srv, "device-b", "2026-11-14T12:00:01.000Z", true);
  const bag = bagOf(b);
  assert.equal(bag.targets["R5 Test|2026|field|N"], 40);
  assert.equal(bag.targets["R5 Test|2026|field|P"], 18);
  assert.equal(bag.targets["R5 Test|2026|field|K"], 70);
  assert.equal(bag.yields["R5 Test|2025|cab"], 4.2);
  assert.equal(bag.reports.length, 2);
  assert.equal(bag.reports.find((row) => row.id === "pet-r5")?.timing, "bloom");
  assert.equal(bag.jars[0]?.texture, "Loam");
  assert.equal(bag.readings[0]?.value, 22);
  assert.equal(bag.cabinets[0]?.name, "Barn");
  assert.equal(bag.placement["prod-r5"], "cab-r5");
  assert.equal(bag.suppliers[0]?.name, "Valley Supply");
  assert.equal(bag.locations[0]?.name, "Pump house");
  assert.equal((bag.rei["prod-r5"] as { reiHours: number }).reiHours, 12);
  assert.equal(bag.reorder["prod-r5"], 5);
  assert.equal(bag.clearance["R4 Test"] != null, true);
  const stored = bag.reports.find((row) => row.id === "soil-r5");
  assert.equal(stored?.fileData, undefined);
  assert.equal(stored?.hasFile, true);
  assert.equal(JSON.stringify(bag.reports).includes(PDF), false);
  assert.equal(srv.files.get("soil-r5")?.data, PDF);
  bag.targets["R5 Test|2026|field|N"] = 44;
  b.current[DEVICE_KEYS["plan-target"]] = JSON.stringify(bag.targets);
  tick(b, srv, "device-b", "2026-11-14T12:01:00.000Z", true);
  tick(a, srv, "device-a", "2026-11-14T12:01:01.000Z", true);
  assert.equal(bagOf(a).targets["R5 Test|2026|field|N"], 44);
  const jars = bagOf(a).jars.filter((row) => !(row.fieldId === "R5 Test" && row.scopeId === "field"));
  const evidence = JSON.parse(a.current[DEVICE_KEYS["lab-report"]] as string) as { reports: unknown[]; jars: unknown[] };
  evidence.jars = jars;
  a.current[DEVICE_KEYS["lab-report"]] = JSON.stringify(evidence);
  tick(a, srv, "device-a", "2026-11-14T12:02:00.000Z", true);
  tick(b, srv, "device-b", "2026-11-14T12:02:01.000Z", true);
  assert.equal(bagOf(b).jars.length, 0);
  assert.equal(a.current[DEVICE_KEYS["lab-report"]] != null, true);
  const tomb = srv.records.get(stampKey("jar", "R5 Test|field"));
  assert.equal(typeof tomb?.deletedAt, "string");
});

test("B a cleared phone pulls the rows back, including the lab file, and keeps the snapshot", () => {
  const srv = memoryServer();
  const a = phone(r5Storage());
  tick(a, srv, "device-a", "2026-11-14T12:00:00.000Z", true);
  assert.equal(srv.snapshots.size, 1);
  const cleared = phone(Object.fromEntries(DEVICE_KEY_LIST.map((key) => [key, null])));
  tick(cleared, srv, "device-a", "2026-11-14T13:00:00.000Z", true);
  assert.equal(bagOf(cleared).targets["R5 Test|2026|field|N"], 40);
  assert.equal(bagOf(cleared).cabinets[0]?.name, "Barn");
  assert.equal(JSON.stringify(bagOf(cleared).reports).includes(PDF), false);
  assert.equal(srv.files.get("soil-r5")?.data, PDF);
  assert.equal(srv.snapshots.size >= 1, true);
});

test("C three reloads do not add rows or snapshots, and the old keys stay", () => {
  const srv = memoryServer();
  const a = phone(r5Storage());
  const before = { ...a.current };
  tick(a, srv, "device-a", "2026-11-14T12:00:00.000Z", true);
  const once = countByStore([...srv.records.values()]);
  const snaps = srv.snapshots.size;
  const second = tick(a, srv, "device-a", "2026-11-14T12:05:00.000Z", true);
  const third = tick(a, srv, "device-a", "2026-11-14T12:10:00.000Z", true);
  assert.equal(second.send.length, 0);
  assert.equal(third.send.length, 0);
  assert.deepEqual(countByStore([...srv.records.values()]), once);
  assert.equal(srv.snapshots.size, snaps);
  for (const key of DEVICE_KEY_LIST) {
    if (before[key] != null) assert.equal(a.current[key] != null, true, key);
  }
  assert.equal(a.flagged.has("plan-target"), true);
});

test("D an interrupted first run finishes on the next load without duplicating rows", () => {
  const srv = memoryServer();
  const a = phone(r5Storage());
  const keys = snapshotKeys(a.current);
  a.snapshot = takeSnapshot(a.snapshot, { keys });
  assert.equal(SNAPSHOT_IDB_KEY, "premigrate:v1");
  srv.snap(snapshotId("device-a", a.snapshot.keys), "device-a", a.snapshot.keys);
  const live = recordsFromBag(parseDeviceStorage(a.current));
  const send = rowsForUpload(live, a.stamps, [], a.flagged, "2026-11-14T12:00:00.000Z");
  const chunks = recordChunks(send);
  assert.equal(chunks.length > 1 || send.length <= 400, true);
  srv.sync(chunks[0] ?? []);
  assert.equal(a.flagged.size, 0);
  const partial = srv.records.size;
  tick(a, srv, "device-a", "2026-11-14T12:00:05.000Z", true);
  const ids = new Set([...srv.records.values()].map((rec) => stampKey(rec.store, rec.id)));
  assert.equal(ids.size, srv.records.size);
  assert.equal(srv.records.size >= partial, true);
  assert.equal(srv.records.size, live.length);
  tick(a, srv, "device-a", "2026-11-14T12:00:10.000Z", true);
  assert.equal(srv.records.size, live.length);
});

test("E offline edits to a target and a cabinet upload when the phone is back", () => {
  const srv = memoryServer();
  const a = phone(r5Storage());
  tick(a, srv, "device-a", "2026-11-14T12:00:00.000Z", true);
  const b = phone(Object.fromEntries(DEVICE_KEY_LIST.map((key) => [key, null])));
  tick(b, srv, "device-b", "2026-11-14T12:00:01.000Z", true);
  const targets = { ...bagOf(a).targets, "R5 Test|2026|field|K": 66 };
  a.current[DEVICE_KEYS["plan-target"]] = JSON.stringify(targets);
  const cabinets = bagOf(a).cabinets.map((row) => row.id === "cab-r5" ? { ...row, name: "South barn" } : row);
  a.current[DEVICE_KEYS.cabinet] = JSON.stringify(cabinets);
  const queued = tick(a, srv, "device-a", "2026-11-14T12:03:00.000Z", false);
  assert.equal(queued.send.length >= 2, true);
  assert.equal(srv.records.get(stampKey("plan-target", "R5 Test|2026|field|K"))?.body && (srv.records.get(stampKey("plan-target", "R5 Test|2026|field|K"))!.body as { lbPerAc: number }).lbPerAc, 70);
  tick(a, srv, "device-a", "2026-11-14T12:04:00.000Z", true);
  tick(b, srv, "device-b", "2026-11-14T12:04:01.000Z", true);
  assert.equal(bagOf(b).targets["R5 Test|2026|field|K"], 66);
  assert.equal(bagOf(b).cabinets.find((row) => row.id === "cab-r5")?.name, "South barn");
});

test("F export then restore still merges and does not drop device keys", () => {
  const file = completeBackupFile(
    { fields: [{ id: "R6 Test", version: 2, name: "R6 Test" }] },
    [{ id: "send-r6" }],
    [{ id: "move-r6" }],
    [{ id: "lot-r6" }],
  );
  assert.equal(file.kind, "fieldview-backup");
  assert.equal((file.sends as { id: string }[])[0]?.id, "send-r6");
  const merged = mergeRows(
    [{ id: "R6 Test", name: "stay" }],
    [{ id: "R6 Test", name: "incoming" }, { id: "R4 Test", name: "added" }],
  );
  assert.equal(merged.find((row) => row.id === "R6 Test")?.name, "stay");
  assert.equal(merged.find((row) => row.id === "R4 Test")?.name, "added");
  const ops = restoreFieldOps([{ id: "R5 Test", version: 1 }], [{ type: "field.create", fieldId: "R5 Test" }]);
  assert.equal(ops.length, 0);
  const fresh = restoreFieldOps([{ id: "R6 Test", version: 2 }], []);
  assert.equal(fresh[0]?.type, "field.replace");
  assert.equal(fresh[0]?.fieldId, "R6 Test");
  const book = read("../../components/field/use-book.ts");
  assert.match(book, /completeBackupFile\(book, readSendLog\(\), readStoredLedger\(\), readStoredLots\(\)\)/);
  assert.match(book, /mergeRows\(readSendLog\(\)/);
  const src = [
    read("./device-records.ts"),
    read("./device-sync.ts"),
    read("./device-sync-client.ts"),
    read("./device-queue.ts"),
  ].join("\n");
  assert.doesNotMatch(src, /localStorage\.removeItem|localStorage\.clear\(/);
  const sql = read("../../../migrations/0016_device_records.sql");
  assert.match(sql, /create table if not exists device_records/);
  assert.match(sql, /create table if not exists device_snapshots/);
  assert.match(sql, /create table if not exists lab_files/);
  assert.doesNotMatch(sql, /\bdrop\b|\balter\b/i);
  const current = r5Storage();
  const writes = changedWrites(current, parseDeviceStorage(current));
  assert.equal(writes.length, 0);
  for (const key of DEVICE_KEY_LIST) assert.equal(key in current, true);
});

test("G an R6 Test plan round trip does not change Planned, Left, or the strips", () => {
  const store = new Map<string, string>();
  const localStorage = {
    getItem: (key: string) => (store.has(key) ? store.get(key)! : null),
    setItem: (key: string, value: string) => { store.set(key, String(value)); },
    removeItem: (key: string) => { store.delete(key); },
    clear: () => { store.clear(); },
    key: (index: number) => [...store.keys()][index] ?? null,
    get length() { return store.size; },
  };
  const prevLs = globalThis.localStorage;
  const prevWindow = globalThis.window;
  Object.defineProperty(globalThis, "localStorage", { value: localStorage, configurable: true });
  Object.defineProperty(globalThis, "window", { value: { localStorage, dispatchEvent: () => true }, configurable: true });
  try {
    const doc = blankField({
      id: "R6 Test", name: "R6 Test", rows: 2, vinesPerRow: 2, vineFt: 6, rowFt: 10, headlandFt: 0,
      lat: 34, lon: -120, elevationFt: 100, weatherZip: "93446", timezone: "America/Los_Angeles", property: "Ranch", now: "2026-03-01T12:00:00.000Z",
    });
    saveSeasonTarget("R6 Test", 2026, "field", "N", 36);
    saveSeasonTarget("R6 Test", 2026, "field", "P", 14);
    saveSeasonTarget("R6 Test", 2026, "field", "K", 60);
    const stage = fieldStage(doc, 2026) ?? "Shoot";
    const snap = () => seasonTable(doc, "field", 2026).filter((row) => row.nutrient === "N" || row.nutrient === "P" || row.nutrient === "K").map((row) => ({
      nutrient: row.nutrient,
      planned: row.plannedLb,
      left: row.leftLb,
      strip: stripModel(row, stage, "wine"),
    }));
    const before = snap();
    const current: Record<string, string | null> = {};
    for (const key of DEVICE_KEY_LIST) current[key] = localStorage.getItem(key);
    const srv = memoryServer();
    const a = phone(current);
    tick(a, srv, "device-a", "2026-11-14T12:00:00.000Z", true);
    tick(a, srv, "device-a", "2026-11-14T12:00:02.000Z", true);
    for (const [key, value] of Object.entries(a.current)) {
      if (value == null) continue;
      localStorage.setItem(key, value);
    }
    assert.deepEqual(snap(), before);
    assert.equal(before.every((row) => row.planned != null), true);
  } finally {
    Object.defineProperty(globalThis, "localStorage", { value: prevLs, configurable: true });
    Object.defineProperty(globalThis, "window", { value: prevWindow, configurable: true });
  }
});

test("server sync refuses a viewer and keeps at most 400 records per call", () => {
  const src = read("./device-sync.ts");
  assert.match(src, /authMiddleware/);
  assert.match(src, /View only/);
  assert.match(src, /slice\(0, DEVICE_BATCH\)/);
  assert.match(src, /on conflict \(farm_id, store, id\) do update/);
  assert.match(src, /where device_records\.updated_at < excluded\.updated_at/);
  assert.match(src, /on conflict \(id\) do nothing/);
  assert.match(src, /where lab_files\.updated_at < excluded\.updated_at/);
  const client = read("./device-sync-client.ts");
  assert.match(client, /20000/);
  assert.match(client, /premigrate:v1|SNAPSHOT_IDB_KEY/);
  assert.match(client, /saveConflict/);
  assert.match(client, /devsyncFlagKey/);
  assert.match(read("./device-records.ts"), /fv\.devsync\.\$\{store\}\.v1/);
  const rows = Array.from({ length: 401 }, (_, index) => ({
    store: "plan-target",
    id: `R4 Test|2026|field|N${index}`,
    fieldId: "R4 Test",
    body: { lbPerAc: 1 },
    updatedAt: "2026-11-14T12:00:00.000Z",
    deletedAt: null,
  }));
  assert.equal(recordChunks(rows).length, 2);
  assert.equal(recordChunks(rows)[0]?.length, 400);
  assert.equal(readFlagStores((key) => key === devsyncFlagKey("plan-target") ? "1|2026-11-14T12:00:00.000Z" : null).has("plan-target"), true);
});

test("the same record on two phones keeps the newer body and lists the other", () => {
  const older: DeviceRecord = { store: "reorder", id: "prod-r4", fieldId: "", body: { level: 2 }, updatedAt: "2026-11-14T12:00:00.000Z", deletedAt: null };
  const newer: DeviceRecord = { store: "reorder", id: "prod-r4", fieldId: "", body: { level: 9 }, updatedAt: "2026-11-14T12:05:00.000Z", deletedAt: null };
  const merged = mergeDeviceRecords([older], [newer]);
  assert.equal((merged.records[0]?.body as { level: number }).level, 9);
  assert.equal(merged.conflicts.length, 1);
  assert.equal((merged.conflicts[0]?.local.body as { level: number }).level, 2);
  assert.equal(merged.conflicts[0]?.store, "reorder");
});
