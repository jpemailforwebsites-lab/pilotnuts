/**
 * Greenhouse sites stay on this device and in backups.
 * Nothing in the app reads them onto a screen or edits them.
 * The only write is a restore of the raw JSON already in a backup.
 */
import { deepMerge } from "../lib/sync/deep-merge.ts";
import { noteDeviceWrite } from "../lib/field/device-queue.ts";

export const GH_STORAGE_KEY = "fv.greenhouse.v1";

/** Stored JSON, unchanged. A missing key is an empty list. Does not write. */
export function readGreenhouseRaw(): unknown {
  if (typeof localStorage === "undefined") return [];
  try {
    const text = localStorage.getItem(GH_STORAGE_KEY);
    if (text == null) return [];
    return JSON.parse(text);
  } catch {
    return [];
  }
}

export function greenhouseSiteIds(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const ids: string[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object" || !("id" in item)) continue;
    const id = (item as { id: unknown }).id;
    if (typeof id === "string" && id) ids.push(id);
  }
  return ids;
}

/**
 * Restore only. Same deep-merge as the rest of a backup.
 * A non-array incoming value does not write and does not remove the key.
 */
export function restoreGreenhouseRaw(incoming: unknown): unknown | null {
  if (!Array.isArray(incoming)) return null;
  if (typeof localStorage === "undefined") return null;
  const merged = deepMerge(readGreenhouseRaw(), incoming);
  localStorage.setItem(GH_STORAGE_KEY, JSON.stringify(merged));
  noteDeviceWrite();
  return merged;
}
