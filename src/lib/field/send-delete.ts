import { isRecoveredEntry, rowMatchesSend } from "./send-record.ts";
import type { FieldDoc, Op } from "./types.ts";

/** Every soil or foliar row of this send, on every field that still has it. */
export function deleteSendOps(fields: readonly FieldDoc[], route: "foliar" | "soil", eventKey: string): Op[] {
  const key = eventKey.trim();
  if (!key) return [];
  const ops: Op[] = [];
  for (const field of fields) {
    const source = route === "foliar" ? field.sprays : field.fertilizers;
    for (const row of source) {
      if (!rowMatchesSend(row, key)) continue;
      ops.push(route === "foliar"
        ? { id: crypto.randomUUID(), fieldId: field.id, type: "spray.delete", sprayId: row.id, baseVersion: field.version }
        : { id: crypto.randomUUID(), fieldId: field.id, type: "fert.delete", entryId: row.id, baseVersion: field.version });
    }
  }
  return ops;
}

/** Ledger source ids for this send: the event, and each row id a draw may have used. */
export function sendStockIds(fields: readonly FieldDoc[], route: "foliar" | "soil", eventKey: string): string[] {
  const key = eventKey.trim();
  const ids = new Set<string>();
  if (key) ids.add(key);
  for (const field of fields) {
    const source = route === "foliar" ? field.sprays : field.fertilizers;
    for (const row of source) {
      if (!rowMatchesSend(row, key)) continue;
      ids.add(row.id);
      if (row.eventId && !(isRecoveredEntry(row) && row.eventId !== row.id)) ids.add(row.eventId);
    }
  }
  return [...ids];
}
