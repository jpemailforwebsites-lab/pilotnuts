import { bumpAttempts, collapseBookQueue, dequeue, enqueue, enqueueCoalesced, loadQueue, networkStrikeCount, noteNetworkStrike, saveConflict, dropConflict, type OutboxConflict, type PendingOp } from "./queue.ts";
import { putAll } from "../offline/fieldCache.ts";
import { bodyForPost, slimBookPayload } from "./book-payload.ts";
import { syncBackoffMs } from "./backoff.ts";
import { flushHeld, kick, registerTask } from "./scheduler.ts";

void syncBackoffMs;

export type SyncState = "synced" | "syncing" | "offline";

export interface SyncStatus {
  state: SyncState;
  pending: number;
}

let flushing = false;
let networkDown = false;
let lastNetwork = false;
let emitted = "";
const listeners = new Set<(s: SyncStatus) => void>();

function snapshot(): SyncStatus {
  const pending = loadQueue().length;
  const state: SyncState = pending === 0 && !flushing ? "synced" : networkDown ? "offline" : "syncing";
  return { state, pending };
}

function emit() {
  const status = snapshot();
  const sig = `${status.state}:${status.pending}`;
  if (sig === emitted) return;
  emitted = sig;
  listeners.forEach((fn) => fn(status));
}

export function subscribe(fn: (s: SyncStatus) => void): () => void {
  listeners.add(fn);
  emit();
  return () => listeners.delete(fn);
}

export function currentStatus(signedIn = true): SyncStatus {
  const pending = loadQueue().length;
  if (!signedIn) return { state: "offline", pending: 0 };
  const state: SyncState = pending === 0 && !flushing ? "synced" : networkDown ? "offline" : "syncing";
  return { state, pending };
}

function recordId(op: PendingOp): string {
  const payload = op.payload;
  if (payload && typeof payload === "object" && "id" in payload && typeof (payload as { id: unknown }).id === "string") {
    return (payload as { id: string }).id;
  }
  return op.id;
}

async function postOp(op: PendingOp): Promise<{ ok: boolean; network?: boolean; conflict?: OutboxConflict }> {
  try {
    const res = await fetch("/api/sync", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(bodyForPost(op)),
    });
    if (res.status === 409) {
      const body = await res.json().catch(() => null) as { conflict?: OutboxConflict } | null;
      return { ok: false, conflict: body?.conflict };
    }
    if (res.ok) return { ok: true };
    return { ok: false };
  } catch {
    return { ok: false, network: true };
  }
}

const CACHE_STORE = {
  fields: "fields",
  blocks: "blocks",
  stock: "stock",
  applications: "applications",
  soilSamples: "soilSamples",
} as const;

function cacheOp(op: PendingOp): void {
  if (typeof indexedDB === "undefined") return;
  const payload = op.payload;
  if (op.collection === "book" && payload && typeof payload === "object" && "fields" in payload && Array.isArray((payload as { fields: unknown }).fields)) {
    const fields = (payload as { fields: { id?: string; states?: unknown }[] }).fields.filter((field) => field && typeof field.id === "string" && Array.isArray(field.states)) as { id: string }[];
    if (fields.length) void putAll("fields", fields).catch(() => undefined);
    return;
  }
  const store = CACHE_STORE[op.collection as keyof typeof CACHE_STORE];
  if (!store || !payload || typeof payload !== "object" || !("id" in payload) || typeof (payload as { id: unknown }).id !== "string") return;
  void putAll(store, [payload as { id: string }]).catch(() => undefined);
}

export async function flush(): Promise<void> {
  if (flushHeld()) return;
  if (flushing) {
    return;
  }
  flushing = true;
  const quiet = lastNetwork;
  if (!quiet) emit();
  const ops = loadQueue().slice();
  let failedOpen = false;
  for (const op of ops) {
    if (!loadQueue().some((item) => item.id === op.id)) continue;
    const id = recordId(op);
    const result = await postOp(op);
    if (result.conflict) {
      saveConflict(result.conflict);
      continue;
    }
    if (result.ok) {
      dequeue(op.id);
      if (op.resolve) dropConflict(id);
      cacheOp(op);
      networkDown = false;
      lastNetwork = false;
    } else if (result.network) {
      noteNetworkStrike();
      networkDown = true;
      failedOpen = true;
      break;
    } else {
      bumpAttempts(op.id);
      lastNetwork = false;
    }
  }
  if (!failedOpen) {
    networkDown = false;
    lastNetwork = false;
  } else {
    lastNetwork = true;
  }
  flushing = false;
  if (!quiet || !lastNetwork) emit();
}

/** Book posts keep a slim ack. The vine grid stays in the phone book, not once per edit in this queue. */
export function payloadForQueue(collection: string, payload: unknown): unknown {
  if (collection === "book" || collection === "backup.restore") return slimBookPayload(payload);
  return payload;
}

const COALESCE = new Set(["book", "backup.restore"]);
let outboxDebounce = 0;

/** One outbox run, 2s after the last book edit. Not a sync loop. */
function scheduleOutbox(): void {
  if (typeof window === "undefined") return;
  window.clearTimeout(outboxDebounce);
  outboxDebounce = window.setTimeout(() => {
    outboxDebounce = 0;
    kick("outbox");
  }, 2_000);
}

export function trackChange(collection: string, kind: "upsert" | "delete", payload: unknown): void {
  const next = { collection, kind, payload: payloadForQueue(collection, payload) };
  if (COALESCE.has(collection)) enqueueCoalesced(next);
  else enqueue(next);
  if (typeof navigator !== "undefined" && navigator.onLine === false) return;
  scheduleOutbox();
}

export function acceptConflict(collection: string, payload: unknown): void {
  enqueue({ collection, kind: "upsert", payload, resolve: true });
  if (typeof navigator !== "undefined" && navigator.onLine === false) return;
  void flush();
}

if (typeof window !== "undefined") {
  collapseBookQueue();
  registerTask({
    name: "outbox",
    interval: 20_000,
    cap: 5 * 60 * 1000,
    run: async () => {
      if (typeof navigator !== "undefined" && navigator.onLine === false) return { ok: true, offline: true };
      const before = loadQueue().length;
      if (before === 0) return { ok: true };
      const strikes = networkStrikeCount();
      await flush();
      const after = loadQueue().length;
      if (after === 0) return { ok: true };
      if (networkStrikeCount() > strikes) return { ok: false, errorKind: "outbox", status: "offline", retryIn: 90_000 };
      if (after >= before) return { ok: false, errorKind: "outbox", status: after };
      kick("outbox");
      return { ok: true };
    },
  });
}
