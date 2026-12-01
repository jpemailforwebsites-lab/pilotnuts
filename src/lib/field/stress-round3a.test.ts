import assert from "node:assert/strict";
import test from "node:test";
import { acceptSync, newerEditWins } from "../sync/accept.ts";
import { bodyForPost } from "../sync/book-payload.ts";
import { currentStatus, flush } from "../sync/client.ts";
import { ackFieldOps, shouldAttemptSync } from "../sync/drain.ts";
import { clearQueue, enqueue, loadQueue } from "../sync/queue.ts";

test("a false offline flag does not block a flush, and an old queue still posts", async () => {
  assert.equal(shouldAttemptSync(false), true);
  clearQueue();
  enqueue({
    collection: "book",
    kind: "upsert",
    payload: { activeId: "f", fields: [{ id: "f", name: "STRESS-3", states: ["live", "dead"] }], ops: [{ id: "already-queued" }] },
  });
  enqueue({ collection: "field-ops", kind: "upsert", payload: { id: "issue-1", updatedAt: "2026-11-12T03:00:00.000Z", title: "Pierces" } });
  assert.equal(loadQueue().length, 2);
  const previous = globalThis.fetch;
  const bodies: string[] = [];
  Object.defineProperty(globalThis, "navigator", { value: { onLine: false }, configurable: true });
  globalThis.fetch = (async (_url: unknown, init?: { body?: unknown }) => {
    bodies.push(String(init?.body ?? ""));
    return new Response(JSON.stringify({ ok: true }), { status: 200 });
  }) as typeof fetch;
  try {
    await flush();
  } finally {
    globalThis.fetch = previous;
  }
  assert.equal(loadQueue().length, 0);
  assert.equal(currentStatus().state, "synced");
  assert.equal(currentStatus().pending, 0);
  assert.equal(bodies.length, 2);
  assert.equal(bodies.some((body) => body.includes("states")), false);
  assert.equal(bodies.some((body) => body.includes("already-queued")), true);
});

test("a failed post stays queued and does not block a later ack", async () => {
  clearQueue();
  const poison = enqueue({ collection: "note", kind: "upsert", payload: { id: "poison" } });
  const send = enqueue({ collection: "field-ops", kind: "upsert", payload: { id: "send-1", updatedAt: "2026-11-12T04:00:00.000Z" } });
  const previous = globalThis.fetch;
  let n = 0;
  globalThis.fetch = (async () => {
    n += 1;
    if (n === 1) return new Response("no", { status: 400 });
    return new Response(JSON.stringify({ ok: true }), { status: 200 });
  }) as typeof fetch;
  try {
    await flush();
  } finally {
    globalThis.fetch = previous;
  }
  assert.equal(loadQueue().some((item) => item.id === poison.id), true);
  assert.equal(loadQueue().some((item) => item.id === send.id), false);
  assert.equal(loadQueue().find((item) => item.id === poison.id)?.attempts, 1);
});

test("a network failure keeps every queued edit", async () => {
  clearQueue();
  enqueue({ collection: "book", kind: "upsert", payload: { fields: [{ id: "f", name: "Keep me" }] } });
  const previous = globalThis.fetch;
  globalThis.fetch = (async () => {
    throw new Error("failed to fetch");
  }) as typeof fetch;
  try {
    await flush();
  } finally {
    globalThis.fetch = previous;
  }
  assert.equal(loadQueue().length, 1);
  assert.equal(currentStatus().state, "offline");
  assert.equal(currentStatus().pending, 1);
});

test("newer edits win per record and a stale one does not overwrite", () => {
  assert.equal(newerEditWins("2026-11-12T00:00:01.000Z", "2026-11-12T00:00:02.000Z"), true);
  assert.equal(newerEditWins("2026-11-12T00:00:02.000Z", "2026-11-12T00:00:01.000Z"), false);
  const store = new Map();
  const audit: never[] = [];
  const newer = acceptSync({
    collection: "field-ops",
    kind: "upsert",
    payload: { id: "send-1", updatedAt: "2026-11-12T00:00:02.000Z", product: "Kelp" },
  }, store, audit);
  const stale = acceptSync({
    collection: "field-ops",
    kind: "upsert",
    payload: { id: "send-1", updatedAt: "2026-11-12T00:00:01.000Z", product: "Old" },
  }, store, audit);
  assert.equal(newer.status, 200);
  assert.equal(stale.status, 200);
  assert.equal(stale.body.stale, true);
  const row = store.get("field-ops:send-1") as { value: { product: string } };
  assert.equal(row.value.product, "Kelp");
  const book = acceptSync({
    collection: "book",
    kind: "upsert",
    payload: {
      fields: [{
        id: "f",
        states: ["live"],
        scouts: [{ id: "walk", note: "Pierces", updatedAt: "2026-11-12T02:00:00.000Z", cells: [{ r: 1, v: 1 }] }],
        fertilizers: [{ id: "send-9", product: "Kelp", updatedAt: "2026-11-12T02:00:00.000Z" }],
      }],
    },
  }, store, audit);
  const olderBook = acceptSync({
    collection: "book",
    kind: "upsert",
    payload: {
      fields: [{
        id: "f",
        states: ["dead"],
        scouts: [{ id: "walk", note: "Old name", updatedAt: "2026-11-12T01:00:00.000Z" }],
      }],
    },
  }, store, audit);
  assert.equal(book.status, 200);
  assert.equal(olderBook.status, 200);
  const scout = store.get("scout:walk") as { value: { note?: string } };
  assert.equal(scout.value.note, "Pierces");
  assert.equal(JSON.stringify(scout.value).includes("cells"), false);
  assert.equal(JSON.stringify(scout.value).includes("states"), false);
  const sent = store.get("send:send-9") as { value: { product?: string } };
  assert.equal(sent.value.product, "Kelp");
});

test("local ops leave only when acked, and a dead post keeps the rest", async () => {
  const result = await ackFieldOps(
    [
      { id: "send", type: "fert.upsert", fieldId: "f", at: "2026-11-12T00:00:02.000Z" },
      { id: "walk", type: "scout.upsert", fieldId: "f", at: "2026-11-12T00:00:03.000Z" },
      { id: "issue", type: "scout.upsert", fieldId: "f", at: "2026-11-12T00:00:04.000Z" },
    ],
    async (body) => {
      const id = (body as { payload: { id: string } }).payload.id;
      if (id === "walk") return { ok: false };
      if (id === "issue") return { ok: false, network: true };
      return { ok: true };
    },
  );
  assert.deepEqual(result.acked, ["send"]);
  assert.equal(result.network, true);
  const posted = bodyForPost({
    id: "q",
    kind: "upsert",
    collection: "backup.restore",
    payload: { fields: [{ id: "f", name: "STRESS-3", states: ["x"] }] },
    createdAt: "2026-11-12T00:00:00.000Z",
    attempts: 0,
  });
  assert.equal(JSON.stringify(posted.payload).includes("states"), false);
});
