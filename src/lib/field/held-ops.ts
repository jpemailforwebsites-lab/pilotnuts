import { laborCategoryOrDateMissing } from "./ops.ts";
import type { Op } from "./types.ts";

/** A held edit waits out the slow lane. Ten minutes, unless Retry or online clears it. */
export const HELD_RETRY_MS = 10 * 60 * 1000;

export function categoryCulprits(ops: readonly Op[]): Op[] {
  return ops.filter((op) => {
    if (op.type === "labor.upsert" || op.type === "labor.add" || op.type === "labor.update") {
      return laborCategoryOrDateMissing(op.entry);
    }
    if (op.type === "labor.bulkAdd") return op.entries.some((entry) => laborCategoryOrDateMissing(entry));
    return false;
  });
}

function holdOne(op: Op, reason: string, at: string): Op {
  if (op.held) return op;
  return { ...op, held: true, heldReason: reason, heldAt: at, heldTriedAt: at };
}

/** Mark these ids held, in place. Order does not change. */
export function holdOps(ops: readonly Op[], ids: readonly string[], reason: string, at: string): Op[] {
  const want = new Set(ids);
  if (want.size === 0) return ops.slice();
  return ops.map((op) => (want.has(op.id) ? holdOne(op, reason, at) : op));
}

/** One reason per id. Used when the server names the refused upload. */
export function holdNamed(ops: readonly Op[], rows: readonly { id: string; reason: string }[], at: string): Op[] {
  const reasons = new Map(rows.map((row) => [row.id, row.reason || "Needs a look"]));
  if (reasons.size === 0) return ops.slice();
  return ops.map((op) => {
    const reason = reasons.get(op.id);
    return reason ? holdOne(op, reason, at) : op;
  });
}

/**
 * Same non-network reason, in a row. The fifth marks the op held.
 * A different reason starts the count over.
 */
export function applyStrike(ops: readonly Op[], id: string, reason: string, at: string): Op[] {
  return ops.map((op) => {
    if (op.id !== id || op.held) return op;
    const count = (op.strikeReason === reason ? (op.strikeCount ?? 0) : 0) + 1;
    if (count >= 5) {
      return { ...holdOne(op, reason, at), strikeReason: reason, strikeCount: count };
    }
    return { ...op, strikeReason: reason, strikeCount: count };
  });
}

/** Ops re-queued after the server acked the same id get one "Needs a look" strike; 5 → held. */
export function strikeReAdded<T extends { id: string; held?: boolean; strikeCount?: number; strikeReason?: string }>(
  ops: T[], sent: T[], applied: string[], now: string,
): T[] {
  const appliedSet = new Set(applied);
  const sentIds = new Set(sent.map((op) => op.id));
  if (!ops.some((op) => appliedSet.has(op.id) && sentIds.has(op.id) && !op.held)) return ops;
  const byId = new Map(sent.map((op) => [op.id, op]));
  return ops.map((op) => {
    if (!appliedSet.has(op.id) || !sentIds.has(op.id) || op.held) return op;
    const prior = byId.get(op.id) ?? op;
    const reason = "Needs a look";
    const count = (prior.strikeReason === reason ? (prior.strikeCount ?? 0) : 0) + 1;
    if (count >= 5) {
      return { ...holdOne(op as unknown as Op, reason, now), strikeReason: reason, strikeCount: count } as unknown as T;
    }
    return { ...op, strikeReason: reason, strikeCount: count };
  });
}

/** Due when never tried, Retry cleared the stamp, or the slow lane has elapsed. */
export function heldReady(op: { held?: boolean; heldTriedAt?: string }, now = Date.now()): boolean {
  if (op.held !== true) return false;
  if (!op.heldTriedAt) return true;
  const at = Date.parse(op.heldTriedAt);
  if (!Number.isFinite(at)) return true;
  return now - at >= HELD_RETRY_MS;
}
