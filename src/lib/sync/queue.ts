import { clearStorageFull, markStorageFull } from "./storage-full.ts";

export interface PendingOp {
  id: string;
  kind: "upsert" | "delete";
  collection: string;
  payload: unknown;
  createdAt: string;
  attempts: number;
  resolve?: boolean;
}

const KEY = "farm.pending.ops.v1";

let memory: PendingOp[] | null = null;

export function loadQueue(): PendingOp[] {
  if (memory) return memory;
  try {
    if (typeof localStorage === "undefined") {
      memory = [];
      return memory;
    }
    const raw = localStorage.getItem(KEY);
    if (!raw) {
      memory = [];
      return memory;
    }
    const parsed = JSON.parse(raw) as PendingOp[];
    memory = Array.isArray(parsed) ? parsed : [];
    return memory;
  } catch {
    memory = memory ?? [];
    return memory;
  }
}

export function saveQueue(ops: PendingOp[]): void {
  memory = ops;
  try {
    if (typeof localStorage === "undefined") return;
    localStorage.setItem(KEY, JSON.stringify(ops));
    clearStorageFull();
  } catch {
    markStorageFull();
    /* storage full — keep the in-memory queue; never drop a pending op */
  }
}

export function enqueue(op: Omit<PendingOp, "id" | "createdAt" | "attempts">): PendingOp {
  const next: PendingOp = {
    ...op,
    id: crypto.randomUUID(),
    createdAt: new Date().toISOString(),
    attempts: 0,
  };
  const q = loadQueue();
  q.push(next);
  saveQueue(q);
  return next;
}

/** Book and backup.restore stay one row each. The newest payload replaces the older one. */
export function enqueueCoalesced(op: Omit<PendingOp, "id" | "createdAt" | "attempts">): PendingOp {
  const next: PendingOp = {
    ...op,
    id: crypto.randomUUID(),
    createdAt: new Date().toISOString(),
    attempts: 0,
  };
  const q = loadQueue().filter((item) => item.collection !== op.collection);
  q.push(next);
  saveQueue(q);
  return next;
}

/**
 * A backlog of book snapshots collapses to the newest one.
 * Other collections, including backup.restore, stay as they are.
 * One saveQueue, and nothing is written when there is nothing to collapse.
 */
export function collapseBookQueue(): void {
  const q = loadQueue();
  let books = 0;
  let last: PendingOp | null = null;
  const rest: PendingOp[] = [];
  for (const item of q) {
    if (item.collection === "book") {
      books += 1;
      last = item;
      continue;
    }
    rest.push(item);
  }
  if (books <= 1) return;
  if (last) rest.push(last);
  saveQueue(rest);
}

export function dequeue(id: string): void {
  const q = loadQueue().filter((o) => o.id !== id);
  saveQueue(q);
}

export function bumpAttempts(id: string): void {
  const q = loadQueue().map((o) => (o.id === id ? { ...o, attempts: o.attempts + 1 } : o));
  saveQueue(q);
}

/** Network failures stay in memory. They must not rewrite the queued edit. */
let networkStrikes = 0;

export function noteNetworkStrike(): void {
  networkStrikes += 1;
}

export function networkStrikeCount(): number {
  return networkStrikes;
}

export function clearQueue(): void {
  saveQueue([]);
}

export interface OutboxConflict {
  recordId: string;
  collection: string;
  local: { value: unknown; updatedAt: string; author: string };
  remote: { value: unknown; updatedAt: string; author: string };
}

const CONFLICT_KEY = "farm.outbox.conflicts.v1";

export function loadConflicts(): OutboxConflict[] {
  try {
    if (typeof localStorage === "undefined") return [];
    const raw = localStorage.getItem(CONFLICT_KEY);
    const parsed = raw ? JSON.parse(raw) as OutboxConflict[] : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveConflict(row: OutboxConflict, quiet = false): void {
  const next = loadConflicts().filter((item) => item.recordId !== row.recordId);
  next.push(row);
  try {
    if (typeof localStorage !== "undefined") localStorage.setItem(CONFLICT_KEY, JSON.stringify(next));
  } catch { /* the sheet still opens from the event */ }
  if (!quiet && typeof window !== "undefined") window.dispatchEvent(new Event("fv-outbox-conflict"));
}

export function dropConflict(recordId: string): void {
  const next = loadConflicts().filter((item) => item.recordId !== recordId);
  try {
    if (typeof localStorage !== "undefined") localStorage.setItem(CONFLICT_KEY, JSON.stringify(next));
  } catch { /* ignore */ }
  if (typeof window !== "undefined") window.dispatchEvent(new Event("fv-outbox-conflict"));
}
