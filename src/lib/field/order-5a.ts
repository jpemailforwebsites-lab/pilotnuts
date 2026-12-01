import type { SendRecord } from "./send-log.ts";

/** One file. Sends and stock ride with the book so a restore is not a partial copy. */
export function completeBackupFile(book: Record<string, unknown>, sends: readonly unknown[], stock: readonly unknown[], lots: readonly unknown[]): Record<string, unknown> {
  return { kind: "fieldview-backup", ...book, sends: [...sends], stock: [...stock], lots: [...lots] };
}

/** Add ids the phone does not have. An id already here is left alone. Nothing already stored is removed. */
export function mergeRows<T extends { id: string }>(local: readonly T[], incoming: readonly T[]): T[] {
  const map = new Map<string, T>();
  for (const row of local) {
    if (row?.id) map.set(row.id, row);
  }
  for (const row of incoming) {
    if (!row?.id || map.has(row.id)) continue;
    map.set(row.id, row);
  }
  return [...map.values()];
}

export type RestoreOp = {
  id: string;
  fieldId: string;
  type: "field.replace";
  baseVersion: number;
  doc: unknown;
};

/** One replace per restored field that is not already queued. The signed-in sync posts these. */
export function restoreFieldOps(
  fields: readonly { id?: string; version?: number }[],
  existing: readonly { id?: string; fieldId?: string; type?: string }[],
): RestoreOp[] {
  const covered = new Set(
    existing
      .filter((op) => op.type === "field.create" || op.type === "field.replace")
      .map((op) => op.fieldId)
      .filter((id): id is string => !!id),
  );
  const ops: RestoreOp[] = [];
  for (const field of fields) {
    if (!field?.id || covered.has(field.id)) continue;
    covered.add(field.id);
    ops.push({
      id: `restore-${field.id}`.slice(0, 80),
      fieldId: field.id,
      type: "field.replace",
      baseVersion: typeof field.version === "number" ? field.version : 0,
      doc: field,
    });
  }
  return ops;
}

/** Signed-out work is still on the phone. A signed-in book with nothing waiting says nothing. */
export function phoneWaitingBanner(signedIn: boolean, pending: number): string | null {
  if (signedIn || pending <= 0) return null;
  return "Sign in to save. Changes on this phone are still waiting.";
}

export function sendIds(rows: readonly { id?: string }[]): string[] {
  return rows.map((row) => row.id).filter((id): id is string => !!id);
}

/** Server posts stay at or under this size. The caller walks every batch, not the first one. */
export const SEND_BATCH = 500;

export function sendBatches<T>(records: readonly T[], size = SEND_BATCH): T[][] {
  if (records.length === 0) return [];
  const n = size > 0 ? Math.floor(size) : records.length;
  const batches: T[][] = [];
  for (let i = 0; i < records.length; i += n) batches.push(records.slice(i, i + n));
  return batches;
}

/** Signed-out work stays. A sync that saved no ids does not drop what is still queued. */
export function queueAfterSync<T extends { id: string }>(signedIn: boolean, ops: readonly T[], savedIds: readonly string[]): T[] {
  if (!signedIn || savedIds.length === 0) return ops.slice();
  const saved = new Set(savedIds);
  return ops.filter((op) => !saved.has(op.id));
}

export function everySendQueued(records: readonly SendRecord[], batches: readonly SendRecord[][]): boolean {
  const posted = new Set(batches.flat().map((row) => row.id));
  return records.every((row) => posted.has(row.id)) && posted.size === records.length;
}
