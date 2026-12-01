import { isSampleField } from "./order-8.ts";
import type { Op } from "./types.ts";

export type ResetField = {
  id: string;
  name?: string;
  property?: string | null;
  deletedAt?: string | null;
  purgedAt?: string | null;
  version: number;
};

/** Live fields only. Samples, trash, and purged rows stay put. */
export function resetCandidates<T extends ResetField>(fields: readonly T[]): T[] {
  return fields.filter((field) => !!field?.id && !field.deletedAt && !field.purgedAt && !isSampleField(field));
}

export function resetCountLine(count: number): string {
  const n = count === 1 ? "1 field" : `${count} fields`;
  const verb = count === 1 ? "goes" : "go";
  return `${n} ${verb} to Trash. Stock and people stay.`;
}

export function resetToast(count: number): string {
  return count === 1 ? "1 field moved to Trash" : `${count} fields moved to Trash`;
}

/** Trimmed and case-insensitive. */
export function nameMatches(typed: string, farmName: string): boolean {
  const name = farmName.trim();
  if (!name) return false;
  return typed.trim().toLowerCase() === name.toLowerCase();
}

export function resetDeleteOps(fields: readonly ResetField[], idFor: (fieldId: string) => string = (fieldId) => `reset-${fieldId}`): Extract<Op, { type: "field.delete" }>[] {
  return resetCandidates(fields).map((field) => ({
    id: idFor(field.id),
    fieldId: field.id,
    type: "field.delete",
    baseVersion: field.version,
  }));
}

export function restoreOps(fields: readonly ResetField[], ids: readonly string[], idFor: (fieldId: string) => string = (fieldId) => `restore-${fieldId}`): Extract<Op, { type: "field.restore" }>[] {
  return ids.map((id) => ({
    id: idFor(id),
    fieldId: id,
    type: "field.restore",
    baseVersion: fields.find((field) => field.id === id)?.version ?? 0,
  }));
}

/** True when the signed-in user is the farm owner or a farm admin. */
export function canResetFarm(flags: { owner?: boolean; admin?: boolean } | null | undefined): boolean {
  if (!flags) return false;
  return !!(flags.owner || flags.admin);
}
