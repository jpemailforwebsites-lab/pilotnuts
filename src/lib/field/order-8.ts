import type { FieldDoc, Op } from "./types.ts";

export function isSampleField(field: { id?: string; name?: string; property?: string | null }): boolean {
  return field.id === "sample-block" || field.property === "Sample data" || field.name === "Sample block";
}

/** One replace per local field the server list does not have and the queue does not already create. */
export function phoneOnlyUploadOps(
  fields: readonly FieldDoc[],
  serverIds: ReadonlySet<string>,
  ops: readonly Op[],
  rejected: readonly { id?: string }[] = [],
): Op[] {
  const covered = new Set(
    ops.filter((op) => op.type === "field.create" || op.type === "field.replace").map((op) => op.fieldId),
  );
  const refused = new Set<string>();
  for (const item of rejected) {
    if (typeof item?.id === "string" && item.id.startsWith("upload-")) refused.add(item.id.slice("upload-".length));
  }
  for (const op of ops) {
    if (op.held && op.id.startsWith("upload-")) refused.add(op.fieldId);
  }
  const upload: Op[] = [];
  for (const field of fields) {
    if (!field?.id || field.deletedAt || field.purgedAt || isSampleField(field)) continue;
    if (serverIds.has(field.id) || covered.has(field.id) || refused.has(field.id)) continue;
    covered.add(field.id);
    upload.push({ id: `upload-${field.id}`, fieldId: field.id, type: "field.replace", baseVersion: 0, doc: field });
  }
  return upload;
}

export function viewerPhoneLine(count: number): string | null {
  if (count < 1) return null;
  if (count === 1) return "This account can only view. 1 field on this phone isn't saved.";
  return `This account can only view. ${count} fields on this phone aren't saved.`;
}

export function signedInStatus(label: string, pending: number, held = 0): string {
  const who = label.trim() || "this account";
  const base = pending > 0 ? `Signed in as ${who} · ${pending} waiting` : `Signed in as ${who} · All saved`;
  if (held < 1) return base;
  return `${base} · ${held === 1 ? "1 needs a look" : `${held} need a look`}`;
}

/** An applied field write with no row has to be inserted again. A live row is left alone. */
export function replayAppliedWithoutRow(op: { id: string; type: string }, hasRow: boolean): boolean {
  if (hasRow) return false;
  return op.type === "field.create" || op.type === "field.replace" || op.id.startsWith("upload-");
}
