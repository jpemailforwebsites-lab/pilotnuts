import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { mock, test } from "node:test";
import { onDeviceWrite } from "./device-queue.ts";
import {
  DEVICE_KEY_LIST,
  commitSent,
  outboxAfterWrite,
  parseDeviceStorage,
  recordsFromBag,
  rowsForUpload,
  stampKey,
  type DeviceRecord,
  type StampBook,
} from "./device-records.ts";
import { deleteReport, labEditOf, labEditUnchanged, saveReport, type LabReport } from "./plan-evidence.ts";
import { registerTask, resetSchedulerForTest, setLineForTest, syncDebug } from "../sync/scheduler.ts";

// Node shims: localStorage, plus window/document so the scheduler binds its focus / visibility listeners here.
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
const windowHandlers = new Map<string, () => void>();
const documentHandlers = new Map<string, () => void>();
Object.defineProperty(globalThis, "window", {
  configurable: true,
  value: {
    addEventListener: (type: string, fn: () => void) => { windowHandlers.set(type, fn); },
    removeEventListener: () => undefined,
    dispatchEvent: () => true,
  },
});
Object.defineProperty(globalThis, "document", {
  configurable: true,
  value: {
    visibilityState: "visible",
    addEventListener: (type: string, fn: () => void) => { documentHandlers.set(type, fn); },
    removeEventListener: () => undefined,
  },
});

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const KEY = "fv.plan.evidence.v1";
const FIELD = "fx10-throwaway-field";
const FIRST = "2026-11-19T03:58:01.703Z";
const EDIT1 = "2026-11-19T04:06:17.000Z";
const EDIT2 = "2026-11-19T04:12:28.816Z";
const ONLINE = "2026-11-19T04:20:00.000Z";
const LATER = "2026-11-19T04:30:00.000Z";

function report(id: string, lab: string, savedAt: string): LabReport {
  return {
    id,
    fieldId: FIELD,
    scopeId: "field",
    kind: "tissue",
    tissue: "petiole",
    timing: "bloom",
    date: "2026-05-28",
    lab,
    method: "",
    depth: "",
    fileName: "",
    fileData: "",
    results: [{ nutrient: "K", value: "1", unit: "%" }],
    savedAt,
    season: 2026,
  };
}

function rawReports(): LabReport[] {
  return (JSON.parse(store.get(KEY) ?? "{\"reports\":[]}") as { reports: LabReport[] }).reports;
}

/** What startDeviceSync / enqueueDirtyNow read: every device key from localStorage, flattened to records. */
function live(): DeviceRecord[] {
  const current: Record<string, string | null> = {};
  for (const key of DEVICE_KEY_LIST) current[key] = localStorage.getItem(key);
  return recordsFromBag(parseDeviceStorage(current));
}

function labRows(rows: readonly DeviceRecord[], id: string): DeviceRecord[] {
  return rows.filter((row) => row.store === "lab-report" && row.id === id);
}

/** A first online save: send, commit, clear the outbox, and flag the store (storesToFlag after a clean run). */
function firstSync(id: string): { stamps: StampBook; flagged: Set<string> } {
  const send = rowsForUpload(live(), {}, [], new Set(), FIRST);
  assert.equal(labRows(send, id).length, 1);
  return { stamps: commitSent({}, send), flagged: new Set(["lab-report"]) };
}

function micro(): Promise<void> {
  return Promise.resolve();
}

test("FX-10 A1 Hash-changing lab edit is sent even when the store is flagged", () => {
  store.clear();
  const id = "fx10-a1";
  const first = report(id, "R10 Lab", FIRST);
  saveReport(first);
  const { stamps, flagged } = firstSync(id);
  assert.equal(stamps[stampKey("lab-report", id)]?.at, FIRST);
  assert.equal(rowsForUpload(live(), stamps, [], flagged, ONLINE).length, 0, "same body on a flagged store sends nothing");

  saveReport(labEditOf(report(id, "R10 Lab renamed", EDIT1), first, EDIT1, false));
  const send = rowsForUpload(live(), stamps, [], flagged, ONLINE);
  const row = labRows(send, id)[0];
  assert.ok(row, "the edited lab is in the send list although lab-report is flagged");
  assert.equal(send.length, 1);
  assert.equal(row.updatedAt, ONLINE);
  assert.equal(row.deletedAt, null);
  assert.equal((row.body as { lab?: string }).lab, "R10 Lab renamed");
  assert.equal((row.body as { editedAt?: string }).editedAt, EDIT1);
  assert.equal((row.body as { savedAt?: string }).savedAt, FIRST);

  const after = commitSent(stamps, send);
  assert.equal(rowsForUpload(live(), after, [], flagged, LATER).length, 0, "once committed, the same body is not sent again");
});

test("FX-10 A2 Offline save leaves an outbox row; reconnect sends it", () => {
  store.clear();
  const id = "fx10-a2";
  let writes = 0;
  const off = onDeviceWrite(() => { writes += 1; });
  try {
    const first = report(id, "R10 Lab", FIRST);
    saveReport(first);
    const { stamps, flagged } = firstSync(id);

    // Offline: rename, then rename back. Each save notifies the device listener, which persists the outbox.
    const renamed = labEditOf(report(id, "R10 Lab offline", EDIT1), first, EDIT1, false);
    saveReport(renamed);
    let outbox = outboxAfterWrite(live(), stamps, [], flagged, EDIT1);
    assert.ok(outbox, "an offline edit writes the outbox");
    assert.equal(labRows(outbox, id).length, 1);
    assert.equal((labRows(outbox, id)[0]!.body as { lab?: string }).lab, "R10 Lab offline");

    const back = labEditOf(report(id, "R10 Lab", EDIT2), renamed, EDIT2, false);
    saveReport(back);
    outbox = outboxAfterWrite(live(), stamps, outbox, flagged, EDIT2);
    assert.ok(outbox);
    const queued = labRows(outbox, id);
    assert.equal(queued.length, 1, "the stored outbox is replaced, not appended");
    assert.equal((queued[0]!.body as { lab?: string }).lab, "R10 Lab");
    assert.equal((queued[0]!.body as { editedAt?: string }).editedAt, EDIT2);
    assert.equal(queued[0]!.updatedAt, EDIT2);
    assert.equal(writes, 3, "first save + two offline edits each notified the device listener");

    // Reconnect: the online run reads the persisted outbox, posts, commits, clears.
    const send = rowsForUpload(live(), stamps, outbox, flagged, ONLINE);
    assert.equal(send.length, 1);
    assert.equal(send[0]!.updatedAt, ONLINE);
    const stamped = commitSent(stamps, send);
    const stamp = stamped[stampKey("lab-report", id)]!;
    assert.equal(stamp.at, ONLINE, "commitSent moved stamp.at past the first ack");
    assert.equal((stamp.body as { editedAt?: string }).editedAt, EDIT2);
    assert.equal(rowsForUpload(live(), stamped, [], flagged, LATER).length, 0, "a second tick sends nothing");
    assert.equal(outboxAfterWrite(live(), stamped, [], flagged, LATER), null, "nothing dirty and an empty outbox: no IndexedDB write");

    // A lab created and deleted offline, never sent: the replaced outbox drops it instead of reviving it.
    const ghost: LabReport = { ...report("fx10-a2-ghost", "Ghost", EDIT1), results: [{ nutrient: "K", value: "2", unit: "%" }] };
    saveReport(ghost);
    const withGhost = outboxAfterWrite(live(), stamped, [], flagged, EDIT1);
    assert.equal(labRows(withGhost ?? [], ghost.id).length, 1);
    assert.equal(deleteReport(ghost.id), true);
    const cleared = outboxAfterWrite(live(), stamped, withGhost ?? [], flagged, EDIT2);
    assert.deepEqual(cleared, [], "the stale outbox is overwritten with an empty list");
    assert.equal(labRows(rowsForUpload(live(), stamped, cleared ?? [], flagged, ONLINE), ghost.id).length, 0);
  } finally {
    off();
  }

  // Wiring: the write listener persists the outbox (no POST, no online gate) before it kicks the device task.
  const client = read("./device-sync-client.ts");
  const start = client.indexOf("function enqueueDirtyNow(");
  assert.ok(start > 0, "enqueueDirtyNow is defined");
  const end = client.indexOf("\nfunction announce(", start);
  assert.ok(end > start, "enqueueDirtyNow sits right before announce");
  const body = client.slice(start, end);
  assert.match(body, /outboxAfterWrite\(live, stamps, stored, flagged, /);
  assert.match(body, /await idbPut\(OUTBOX_KEY, next\)/);
  assert.doesNotMatch(body, /syncDeviceRecords|putLabFile|saveDeviceSnapshot|rememberSnapshot|ensureDevice|navigator/);
  assert.match(client, /onDeviceWrite\(\(\) => \{\n    void enqueueDirtyNow\(\);\n    kick\("device"\);\n  \}\)/);
  assert.doesNotMatch(client, /onDeviceWrite\(\(\) => kick\("device"\)\)/);
});

test("FX-10 A3 Probe / reconnect re-arms device without an online event", async () => {
  resetSchedulerForTest();
  mock.timers.enable({ apis: ["setTimeout"] });
  try {
    setLineForTest(false);
    let runs = 0;
    const stop = registerTask({
      name: "device",
      interval: 20_000,
      cap: 5 * 60 * 1000,
      run: async () => {
        runs += 1;
        return { ok: true };
      },
    });
    assert.equal(syncDebug().tasks.device?.nextAt ?? 0, 0, "offline: only the probe is armed");
    assert.equal(syncDebug().timers, 1);

    // The line comes back but no `online` event fires (setLineForTest(null) does not call noteOnline).
    setLineForTest(null);
    mock.timers.tick(119_000);
    await micro();
    assert.equal(runs, 0);
    mock.timers.tick(1_000);
    await micro();
    mock.timers.tick(1);
    await micro();
    await micro();
    assert.equal(runs, 1, "the probe found the line up and re-armed device");
    assert.ok((syncDebug().tasks.device?.nextAt ?? 0) > 0, "device is back on its interval timer");

    // Focus and visibilitychange kick device, not only field (the next interval run is 20 s away).
    const focus = windowHandlers.get("focus");
    const visible = documentHandlers.get("visibilitychange");
    assert.ok(focus && visible, "the scheduler bound focus and visibilitychange");
    focus();
    mock.timers.tick(1);
    await micro();
    await micro();
    assert.equal(runs, 2, "focus ran device at once");
    visible();
    mock.timers.tick(1);
    await micro();
    await micro();
    assert.equal(runs, 3, "visibilitychange ran device at once");
    stop();
  } finally {
    resetSchedulerForTest();
    mock.timers.reset();
  }
});

test("FX-10 A4 Delete after ack is a tombstone", () => {
  store.clear();
  const id = "fx10-a4";
  const first = report(id, "R10 Lab", FIRST);
  saveReport(first);
  const { stamps, flagged } = firstSync(id);

  // A no-op Edit: labEditUnchanged is true for the built edit, so the form writes nothing and nothing is queued.
  const noop = labEditOf(report(id, "R10 Lab", EDIT1), first, EDIT1, false);
  assert.equal(labEditUnchanged(noop, first), true, "savedAt / editedAt do not make a no-op look changed");
  assert.equal(rowsForUpload(live(), stamps, [], flagged, EDIT1).length, 0);
  assert.equal(outboxAfterWrite(live(), stamps, [], flagged, EDIT1), null);
  assert.deepEqual(rawReports(), [first], "storage still holds the first save only");

  assert.equal(deleteReport(id), true);
  const outbox = outboxAfterWrite(live(), stamps, [], flagged, EDIT2);
  assert.ok(outbox, "an offline delete persists its tombstone");
  assert.equal(outbox.length, 1);
  assert.equal(outbox[0]!.deletedAt, EDIT2);
  const send = rowsForUpload(live(), stamps, outbox, flagged, ONLINE);
  assert.equal(send.length, 1);
  assert.equal(send[0]!.id, id);
  assert.equal(send[0]!.deletedAt, ONLINE);
  assert.equal((send[0]!.body as { lab?: string }).lab, "R10 Lab", "the tombstone carries the last acked body");
  const stamped = commitSent(stamps, send);
  assert.equal(stamped[stampKey("lab-report", id)]?.deletedAt, ONLINE);
  assert.equal(rowsForUpload(live(), stamped, [], flagged, LATER).length, 0, "the tombstone is sent once");

  // The form keeps the no-op return before the write.
  const plan = read("../../components/field/plan-screen.tsx");
  const unchanged = plan.indexOf("labEditUnchanged(edited");
  const write = plan.indexOf("saveReport(edited");
  assert.ok(unchanged > 0 && write > unchanged, "labEditUnchanged returns before saveReport(edited");
});

test("FX-10 B1 Edit keeps the original savedAt", () => {
  store.clear();
  const id = "fx10-b1";
  const first = report(id, "R10 Lab", FIRST);
  saveReport(first);
  assert.equal(rawReports()[0]!.savedAt, FIRST);
  assert.equal("editedAt" in rawReports()[0]!, false, "a first save has no editedAt");

  // The form builds every save with savedAt = now; an edit goes through labEditOf.
  const edited = labEditOf(report(id, "R10 Lab renamed", EDIT2), first, EDIT2, false);
  assert.equal(edited.savedAt, FIRST);
  assert.equal(edited.editedAt, EDIT2);
  assert.equal("hasFile" in edited, false);
  saveReport(edited);
  const rows = rawReports();
  assert.equal(rows.length, 1);
  assert.equal(rows[0]!.id, id);
  assert.equal(rows[0]!.lab, "R10 Lab renamed");
  assert.equal(rows[0]!.savedAt, FIRST, "the stored savedAt is still the first save");
  assert.equal(rows[0]!.editedAt, EDIT2);
  assert.ok(rows[0]!.editedAt! > rows[0]!.savedAt);

  // A second edit still keeps the first save's clock; a kept server file is marked.
  const again = labEditOf({ ...report(id, "R10 Lab again", LATER), fileName: "lab.pdf" }, { ...rows[0]!, hasFile: true, fileName: "lab.pdf" }, LATER, true);
  assert.equal(again.savedAt, FIRST);
  assert.equal(again.editedAt, LATER);
  assert.equal(again.hasFile, true);

  // The form uses labEditOf and no longer builds the edit inline.
  const plan = read("../../components/field/plan-screen.tsx");
  assert.match(plan, /const edited: LabReport = labEditOf\(/);
  assert.doesNotMatch(plan, /editedAt: now/);
});
