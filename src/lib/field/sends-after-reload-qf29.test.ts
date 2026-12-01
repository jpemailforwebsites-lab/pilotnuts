import assert from "node:assert/strict";
import test from "node:test";
import { restoreFarmCache, scopedStorageKey } from "./account-scope.ts";
import { blankField } from "./doc.ts";
import { applyOp, replayForDisplay } from "./ops.ts";
import { freshVarietal } from "./season.ts";
import { buildApplicationRecords, sendRecordId } from "./season-plan.ts";
import { SEND_LOG_KEY, appendSends, projectSendsForDisplay, readSendLog, type SendRecord } from "./send-log.ts";
import { stampOnto, stampSendRecord } from "./send-record.ts";
import { MAP_COLORS, type FertilizerEntry, type FieldDoc, type Op } from "./types.ts";

function memory() {
  const store = new Map<string, string>();
  const localStorage = {
    getItem: (key: string) => (store.has(key) ? store.get(key)! : null),
    setItem: (key: string, value: string) => { store.set(key, String(value)); },
    removeItem: (key: string) => { store.delete(key); },
    clear: () => { store.clear(); },
    key: (index: number) => [...store.keys()][index] ?? null,
    get length() { return store.size; },
  };
  Object.defineProperty(globalThis, "localStorage", { value: localStorage, configurable: true });
  return store;
}

function step(doc: FieldDoc | null, op: Op): FieldDoc {
  const result = applyOp(doc, op);
  if (!result.ok) throw new Error(`${op.type}: ${result.reason}`);
  result.doc.version = (doc?.version ?? 0) + 1;
  return result.doc;
}

function qaField(): FieldDoc {
  const seed = blankField({
    id: "qa-otter",
    name: "QA Otter",
    rows: 12,
    vinesPerRow: 20,
    vineFt: 6,
    rowFt: 10,
    headlandFt: 12,
    lat: 38.4,
    lon: -122.82,
    weatherZip: "95472",
    now: "2026-11-25T12:00:00.000Z",
  });
  let doc = step(null, { id: "create", fieldId: seed.id, type: "field.create", doc: seed, baseVersion: 0 });
  const box = [];
  for (let r = 1; r <= 4; r += 1) for (let v = 1; v <= 6; v += 1) box.push({ r, v, before: "" });
  doc = step(doc, {
    id: "var",
    fieldId: doc.id,
    type: "varietal.create",
    baseVersion: doc.version,
    varietal: freshVarietal({ id: "cab", name: "QA Varietal 1", color: "#7a1f2b", use: "wine" }),
    cells: box,
  });
  doc = step(doc, {
    id: "valve",
    fieldId: doc.id,
    type: "valve.create",
    baseVersion: doc.version,
    valve: { id: "v1", name: "Valve 1", color: MAP_COLORS[0]!, notes: "", deletedAt: null, settings: [{ emitters: 2, gph: 0.5, from: "2020-01-01" }] },
    cells: box,
  });
  doc.acresOverride = 3.5;
  return doc;
}

function fertEntry(field: FieldDoc, eventId: string, product: string, date: string, time: string): FertilizerEntry {
  const built = buildApplicationRecords({
    eventId,
    doc: field,
    route: "soil",
    date,
    varietalIds: ["cab"],
    lines: [{
      id: eventId,
      productId: eventId,
      product,
      nutrients: { N: 7 },
      containers: 1,
      quantity: 1,
      reiHours: 0,
      phiDays: 0,
    }],
  });
  if (!built.ok) throw new Error(built.reason);
  const entry0 = built.fertilizers[0]!;
  const id = sendRecordId(eventId, entry0.bottleId || entry0.id, entry0.varietalId);
  return stampOnto({
    ...entry0,
    id,
    varietalId: entry0.varietalId,
    note: "",
    eventId,
    date,
    time,
    product,
    method: "Fertigation",
  }, stampSendRecord({
    time,
    method: "Fertigation",
    applicator: "",
    license: "",
    products: [{ epaRegNo: null, reiHours: 0, phiDays: 0 }],
    station: null,
  }));
}

function recordOf(fieldId: string, entry: FertilizerEntry, updatedAt: string): SendRecord {
  return {
    id: entry.id,
    fieldId,
    kind: "soil",
    updatedAt,
    deletedAt: null,
    recovered: false,
    stockId: entry.eventId || entry.id,
    entry,
  };
}

function idsOf(fields: readonly FieldDoc[]): string[] {
  return fields.flatMap((doc) => (doc.fertilizers ?? []).map((row) => row.id));
}

test("QF-29 path 1: first projection before first sends round", () => {
  memory();
  const field = qaField();
  const entryA = fertEntry(field, "evt-a", "QA Nitro + QA Potash", "2026-11-26", "02:55");
  const entryB = fertEntry(field, "evt-b", "QA Nitro", "2025-11-25", "23:57");
  const A = recordOf(field.id, entryA, "2026-11-26T02:55:00.000Z");
  const B = recordOf(field.id, entryB, "2025-11-25T23:57:00.000Z");
  localStorage.setItem(SEND_LOG_KEY, JSON.stringify([A]));
  const server = [A, B];
  const rowsBefore = projectSendsForDisplay([field], server);
  const beforeIds = idsOf(rowsBefore);
  console.log("DIAG QF-29 path1 before-round: count=" + beforeIds.length + " ids=" + beforeIds.join(","));
  const have = new Set(readSendLog().map((row) => row.id));
  appendSends(server.filter((row) => !have.has(row.id)));
  const rowsAfter = projectSendsForDisplay([field]);
  const afterIds = idsOf(rowsAfter);
  console.log("DIAG QF-29 path1 after-round: count=" + afterIds.length + " ids=" + afterIds.join(","));
  assert.equal(beforeIds.length, 2, "first paint after hydrate must include both A and B");
  assert.ok(beforeIds.includes(A.id));
  assert.ok(beforeIds.includes(B.id));
  assert.equal(afterIds.length, 2, "still exactly 2 after round, no duplicate");
  assert.equal(new Set(afterIds).size, 2);
});

test("QF-29 path 2: per-user ledger swap after first paint", () => {
  memory();
  const field = qaField();
  const entryA = fertEntry(field, "evt-a", "QA Nitro + QA Potash", "2026-11-26", "02:55");
  const entryB = fertEntry(field, "evt-b", "QA Nitro", "2025-11-25", "23:57");
  const A = recordOf(field.id, entryA, "2026-11-26T02:55:00.000Z");
  const B = recordOf(field.id, entryB, "2025-11-25T23:57:00.000Z");
  localStorage.setItem(SEND_LOG_KEY, JSON.stringify([]));
  localStorage.setItem(scopedStorageKey(SEND_LOG_KEY, "user-x"), JSON.stringify([A, B]));
  const rowsWrong = projectSendsForDisplay([field]);
  const wrongIds = idsOf(rowsWrong);
  console.log("DIAG QF-29 path2 before-restore: count=" + wrongIds.length + " ids=" + wrongIds.join(","));
  restoreFarmCache("user-x");
  const rowsRight = projectSendsForDisplay([field]);
  const rightIds = idsOf(rowsRight);
  console.log("DIAG QF-29 path2 after-restore: count=" + rightIds.length + " ids=" + rightIds.join(","));
  assert.equal(wrongIds.length, 0, "pre-restore paint must not show X sends");
  assert.equal(rightIds.length, 2, "after restore only user X sends appear");
  assert.ok(rightIds.includes(A.id));
  assert.ok(rightIds.includes(B.id));
  assert.equal(readSendLog().length, 2);
});

test("QF-29 path 3: replayForDisplay held-op drop", () => {
  const field = qaField();
  const entryA = fertEntry(field, "evt-a", "QA Nitro + QA Potash", "2026-11-26", "02:55");
  const entryB = fertEntry(field, "evt-b", "QA Nitro", "2025-11-25", "23:57");
  const bad: Op = {
    id: "patch-missing",
    fieldId: field.id,
    type: "varietal.patch",
    baseVersion: field.version,
    held: true,
    varietal: { ...field.varietals[0]!, id: "varietal-that-does-not-exist", name: "Gone" },
  };
  const fert = (entry: FertilizerEntry): Op => ({
    id: `fert-${entry.id}`,
    fieldId: field.id,
    type: "fert.upsert",
    entry,
    baseVersion: field.version,
  });
  const shown = replayForDisplay(field, [bad, fert(entryB), fert(entryA)]);
  const ids = (shown.doc?.fertilizers ?? []).map((row) => row.id);
  console.log("DIAG QF-29 path3 replay: count=" + ids.length + " ids=" + ids.join(",") + " failed=" + shown.failed.map((row) => row.op.id).join(","));
  assert.equal(shown.failed[0]?.op.id, "patch-missing");
  assert.equal(ids.length, 2, "held op hides only itself, not later sends");
  assert.ok(ids.includes(entryA.id));
  assert.ok(ids.includes(entryB.id));
});
