import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { databaseLive, healthPayload } from "./health.ts";
import {
  completeBackupFile,
  everySendQueued,
  mergeRows,
  phoneWaitingBanner,
  queueAfterSync,
  restoreFieldOps,
  sendBatches,
} from "./order-5a.ts";
import { appendSends, readSendLog, type SendRecord } from "./send-log.ts";
import { readStoredLedger, recordReceived, writeStoredLedger } from "../stock/ledger.ts";
import { enqueue, loadQueue } from "../sync/queue.ts";
import { payloadForQueue } from "../sync/client.ts";
import { storageFullMessage, storageIsFull } from "../sync/storage-full.ts";

function read(path: string): string {
  return readFileSync(new URL(path, import.meta.url), "utf8");
}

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
  Object.defineProperty(globalThis, "window", {
    value: { localStorage, dispatchEvent: () => true, addEventListener: () => undefined, removeEventListener: () => undefined },
    configurable: true,
  });
  return localStorage;
}

test("A health names the permanent database or the temporary one", () => {
  assert.equal(databaseLive("neon"), "permanent");
  assert.equal(databaseLive("pglite"), "temporary");
  const body = healthPayload({
    db: "up",
    database: databaseLive("neon"),
    sha: "abc",
    source: "repo",
    builtAt: "2026-11-14T00:00:00.000Z",
    migrations: [],
  });
  assert.equal(body.database, "permanent");
  assert.match(read("../farm-status.server.ts"), /databaseLive\(dbSource\)/);
  assert.match(read("../../routes/api/health.ts"), /healthResponse/);
});

test("B the waiting banner is only true when signed out with edits still queued", () => {
  assert.equal(phoneWaitingBanner(true, 3), null);
  assert.equal(phoneWaitingBanner(false, 0), null);
  assert.equal(phoneWaitingBanner(false, 2), "Sign in to save. Changes on this phone are still waiting.");
  const app = read("../../components/field/field-app.tsx");
  const focus = read("../../components/field/focus.tsx");
  assert.doesNotMatch(app, /phoneWaitingBanner/);
  assert.doesNotMatch(app, /waitingNote/);
  assert.match(app, /queued=\{counts\.queued\}/);
  assert.match(focus, /className="hub-sync-line is-signin"/);
  assert.match(focus, /Sign in to sync/);
  assert.match(focus, /Server sync waiting/);
});

test("C a sync that saved nothing does not drop signed-out edits", () => {
  const ops = [{ id: "paint-1" }, { id: "varietal-2" }];
  assert.deepEqual(queueAfterSync(false, ops, ["paint-1"]), ops);
  assert.deepEqual(queueAfterSync(true, ops, []), ops);
  assert.deepEqual(queueAfterSync(true, ops, ["paint-1"]).map((op) => op.id), ["varietal-2"]);
  const book = read("../../components/field/use-book.ts");
  const at = book.indexOf("/api/sync does not write a field table");
  const signedOut = book.slice(Math.max(0, at - 80), at + 400);
  assert.match(signedOut, /if \(!isSignedIn\(\)\)/);
  assert.match(signedOut, /arm\(current\.ops\.length > 0\)/);
  assert.match(signedOut, /return;/);
  assert.match(book, /queueAfterSync\(isSignedIn\(\), heldOps, savedIds\)/);
  assert.match(book, /savedIds\.length === 0 && rejectedNow\.length === 0/);
});

test("D the queue stores a slim book ack, not a vine grid per edit", () => {
  const full = { activeId: "f", fields: [{ id: "f", name: "North", version: 2, states: ["live", "dead"] }], ops: [{ id: "p1" }] };
  const slim = payloadForQueue("book", full);
  assert.equal(JSON.stringify(slim).includes("states"), false);
  memory();
  enqueue({ collection: "book", kind: "upsert", payload: slim });
  assert.equal(JSON.stringify(loadQueue()).includes("states"), false);
  assert.match(read("../sync/client.ts"), /payloadForQueue\(collection, payload\)/);
});

test("E storage full stays visible and a stock move is not dropped", () => {
  assert.equal(storageFullMessage(), "Storage full. Sends and stock on this phone are still here.");
  assert.match(read("../../components/field/field-app.tsx"), /storageFullMessage\(\)/);
  const localStorage = memory();
  const row = recordReceived("lime", 4, "lb");
  writeStoredLedger([row]);
  assert.equal(readStoredLedger().some((item) => item.id === row.id), true);
  localStorage.setItem = () => { throw new Error("quota"); };
  const extra = recordReceived("lime", 1, "lb");
  writeStoredLedger([row, extra]);
  assert.equal(storageIsFull(), true);
  assert.equal(readStoredLedger().some((item) => item.id === extra.id), true);
  const send: SendRecord = {
    id: "send-full",
    fieldId: "f",
    kind: "soil",
    updatedAt: "2026-11-14T00:00:00.000Z",
    deletedAt: null,
    recovered: false,
    stockId: "send-full",
    entry: { id: "entry-full" } as SendRecord["entry"],
  };
  appendSends([send]);
  assert.equal(readSendLog().some((item) => item.id === "send-full"), true);
});

test("F every send is batched onto the server table, not only the first 500", () => {
  const records = Array.from({ length: 501 }, (_, index) => ({ id: `s${index}` }));
  const batches = sendBatches(records);
  assert.equal(batches.length, 2);
  assert.equal(batches[0]?.length, 500);
  assert.equal(batches[1]?.length, 1);
  assert.equal(everySendQueued(records as never, batches as never), true);
  const app = read("../../components/field/field-app.tsx");
  assert.match(app, /sendBatches\(readSendLog\(\)\)/);
  assert.doesNotMatch(app, /readSendLog\(\)\.slice\(0, 500\)/);
  assert.doesNotMatch(read("./send-sync.ts"), /\.slice\(0, 500\)/);
});

test("G one backup file carries the book, sends, stock, and lots", () => {
  const file = completeBackupFile({ fields: [{ id: "f" }] }, [{ id: "send" }], [{ id: "move" }], [{ id: "lot" }]);
  assert.equal(file.kind, "fieldview-backup");
  assert.deepEqual(file.fields, [{ id: "f" }]);
  assert.deepEqual(file.sends, [{ id: "send" }]);
  assert.deepEqual(file.stock, [{ id: "move" }]);
  assert.deepEqual(file.lots, [{ id: "lot" }]);
  assert.match(read("../../components/field/use-book.ts"), /completeBackupFile\(book, readSendLog\(\), readStoredLedger\(\), readStoredLots\(\)\)/);
});

test("H restore merges by id, deletes nothing, and queues a server replace", () => {
  const merged = mergeRows([{ id: "a", name: "local" }, { id: "b", name: "stay" }], [{ id: "b", name: "incoming" }, { id: "c", name: "new" }]);
  assert.deepEqual(merged.map((row) => row.id), ["a", "b", "c"]);
  assert.equal(merged.find((row) => row.id === "b")?.name, "stay");
  const ops = restoreFieldOps(
    [{ id: "f1", version: 3 }, { id: "f2", version: 0 }],
    [{ id: "already", fieldId: "f2", type: "field.replace" }],
  );
  assert.equal(ops.length, 1);
  assert.equal(ops[0]?.fieldId, "f1");
  assert.equal(ops[0]?.type, "field.replace");
  assert.equal(ops[0]?.baseVersion, 3);
  const book = read("../../components/field/use-book.ts");
  assert.match(book, /mergeRows\(readSendLog\(\), sendRows\)/);
  assert.match(book, /mergeRows\(readStoredLedger\(\), stockRows\)/);
  assert.match(book, /restoreFieldOps\(/);
});
