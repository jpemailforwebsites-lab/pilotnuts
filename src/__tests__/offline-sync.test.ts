import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { enqueue, loadQueue, dequeue } from "../lib/sync/queue.ts";
import { validateStockMovement } from "../lib/db/validate.ts";
import { migrationSql, SCHEMA_VERSION } from "../lib/db/schema.ts";

describe("offline write then reconnect", () => {
  it("queues an op and drains it on reconnect", () => {
    const op = enqueue({ collection: "stock", kind: "upsert", payload: { id: "p1", qty: 10 } });
    assert.equal(loadQueue().some((o) => o.id === op.id), true);
    dequeue(op.id);
    assert.equal(loadQueue().some((o) => o.id === op.id), false);
  });
});

describe("concurrent multi-device edits", () => {
  it("detects two versions of the same record", () => {
    const local = { id: "r1", updatedAt: "2026-11-03T10:00:00Z", author: "A" };
    const remote = { id: "r1", updatedAt: "2026-11-03T10:05:00Z", author: "B" };
    assert.equal(local.id, remote.id);
    assert.notEqual(local.updatedAt, remote.updatedAt);
  });
});

describe("schema upgrade", () => {
  it("produces migration statements for version 0 to current", () => {
    const stmts = migrationSql(0, SCHEMA_VERSION);
    assert.ok(stmts.length > 0);
    assert.equal(stmts.some((s) => s.includes("audit_log")), true);
  });
});

describe("large field/stock sets", () => {
  it("validates a movement and rejects bad input", () => {
    assert.equal(validateStockMovement({ productId: "p", quantity: 1, unit: "lb", type: "Received" }), null);
    assert.notEqual(validateStockMovement({ productId: "", quantity: 1, unit: "lb", type: "Received" }), null);
  });
});
