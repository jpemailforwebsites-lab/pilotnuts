import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { buildLocalBackup } from "../backup/export-local.ts";
import { NOT_A_BACKUP, planRestore, previewBackup, previewLine } from "../backup/restore-local.ts";
import {
  DEVICE_KEYS,
  bagFromRecords,
  changedWrites,
  commitSent,
  mergeDeviceRecords,
  parseDeviceStorage,
  recordsFromBag,
  rowsForUpload,
  stampKey,
  type DeviceRecord,
  type StampBook,
} from "./device-records.ts";
import { LEDGER_STORAGE_KEY } from "../stock/ledger.ts";
import { PHONE_JOURNAL_KEY } from "../sync/phone-keep.ts";
import { WX_MODULE_KEY } from "./wx-module.ts";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");

const UNSET = { windMinMph: null, windMaxMph: null, sulfurMaxF: null, heatWatchF: null, heatSevereF: null, frostWatchF: null, freezeF: null, tissueF: null };

function wxJson(thresholds: Record<string, number | null>, rains: unknown[]) {
  return JSON.stringify({ thresholds, rains });
}

function phone(raw: string | null) {
  const current: Record<string, string | null> = {};
  for (const key of Object.values(DEVICE_KEYS)) current[key] = null;
  current[WX_MODULE_KEY] = raw;
  return { current, stamps: {} as StampBook };
}

function exchange(left: ReturnType<typeof phone>, right: ReturnType<typeof phone>, server: Map<string, DeviceRecord>, now: string) {
  const bag = parseDeviceStorage(left.current);
  const live = recordsFromBag(bag);
  const send = rowsForUpload(live, left.stamps, [], new Set(), now);
  for (const rec of send) {
    const key = stampKey(rec.store, rec.id);
    const prev = server.get(key);
    if (!prev || Date.parse(rec.updatedAt) >= Date.parse(prev.updatedAt)) server.set(key, rec);
  }
  left.stamps = commitSent(left.stamps, send);
  const localRows = live.map((rec) => {
    const stamp = left.stamps[stampKey(rec.store, rec.id)];
    return stamp ? { ...rec, updatedAt: stamp.at, deletedAt: null } : rec;
  });
  const merged = mergeDeviceRecords(localRows, [...server.values()]);
  const next = bagFromRecords(bag, merged.records);
  for (const write of changedWrites(left.current, next)) left.current[write.key] = write.value;
  void right;
}

test("rain logs from two phones merge, and thresholds round-trip", () => {
  const rainA = { inches: 0.2, at: "2026-11-15T08:00:00.000Z", scope: "R6", unit: "in", source: "gauge" };
  const rainB = { inches: 0.4, at: "2026-11-15T09:00:00.000Z", scope: "R6", unit: "in", source: "gauge" };
  const a = phone(wxJson({ ...UNSET, frostWatchF: 32 }, [rainA]));
  const b = phone(wxJson({ ...UNSET }, [rainB]));
  const server = new Map<string, DeviceRecord>();
  exchange(a, b, server, "2026-11-15T10:00:00.000Z");
  exchange(b, a, server, "2026-11-15T10:00:01.000Z");
  exchange(a, b, server, "2026-11-15T10:00:02.000Z");
  exchange(b, a, server, "2026-11-15T10:00:03.000Z");
  for (const side of [a, b]) {
    const module = JSON.parse(side.current[WX_MODULE_KEY] || "{}") as { thresholds: { frostWatchF: number | null }; rains: { inches: number; at: string }[] };
    assert.equal(module.thresholds.frostWatchF, 32);
    assert.deepEqual(module.rains.map((rain) => rain.at).sort(), [rainA.at, rainB.at]);
    assert.deepEqual(module.rains.map((rain) => rain.inches).sort(), [0.2, 0.4]);
  }
  const same = { inches: 0.2, at: "2026-11-15T08:00:00.000Z", scope: "R6", unit: "in", source: "gauge" };
  const newer = { inches: 0.5, at: "2026-11-15T08:00:00.000Z", scope: "R6", unit: "in", source: "gauge" };
  const local = recordsFromBag(parseDeviceStorage(phone(wxJson(UNSET, [same])).current))
    .filter((rec) => rec.store === "wx-module" && rec.id !== "thresholds")
    .map((rec) => ({ ...rec, updatedAt: "2026-11-15T10:00:00.000Z" }));
  const remote = recordsFromBag(parseDeviceStorage(phone(wxJson(UNSET, [newer])).current))
    .filter((rec) => rec.store === "wx-module" && rec.id !== "thresholds")
    .map((rec) => ({ ...rec, updatedAt: "2026-11-15T11:00:00.000Z" }));
  const kept = mergeDeviceRecords(local, remote).records.find((rec) => rec.id !== "thresholds");
  assert.equal((kept?.body as { inches?: number })?.inches, 0.5);
  assert.equal(local[0]?.id, remote[0]?.id);
});

test("restore adds a backup into an empty book, then adds nothing the second time", () => {
  const field = { id: "R6", name: "R6 Test", updatedAt: "2026-11-15T12:00:00.000Z", version: 2, scouts: [{ id: "walk-1", date: "2026-11-15" }] };
  const send = { id: "send-1", updatedAt: "2026-11-15T12:00:00.000Z", fieldId: "R6" };
  const stock = { id: "move-1", updatedAt: "2026-11-15T12:00:00.000Z", quantity: 4 };
  const file = buildLocalBackup({
    [PHONE_JOURNAL_KEY]: JSON.stringify({ rev: 1, state: { fields: [field], settings: { farmName: "Cedar Hill" } } }),
    [LEDGER_STORAGE_KEY]: JSON.stringify([stock]),
    [WX_MODULE_KEY]: wxJson({ ...UNSET, frostWatchF: 32 }, [{ inches: 0.2, at: "2026-11-15T08:00:00.000Z", scope: "R6", unit: "in", source: "gauge" }]),
    [DEVICE_KEYS.cabinet]: JSON.stringify([{ id: "cab-1", name: "Barn" }]),
    "fieldview.sends.v1": JSON.stringify([send]),
  });
  assert.equal(file.kind, "fieldview-backup");
  assert.equal(file.version, 1);
  assert.equal((file.fields as { id: string }[])[0]?.id, "R6");
  assert.equal((file.stock as { id: string }[])[0]?.id, "move-1");
  assert.equal((file.wx as { thresholds: { frostWatchF: number } }).thresholds.frostWatchF, 32);
  assert.equal((file.device as Record<string, { id?: string }[]>)[DEVICE_KEYS.cabinet]?.[0]?.id, "cab-1");
  assert.match(read("../backup/export-local.ts"), /fieldview-backup-\$\{new Date\(\)\.toISOString\(\)\.slice\(0, 10\)\}\.json/);

  const empty = { fields: [] as Record<string, unknown>[], sends: [], stock: [], settings: { farmName: "" }, device: {} };
  const first = planRestore(empty, file);
  assert.equal(first.ok, true);
  if (!first.ok) return;
  assert.equal(first.changed, true);
  assert.equal(first.fields[0]?.name, "R6 Test");
  assert.equal(first.sends[0]?.id, "send-1");
  assert.equal(first.stock[0]?.id, "move-1");
  assert.equal((first.wx as { thresholds: { frostWatchF: number } }).thresholds.frostWatchF, 32);
  assert.equal(first.settings.farmName, "Cedar Hill");
  assert.equal(first.deviceWrites.some((write) => write.key === DEVICE_KEYS.cabinet), true);
  const looked = previewBackup(file, empty);
  assert.equal(looked.ok, true);
  if (!looked.ok) return;
  assert.equal(looked.fields.fresh, 1);
  assert.equal(looked.sends.fresh, 1);
  assert.equal(looked.stock.fresh, 1);
  assert.equal(looked.reports.fresh, 1);
  assert.equal(previewLine("Fields", looked.fields), "Fields · 1 found · 1 new · 0 already here");

  const device: Record<string, string | null> = {};
  for (const write of first.deviceWrites) device[write.key] = write.value;
  device[WX_MODULE_KEY] = JSON.stringify(first.wx);
  const second = planRestore({
    fields: first.fields,
    sends: first.sends,
    stock: first.stock,
    settings: first.settings,
    wx: first.wx,
    device,
  }, file);
  assert.equal(second.ok, true);
  if (!second.ok) return;
  assert.equal(second.changed, false);
  assert.equal(second.fieldsToSync.length, 0);
  const again = previewBackup(file, { ...file, fields: first.fields, sends: first.sends, stock: first.stock, device });
  assert.equal(again.ok && again.fields.fresh, 0);
  assert.equal(again.ok && again.sends.fresh, 0);
  assert.equal(again.ok && again.stock.fresh, 0);
  assert.equal(again.ok && again.reports.here, 1);
});

test("a newer backup record replaces an older one, and a junk file changes nothing", () => {
  const local = {
    fields: [{ id: "R6", name: "Old", updatedAt: "2026-11-14T00:00:00.000Z" }, { id: "R5", name: "Stay", updatedAt: "2026-11-14T00:00:00.000Z" }],
    stock: [{ id: "move-1", quantity: 1, updatedAt: "2026-11-14T00:00:00.000Z" }, { id: "move-keep", quantity: 9, updatedAt: "2026-11-14T00:00:00.000Z" }],
    sends: [{ id: "send-1", updatedAt: "2026-11-14T00:00:00.000Z" }],
  };
  const file = {
    kind: "fieldview-backup",
    version: 1,
    fields: [{ id: "R6", name: "New", updatedAt: "2026-11-15T00:00:00.000Z" }],
    stock: [{ id: "move-1", quantity: 3, updatedAt: "2026-11-15T00:00:00.000Z" }],
    sends: [{ id: "send-1", updatedAt: "2026-11-13T00:00:00.000Z", note: "older" }],
  };
  const plan = planRestore(local, file);
  assert.equal(plan.ok, true);
  if (!plan.ok) return;
  assert.equal(plan.fields.find((row) => row.id === "R6")?.name, "New");
  assert.equal(plan.fields.find((row) => row.id === "R5")?.name, "Stay");
  assert.equal(plan.stock.find((row) => row.id === "move-1")?.quantity, 3);
  assert.equal(plan.stock.find((row) => row.id === "move-keep")?.quantity, 9);
  assert.equal(plan.sends[0]?.note, undefined);
  const junk = planRestore(local, { hello: "not a backup" });
  assert.equal(junk.ok, false);
  if (junk.ok) return;
  assert.equal(junk.reason, NOT_A_BACKUP);
  assert.equal(local.fields[0]?.name, "Old");
  assert.equal(local.stock.length, 2);
  const controls = read("../../components/backup/BackupControls.tsx");
  const restore = read("../backup/restore-local.ts");
  assert.match(restore, /This isn't a FieldView backup/);
  assert.match(controls, /NOT_A_BACKUP/);
  assert.doesNotMatch(controls, /alert\(/);
  const copy = [
    read("./types.ts"),
    read("./phenology.ts"),
    read("./advance-mark.ts"),
    read("./budget-stage.ts"),
    read("../../components/field/tips-sheet.tsx"),
    read("../../components/field/soil-screen.tsx"),
  ].join("\n");
  assert.doesNotMatch(copy, /Set on Data|only Advance stage on Data|when Data advances|Only the Data page/);
  assert.match(copy, /On Plan\. Moves the block/);
});
