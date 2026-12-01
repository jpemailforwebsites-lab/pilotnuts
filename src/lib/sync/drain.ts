export type AckOp = {
  id: string;
  fieldId?: string;
  type?: string;
  at?: string;
  queuedAt?: string;
};

export type AckResult = { ok: boolean; stale?: boolean; network?: boolean };

/**
 * navigator.onLine is only a hint. A false reading must not freeze the queue:
 * the flush still posts, and a failed fetch is what marks the device offline.
 */
export function shouldAttemptSync(_onLine: boolean | undefined): boolean {
  return true;
}

export function opUpdatedAt(op: { at?: string; queuedAt?: string }): string {
  if (typeof op.at === "string" && op.at) return op.at;
  if (typeof op.queuedAt === "string" && op.queuedAt) return op.queuedAt;
  return "";
}

/** Ids the server acked. Anything not listed stays queued. Nothing is dropped. */
export async function ackFieldOps(
  ops: readonly AckOp[],
  post: (body: unknown) => Promise<AckResult>,
): Promise<{ acked: string[]; network: boolean }> {
  const acked: string[] = [];
  for (const op of ops) {
    let result: AckResult;
    try {
      result = await post({
        id: op.id,
        collection: "field-ops",
        kind: "upsert",
        payload: {
          id: op.id,
          updatedAt: opUpdatedAt(op),
          type: op.type ?? "",
          fieldId: op.fieldId ?? "",
        },
      });
    } catch {
      return { acked, network: true };
    }
    if (result.network) return { acked, network: true };
    if (result.ok || result.stale) acked.push(op.id);
  }
  return { acked, network: false };
}
