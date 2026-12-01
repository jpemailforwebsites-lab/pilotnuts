import assert from "node:assert/strict";
import test from "node:test";
import { blankField } from "./doc.ts";
import { applyStrike, categoryCulprits, heldReady, holdOps, HELD_RETRY_MS } from "./held-ops.ts";
import { phoneOnlyUploadOps, signedInStatus } from "./order-8.ts";
import type { FieldDoc, Op } from "./types.ts";
import { trackChange } from "../sync/client.ts";
import { clearQueue, collapseBookQueue, loadQueue, saveQueue, type PendingOp } from "../sync/queue.ts";

function memoryStorage() {
  const data = new Map<string, string>();
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => { data.set(key, value); },
    removeItem: (key: string) => { data.delete(key); },
    clear: () => { data.clear(); },
  };
}

function field(id: string, name: string): FieldDoc {
  return blankField({
    id,
    name,
    rows: 1,
    vinesPerRow: 2,
    vineFt: 6,
    rowFt: 10,
    headlandFt: 0,
    lat: null,
    lon: null,
    weatherZip: null,
    now: "2026-11-15T12:00:00.000Z",
  });
}

function entry(id: string, category?: "canopy") {
  return {
    id,
    date: "2026-11-15",
    task: "Tying",
    crew: 1,
    workers: "",
    hours: 2,
    ...(category ? { category } : {}),
  };
}

test("U4 trackChange book fifty times is one entry, and a backlog of 40 collapses once", () => {
  const previous = globalThis.localStorage;
  Object.defineProperty(globalThis, "localStorage", { value: memoryStorage(), configurable: true });
  try {
    clearQueue();
    for (let i = 0; i < 50; i += 1) trackChange("book", "upsert", { activeId: `f-${i}`, fields: [] });
    const books = loadQueue().filter((op) => op.collection === "book");
    assert.equal(books.length, 1);
    assert.equal((books[0]?.payload as { activeId?: string }).activeId, "f-49");
    assert.equal(loadQueue().length, 1);
    const raw = globalThis.localStorage.getItem("farm.pending.ops.v1") ?? "";
    assert.equal(JSON.parse(raw).length, 1);

    const stock: PendingOp = {
      id: "stock-1",
      kind: "upsert",
      collection: "stock",
      payload: { id: "keep" },
      createdAt: "2026-11-15T00:00:00.000Z",
      attempts: 0,
    };
    const backlog: PendingOp[] = [stock];
    for (let i = 0; i < 40; i += 1) {
      backlog.push({
        id: `book-${i}`,
        kind: "upsert",
        collection: "book",
        payload: { n: i },
        createdAt: "2026-11-15T00:00:00.000Z",
        attempts: 0,
      });
    }
    backlog.push({
      id: "restore-1",
      kind: "upsert",
      collection: "backup.restore",
      payload: { n: 1 },
      createdAt: "2026-11-15T00:00:00.000Z",
      attempts: 0,
    });
    saveQueue(backlog);
    collapseBookQueue();
    const after = loadQueue();
    assert.equal(after.filter((op) => op.collection === "book").length, 1);
    assert.equal((after.find((op) => op.collection === "book")?.payload as { n?: number }).n, 39);
    assert.equal(after.some((op) => op.id === "stock-1"), true);
    assert.equal(after.some((op) => op.collection === "backup.restore"), true);
    trackChange("backup.restore", "upsert", { activeId: "r2", fields: [] });
    trackChange("backup.restore", "upsert", { activeId: "r3", fields: [] });
    const restores = loadQueue().filter((op) => op.collection === "backup.restore");
    assert.equal(restores.length, 1);
    assert.equal((restores[0]?.payload as { activeId?: string }).activeId, "r3");
    assert.equal(loadQueue().some((op) => op.id === "stock-1"), true);
  } finally {
    clearQueue();
    if (previous === undefined) delete (globalThis as { localStorage?: unknown }).localStorage;
    else Object.defineProperty(globalThis, "localStorage", { value: previous, configurable: true });
  }
});

test("U5 a bulk labor row missing a category is held and the other ops stay sendable", () => {
  const bulk = {
    id: "bulk-1",
    fieldId: "r6",
    type: "labor.bulkAdd",
    baseVersion: 1,
    entries: [entry("missing"), entry("ok", "canopy")],
  } as Op;
  const good1 = { id: "good-1", fieldId: "r6", type: "labor.delete", entryId: "z", baseVersion: 1 } as Op;
  const good2 = { id: "good-2", fieldId: "r6", type: "scout.delete", logId: "s", baseVersion: 1 } as Op;
  const batch = [good1, bulk, good2];
  assert.deepEqual(categoryCulprits(batch).map((op) => op.id), ["bulk-1"]);
  const at = "2026-11-15T12:00:00.000Z";
  const held = holdOps(batch, ["bulk-1"], "Category and date required", at);
  assert.deepEqual(held.map((op) => op.id), ["good-1", "bulk-1", "good-2"]);
  assert.equal(held[1]?.held, true);
  assert.equal(held[1]?.heldReason, "Category and date required");
  assert.equal(held[1]?.heldAt, at);
  const send = held.filter((op) => op.held !== true);
  assert.deepEqual(send.map((op) => op.id), ["good-1", "good-2"]);
  const restored = JSON.parse(JSON.stringify(held)) as Op[];
  assert.equal(restored[1]?.held, true);
  assert.equal(restored[1]?.id, "bulk-1");
  assert.equal(heldReady(held[1]!, Date.parse(at) + 1_000), false);
  assert.equal(heldReady({ ...held[1]!, heldTriedAt: "" }), true);
  assert.equal(heldReady(held[1]!, Date.parse(at) + HELD_RETRY_MS), true);

  let strikes = holdOps([], [], "", at);
  const lone = { id: "lone", fieldId: "r6", type: "labor.delete", entryId: "q", baseVersion: 1 } as Op;
  strikes = [lone];
  for (let i = 0; i < 4; i += 1) strikes = applyStrike(strikes, "lone", "Save failed", at);
  assert.equal(strikes[0]?.held, undefined);
  assert.equal(strikes[0]?.strikeCount, 4);
  strikes = applyStrike(strikes, "lone", "Save failed", at);
  assert.equal(strikes[0]?.held, true);
  assert.equal(strikes[0]?.heldReason, "Save failed");

  const local = field("r6", "R6 Test");
  const refused = phoneOnlyUploadOps([local], new Set(), [], [{ id: "upload-r6" }]);
  assert.equal(refused.length, 0);
  const heldUpload = phoneOnlyUploadOps([local], new Set(), [{
    id: "upload-r6",
    fieldId: "r6",
    type: "field.replace",
    baseVersion: 0,
    doc: local,
    held: true,
    heldReason: "That field is not on this phone.",
  } as Op]);
  assert.equal(heldUpload.length, 0);
  assert.equal(signedInStatus("Jordin", 3, 1), "Signed in as Jordin · 3 waiting · 1 needs a look");
  assert.equal(signedInStatus("Jordin", 3, 2), "Signed in as Jordin · 3 waiting · 2 need a look");
  assert.equal(signedInStatus("Jordin", 0, 0), "Signed in as Jordin · All saved");
});
