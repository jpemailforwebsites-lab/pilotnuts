/** Account slot, then the base key, then the journal. An empty string does not win. */
export function rememberedPick(input: { slot?: string | null; base?: string | null; journal?: string | null }): string {
  for (const value of [input.slot, input.base, input.journal]) {
    if (typeof value === "string" && value.length > 0) return value;
  }
  return "";
}

/**
 * An edit that lands before the boot load has hydrated must not publish.
 * Publishing moves the snapshot, and the load then throws its result away.
 */
export function deferUntilHydrated<T>(hydrated: boolean, queued: readonly T[], item: T): { queued: T[]; apply: T | null } {
  if (!hydrated) return { queued: [...queued, item], apply: null };
  return { queued: [...queued], apply: item };
}

/** A background edit keeps the field the user already has open. */
export function activeAfterEdit(currentActiveId: string, editedFieldId: string): string {
  return currentActiveId === editedFieldId ? currentActiveId : currentActiveId;
}
