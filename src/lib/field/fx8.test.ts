import { test } from "node:test";
import assert from "node:assert/strict";
import { recoverSendsFromMovements, orphanUsedMovements, SEND_LOG_KEY } from "./send-log.ts";
import { strikeReAdded } from "./held-ops.ts";
import type { Movement } from "../stock/ledger.ts";
import type { FieldDoc, FertilizerEntry } from "./types.ts";
import { blankField } from "./doc.ts";
import type { SendRecord } from "./send-log.ts";

const store = new Map<string, string>();
const setItemCalls: string[] = [];
const localStorage = {
  getItem: (key: string) => (store.has(key) ? store.get(key)! : null),
  setItem: (key: string, value: string) => {
    setItemCalls.push(key);
    store.set(key, String(value));
  },
  removeItem: (key: string) => { store.delete(key); },
  clear: () => { store.clear(); },
  key: (index: number) => [...store.keys()][index] ?? null,
  get length() { return store.size; },
};
Object.defineProperty(globalThis, "localStorage", { value: localStorage, configurable: true });
Object.defineProperty(globalThis, "window", {
  value: { localStorage, dispatchEvent: () => true, addEventListener: () => undefined, removeEventListener: () => undefined },
  configurable: true,
});

function reset() {
  store.clear();
  setItemCalls.length = 0;
}

function field(id: string, updatedAt: string): FieldDoc {
  return blankField({
    id,
    name: id,
    rows: 1,
    vinesPerRow: 1,
    vineFt: 6,
    rowFt: 10,
    headlandFt: 0,
    lat: 33,
    lon: -112,
    elevationFt: 1000,
    weatherZip: "85001",
    now: updatedAt,
  });
}

const S1: SendRecord = {
  id: "e1-b-field",
  fieldId: "F_MAIN",
  kind: "soil",
  updatedAt: "2026-11-18T12:00:00.000Z",
  deletedAt: null,
  recovered: false,
  stockId: "e1",
  entry: { id: "e1", date: "2026-11-18", product: "SOP", lbNPerAcre: 0, varietalId: "", note: "", containers: 99.6, bottleId: "b1", eventId: "e1" } as FertilizerEntry,
};

const M1: Movement = {
  id: "m1",
  productId: "b1",
  type: "Used",
  quantity: -99.6,
  unit: "lb",
  date: "2026-11-18",
  sourceId: "e1",
};

const F_MAIN = field("F_MAIN", "2026-11-18T10:00:00.000Z");
const F_OTHER = field("F_OTHER", "2026-11-18T12:00:00.000Z");
const F_FIRST = field("F_FIRST", "2026-11-18T09:00:00.000Z");

test("FX-8 A1 Matched movement, no recovery", () => {
  reset();
  localStorage.setItem(SEND_LOG_KEY, JSON.stringify([S1]));
  const before = localStorage.getItem(SEND_LOG_KEY);
  const fields = [F_MAIN, F_OTHER, F_FIRST];
  const added = recoverSendsFromMovements([M1], fields, new Map(), new Map(), []);
  assert.equal(added, 0);
  assert.equal(localStorage.getItem(SEND_LOG_KEY), before);
  assert.equal(JSON.parse(localStorage.getItem(SEND_LOG_KEY)!).some((r: SendRecord) => r.id.startsWith("recover-")), false);
  for (const f of fields) {
    assert.equal((f.fertilizers ?? []).length, 0);
  }
});

test("FX-8 A2 Cross-device gap, still no recovery", () => {
  reset();
  const fields = [F_MAIN, F_OTHER, F_FIRST];
  const added = recoverSendsFromMovements([M1], fields, new Map(), new Map(), []);
  assert.equal(added, 0);
  assert.equal(localStorage.getItem(SEND_LOG_KEY), null);
  for (const f of fields) {
    assert.equal((f.fertilizers ?? []).length, 0);
  }
});

test("FX-8 A3 Orphans are listed, not written", () => {
  reset();
  const orphans = orphanUsedMovements([M1], [], [F_MAIN, F_OTHER, F_FIRST]);
  assert.deepEqual(orphans.map(o => o.id), ["m1"]);
  const matched = orphanUsedMovements([M1], [S1], [F_MAIN]);
  assert.deepEqual(matched, []);
  assert.equal(setItemCalls.length, 0);
});

test("FX-8 A4 No cleanup", () => {
  reset();
  const recovered: SendRecord = {
    id: "recover-m1",
    fieldId: "F_OTHER",
    kind: "soil",
    updatedAt: "2026-11-18T11:00:00.000Z",
    deletedAt: null,
    recovered: true,
    stockId: "m1",
    entry: { id: "recover-m1", date: "2026-11-18", product: "SOP", lbNPerAcre: 0, varietalId: "", note: "Recovered · 99.6 lb total", containers: 99.6, bottleId: "b1", eventId: "recover-m1" } as FertilizerEntry,
  };
  const orphan: Movement = {
    id: "m1",
    productId: "b1",
    type: "Used",
    quantity: -99.6,
    unit: "lb",
    date: "2026-11-18",
    sourceId: "no-such-send",
  };
  localStorage.setItem(SEND_LOG_KEY, JSON.stringify([S1, recovered]));
  recoverSendsFromMovements([orphan], [F_MAIN, F_OTHER], new Map(), new Map(), []);
  const after = JSON.parse(localStorage.getItem(SEND_LOG_KEY)!);
  const rec = after.find((r: SendRecord) => r.id === "recover-m1");
  assert.equal(rec.fieldId, "F_OTHER");
  assert.equal(rec.updatedAt, "2026-11-18T11:00:00.000Z");
  assert.equal(rec.deletedAt, null);
});

function op(id: string, strikeCount = 0, strikeReason = "", held = false): { id: string; strikeCount?: number; strikeReason?: string; held?: boolean; heldReason?: string; heldTriedAt?: string } {
  return { id, strikeCount, strikeReason, held };
}

test("FX-8 B1 One strike per acked re-add", () => {
  const X = op("sync-fert-a");
  const Y = op("y");
  const ops = [X, Y];
  const sent = [X];
  const next = strikeReAdded(ops, sent, [X.id], "2026-11-18T12:00:00.000Z");
  assert.equal(next.length, 2);
  assert.equal(next[0].strikeCount, 1);
  assert.equal(next[0].strikeReason, "Needs a look");
  assert.equal(next[0].held, false);
  assert.deepEqual(next[1], Y);
});

test("FX-8 B2 Fifth strike holds, nothing dropped", () => {
  const X = op("sync-fert-a", 4, "Needs a look");
  const ops = [X];
  const next = strikeReAdded(ops, [X], [X.id], "2026-11-18T12:00:00.000Z");
  assert.equal(next.length, 1);
  assert.equal(next[0].held, true);
  assert.equal(next[0].heldReason, "Needs a look");
  assert.ok(next[0].heldTriedAt);
});

test("FX-8 B3 No ack, no strike", () => {
  const X = op("sync-fert-a");
  const ops = [X];
  const same = strikeReAdded(ops, [X], [], "2026-11-18T12:00:00.000Z");
  assert.equal(same, ops);
  const different = op("sync-fert-a", 3, "Save failed");
  const next = strikeReAdded([different], [different], [different.id], "2026-11-18T12:00:00.000Z");
  assert.equal(next[0].strikeCount, 1);
  assert.equal(next[0].strikeReason, "Needs a look");
});

test("FX-8 B4 Held ops untouched", () => {
  const X = { id: "sync-fert-a", held: true, heldReason: "Needs a look", strikeCount: 5, strikeReason: "Needs a look" };
  const ops = [X];
  const same = strikeReAdded(ops, [X], [X.id], "2026-11-18T12:00:00.000Z");
  assert.equal(same, ops);
});

test("FX-8 B5 Wiring (source check)", async () => {
  const { readFileSync } = await import("node:fs");
  const book = readFileSync("src/components/field/use-book.ts", "utf8");
  const matches = book.match(/strikeReAdded\(/g) || [];
  assert.equal(matches.length, 1);
  const afterLoop = book.split("enqueueMissingSends(nextOps, nextRejected, local, normalizeDoc(remoteDoc));")[1] ?? "";
  assert.ok(afterLoop.includes("strikeReAdded(nextOps, sentBatch, result.applied"));
  assert.ok(afterLoop.indexOf("strikeReAdded(") < afterLoop.indexOf("publish("));
  const recovery = readFileSync("src/lib/field/send-log.ts", "utf8");
  assert.equal(recovery.includes("function recoveredFromMovement"), false);
  assert.equal(recovery.includes("function ensureRecovered"), false);
  assert.equal(recovery.includes("preferredFieldId"), false);
  assert.ok(recovery.includes("restoreRelabeledSends"));
  assert.ok(recovery.includes("detachMergedRecoveries"));
  assert.ok(recovery.includes("Recovered · "));
  assert.ok(readFileSync("src/lib/field/held-ops.ts", "utf8").includes("holdOne("));
  assert.ok(readFileSync("src/lib/field/held-ops.ts", "utf8").includes('"Needs a look"'));
});
