import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import {
  commitSent,
  conflictsToLog,
  editedKeys,
  isFastForwardDeviceConflict,
  mergeDeviceRecords,
  rowsForUpload,
  type DeviceRecord,
} from "./device-records.ts";
import { sweepFastForwardDeviceConflicts } from "./season-plan.ts";

// Same localStorage shim as fx1.test.ts (copied, not imported: importing a test file re-runs its tests).
const store = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", {
  configurable: true,
  value: {
    getItem: (key: string) => (store.has(key) ? store.get(key)! : null),
    setItem: (key: string, value: string) => { store.set(key, String(value)); },
    removeItem: (key: string) => { store.delete(key); },
    clear: () => { store.clear(); },
    key: (index: number) => [...store.keys()][index] ?? null,
    get length() { return store.size; },
  },
});

const F = "609a6786-fx6-test";
const ID = "df971719-fx6-l5";
const KEY = `lab-report\t${ID}`;
const T0 = "2026-11-18T04:49:35.000Z";
const T1 = "2026-11-18T06:56:23.000Z";
const NOW = "2026-11-18T14:48:00.000Z";
const LATER = "2026-11-18T14:48:01.000Z";
const LIST = "farm.outbox.conflicts.v1";
const FLAG = "farm.outbox.conflicts.fx6";

function body(lab: string, savedAt: string) {
  return { id: ID, fieldId: F, scopeId: "field", kind: "tissue", tissue: "petiole", timing: "bloom", season: 2027, date: "2027-05-27", lab, savedAt };
}

function row(lab: string, updatedAt: string): DeviceRecord {
  return { store: "lab-report", id: ID, fieldId: F, body: body(lab, updatedAt), updatedAt, deletedAt: null };
}

const W = row("FX-6 W", T0);
const X = row("FX-6 X", T1);
const flagged = () => new Set(["lab-report"]);

test("FX-6 1 Fast-forward logs nothing", () => {
  const stamps = commitSent({}, [W]);
  const send = rowsForUpload([W], stamps, [], flagged(), NOW);
  assert.equal(send.length, 0);
  const edited = editedKeys(send, stamps);
  assert.equal(edited.size, 0);
  const merged = mergeDeviceRecords([W], [X]);
  assert.equal(merged.records.length, 1);
  assert.equal(merged.records[0]?.body.lab, "FX-6 X");
  assert.equal(merged.records[0]?.updatedAt, T1);
  assert.equal(merged.conflicts.length, 1);
  assert.deepEqual(conflictsToLog(merged.conflicts, edited), []);
});

test("FX-6 2 A real edit still logs", () => {
  const stamps = commitSent({}, [W]);
  const E = row("FX-6 E", T0);
  const send = rowsForUpload([E], stamps, [], flagged(), NOW);
  assert.equal(send.length, 1);
  assert.equal(send[0]?.id, ID);
  assert.equal(send[0]?.updatedAt, NOW);
  const edited = editedKeys(send, stamps);
  assert.deepEqual([...edited], [KEY]);
  const sent = commitSent(stamps, send);
  const local = { ...E, updatedAt: sent[KEY]!.at };
  const merged = mergeDeviceRecords([local], [row("FX-6 X", LATER)]);
  assert.equal(merged.records[0]?.body.lab, "FX-6 X");
  const logged = conflictsToLog(merged.conflicts, edited);
  assert.equal(logged.length, 1);
  assert.equal(logged[0]?.local.body.lab, "FX-6 E");
  assert.equal(logged[0]?.remote.body.lab, "FX-6 X");
});

test("FX-6 3 The server echoing our edit logs nothing", () => {
  const stamps = commitSent({}, [W]);
  const E = row("FX-6 E", T0);
  const send = rowsForUpload([E], stamps, [], flagged(), NOW);
  const edited = editedKeys(send, stamps);
  assert.equal(edited.has(KEY), true);
  const echoed = { ...E, updatedAt: NOW };
  const merged = mergeDeviceRecords([echoed], [{ ...echoed }]);
  assert.equal(merged.conflicts.length, 0);
  assert.deepEqual(conflictsToLog(merged.conflicts, edited), []);
});

test("FX-6 4 Tombstones and unflagged re-sends", () => {
  const stamps = commitSent({}, [W]);
  const gone = rowsForUpload([], stamps, [], flagged(), NOW);
  assert.equal(gone.length, 1);
  assert.equal(gone[0]?.deletedAt, NOW);
  assert.equal(editedKeys(gone, stamps).has(KEY), true);
  const resend = rowsForUpload([W], stamps, [], new Set(), NOW);
  assert.equal(resend.length, 1);
  assert.equal(resend[0]?.updatedAt, T0);
  assert.equal(editedKeys(resend, stamps).size, 0);
  const merged = mergeDeviceRecords([W], [X]);
  assert.deepEqual(conflictsToLog(merged.conflicts, editedKeys(resend, stamps)), []);
});

test("FX-6 5 One-time sweep", () => {
  store.clear();
  const A = { recordId: "A", collection: "device-lab-report", local: { value: {}, updatedAt: T0, author: "This device" }, remote: { value: {}, updatedAt: T1, author: "Another device" } };
  const B = { recordId: "B", collection: "device-lab-report", local: { value: {}, updatedAt: T1, author: "This device" }, remote: { value: {}, updatedAt: T0, author: "Another device" } };
  const C = { recordId: "C", collection: "stock-bottle", local: { value: {}, updatedAt: T0, author: "This device" }, remote: { value: {}, updatedAt: T1, author: "Another device" } };
  const D = { recordId: "D", collection: "fields", local: { value: {}, updatedAt: T0, author: "This device" }, remote: { value: {}, updatedAt: T1, author: "Other device" } };
  const same = { ...A, recordId: "S", remote: { ...A.remote, updatedAt: T0 } };
  assert.deepEqual([A, B, C, D, same].map((r) => isFastForwardDeviceConflict(r)), [true, false, false, false, false]);
  localStorage.setItem(LIST, JSON.stringify([A, B, C, D]));
  assert.equal(sweepFastForwardDeviceConflicts(), 1);
  const ids = () => (JSON.parse(localStorage.getItem(LIST) || "[]") as ({ recordId?: string } | null)[]).map((r) => r?.recordId ?? null);
  assert.deepEqual(ids(), ["B", "C", "D"]);
  assert.equal(localStorage.getItem(FLAG), "1");
  const stored = JSON.parse(localStorage.getItem(LIST) || "[]") as unknown[];
  localStorage.setItem(LIST, JSON.stringify([...stored, { ...A, recordId: "A2" }]));
  assert.equal(sweepFastForwardDeviceConflicts(), 0);
  assert.deepEqual(ids(), ["B", "C", "D", "A2"]);
  localStorage.removeItem(FLAG);
  localStorage.setItem(LIST, JSON.stringify([null, 7, { recordId: "N", collection: "device-lab-report" }, A]));
  assert.equal(sweepFastForwardDeviceConflicts(), 1);
  assert.deepEqual(ids(), [null, null, "N"]);
  localStorage.removeItem(FLAG);
  localStorage.setItem(LIST, "{not json");
  assert.equal(sweepFastForwardDeviceConflicts(), 0);
  assert.equal(localStorage.getItem(LIST), "{not json");
  assert.equal(localStorage.getItem(FLAG), "1");
});

test("FX-6 6 Wiring (source check)", () => {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
  const walk = (dir: string, hits: string[] = []): string[] => {
    for (const name of readdirSync(dir)) {
      const path = join(dir, name);
      if (statSync(path).isDirectory()) walk(path, hits);
      else if (name.endsWith(".ts") || name.endsWith(".tsx")) hits.push(path);
    }
    return hits;
  };
  const client = readFileSync(join(root, "src/lib/field/device-sync-client.ts"), "utf8");
  assert.match(client, /const edited = editedKeys\(send, stamps\)/);
  assert.match(client, /of conflictsToLog\(merged\.conflicts, edited\)\)/);
  assert.doesNotMatch(client, /of merged\.conflicts\)/);
  assert.ok(client.includes('"Another device"') && client.includes('"This device"') && client.includes('"plan-yield"'));
  const app = readFileSync(join(root, "src/components/field/field-app.tsx"), "utf8");
  const listen = app.search(/addEventListener\(\s*["`]fv-outbox-conflict["'`]/);
  assert.ok(listen > 0, "conflict listener");
  const effect = app.slice(app.lastIndexOf("useEffect(", listen), listen);
  const sweep = effect.indexOf("sweepFastForwardDeviceConflicts()");
  const read = effect.indexOf("loadConflicts(");
  assert.ok(sweep >= 0 && read > sweep, "sweep runs first in the conflict effect");
  const files = walk(join(root, "src")).filter((path) => !path.endsWith(".test.ts"));
  for (const text of ["Same record edited on two devices. Pick one.", "Another device", "This device", "Keep this", "Needs a look", "Other device"]) {
    assert.ok(files.some((path) => readFileSync(path, "utf8").includes(text)), text);
  }
});
