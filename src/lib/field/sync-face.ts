import type { Op } from "./types.ts";
import { countsTowardWaiting } from "./pre-gate-queue.ts";

/** What the field header is allowed to say. Never "synced" until the server has acked. */
export type SyncFace = "offline" | "syncing" | "synced" | "local";

/** Online event arms the queue immediately. The old wait was a random 0–1.5s, on top of a 25s failure retry or a 120s offline probe. */
export const ONLINE_PUSH_MS = 0;

export function syncFace(input: {
  onLine: boolean;
  reachable: boolean;
  signedIn: boolean;
  pending: number;
  acked: boolean;
}): SyncFace {
  if (!input.onLine || !input.reachable) return "offline";
  if (!input.signedIn) return "local";
  if (input.pending > 0) return "syncing";
  if (!input.acked) return "syncing";
  return "synced";
}

/** Sendable ops, held ops, and rows that need a person. Pre-gate rejects are not waiting. */
export function syncQueueCounts(ops: readonly { held?: boolean }[], rejected: readonly { reason: string }[]): { queued: number; held: number; look: number } {
  let queued = 0;
  let held = 0;
  for (const op of ops) {
    if (op.held === true) held += 1;
    else queued += 1;
  }
  const rejectedLook = rejected.filter((item) => countsTowardWaiting(item.reason)).length;
  return { queued, held, look: held + rejectedLook };
}

export type SyncPill = {
  face: SyncFace | "look";
  short: string;
  status: string;
  waiting: boolean;
  openPending: boolean;
};

/** Syncing counts only ops that will send. Rejected and held rows are "Needs a look". Offline wording stays. */
export function syncPill(input: {
  onLine: boolean;
  reachable: boolean;
  signedIn: boolean;
  acked: boolean;
  queued: number;
  look: number;
}): SyncPill {
  const offline = !input.onLine || !input.reachable;
  if (offline) {
    const n = input.queued;
    return {
      face: "offline",
      short: n > 0 ? `Offline · ${n}` : "Offline",
      status: n > 0 ? `Offline · ${n} pending` : "Offline",
      waiting: false,
      openPending: false,
    };
  }
  if (!input.signedIn) {
    return { face: "local", short: "Local", status: "Local · saved on device", waiting: false, openPending: false };
  }
  if (input.queued > 0) {
    const n = input.queued;
    return {
      face: "syncing",
      short: `Syncing (${n})`,
      status: n === 1 ? "Syncing · 1 local edit" : `Syncing · ${n} local edits`,
      waiting: true,
      openPending: false,
    };
  }
  if (input.look > 0) {
    const n = input.look;
    return {
      face: "look",
      short: `Needs a look (${n})`,
      status: `Needs a look (${n})`,
      waiting: true,
      openPending: true,
    };
  }
  const face = syncFace({
    onLine: true,
    reachable: true,
    signedIn: input.signedIn,
    pending: 0,
    acked: input.acked,
  });
  if (face === "syncing") return { face, short: "Syncing", status: "Syncing", waiting: false, openPending: false };
  if (face === "local") return { face, short: "Local", status: "Local · saved on device", waiting: false, openPending: false };
  return { face: "synced", short: "Synced", status: "Synced", waiting: false, openPending: false };
}

/** Phone journal ops, so the pending count exists before IndexedDB hydrates. */
export function journalOps(journal: { state?: { ops?: unknown } } | null | undefined): Op[] {
  const ops = journal?.state?.ops;
  if (!Array.isArray(ops)) return [];
  return ops.filter((op): op is Op => {
    if (!op || typeof op !== "object") return false;
    return typeof (op as { id?: unknown }).id === "string";
  });
}