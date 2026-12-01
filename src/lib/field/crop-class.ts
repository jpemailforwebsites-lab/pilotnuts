// Stored crop ids pass through. The app no longer shows or plans from them.
import type { Varietal } from "./types.ts";

const KNOWN_CROP_IDS = new Set(["grape", "blueberry"]);

/** A stored id counts only when it is in the catalog. Names, colors, and health do not. */
export function explicitCropId(value: unknown): string {
  return typeof value === "string" && KNOWN_CROP_IDS.has(value) ? value : "";
}

export function varietalCropId(varietal: Pick<Varietal, "cropId"> | null | undefined): string {
  return explicitCropId(varietal?.cropId);
}

/** True when a stored tag is present and is not grape. Display only. Does not rewrite the tag. */
export function hasOldCropTag(doc: {
  cropIds?: readonly unknown[] | null;
  varietals?: readonly { cropId?: unknown }[] | null;
} | null | undefined): boolean {
  if (!doc) return false;
  for (const id of doc.cropIds ?? []) {
    const kept = explicitCropId(id);
    if (kept && kept !== "grape") return true;
  }
  for (const item of doc.varietals ?? []) {
    const kept = explicitCropId(item.cropId);
    if (kept && kept !== "grape") return true;
  }
  return false;
}
