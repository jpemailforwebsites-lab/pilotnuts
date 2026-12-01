import { trackChange } from "./client";

const MIGRATED = "farm.migrated.v1";

/** Copy the on-device book into the pending queue once. Never deletes the source. */
export function migrateLocalIfNeeded(localBook: unknown): void {
  try {
    if (typeof localStorage === "undefined") return;
    if (localStorage.getItem(MIGRATED)) return;
    if (localBook) {
      trackChange("book", "upsert", localBook);
    }
    localStorage.setItem(MIGRATED, "1");
  } catch {
    /* ignore — will retry next load */
  }
}
