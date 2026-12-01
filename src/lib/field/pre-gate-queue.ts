import { summarizeOp } from "./ops.ts";
import type { Op } from "./types.ts";
import type { RejectedEdit } from "../sync/local.ts";

/** Edits queued before sign-in was required. They are not waiting to send. */
export const PRE_GATE_REASON = "Made before sign-in. Not saved.";

export function countsTowardWaiting(reason: string): boolean {
  return reason !== PRE_GATE_REASON;
}

/** Queued edits that still need the server. Rejected rows are not included. */
export function waitingChangeCount(
  ops: { type: string; fieldId: string }[],
  _fields?: { id: string }[],
): number {
  return ops.length;
}

export function movePreGateOps<T extends { ops: Op[]; rejected: RejectedEdit[]; paused: boolean }>(
  local: T,
  alreadySwept: boolean,
): { state: T; swept: boolean } {
  if (alreadySwept) return { state: local, swept: true };
  if (local.ops.length === 0) return { state: local, swept: true };
  const rejected: RejectedEdit[] = [
    ...local.ops.map((op) => ({
      id: op.id,
      summary: summarizeOp(op),
      reason: PRE_GATE_REASON,
      at: new Date().toISOString(),
      op,
    })),
    ...local.rejected,
  ].slice(0, 100);
  return { state: { ...local, ops: [], paused: false, rejected }, swept: true };
}
