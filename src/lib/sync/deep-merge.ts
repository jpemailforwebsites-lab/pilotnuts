function isPlain(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function idOf(item: unknown): string | null {
  if (!item || typeof item !== "object" || !("id" in item)) return null;
  const id = (item as { id: unknown }).id;
  return typeof id === "string" || typeof id === "number" ? String(id) : null;
}

function isIdArray(items: unknown[]): boolean {
  return items.length > 0 && items.every((item) => idOf(item) != null);
}

/** Union of keys. Id-lists merge by id. Positional lists keep a longer local tail. Nothing local is dropped. */
export function deepMerge(local: unknown, incoming: unknown): unknown {
  if (Array.isArray(local) && Array.isArray(incoming)) {
    if (incoming.length === 0) return local.slice();
    if (local.length === 0) return incoming.slice();
    if (isIdArray(local) && isIdArray(incoming)) {
      const map = new Map<string, unknown>();
      for (const item of local) map.set(idOf(item)!, item);
      for (const item of incoming) {
        const id = idOf(item)!;
        const prev = map.get(id);
        map.set(id, prev === undefined ? item : deepMerge(prev, item));
      }
      return [...map.values()];
    }
    const n = Math.max(local.length, incoming.length);
    const out: unknown[] = [];
    for (let i = 0; i < n; i += 1) {
      if (i >= incoming.length) out.push(local[i]);
      else if (i >= local.length) out.push(incoming[i]);
      else out.push(deepMerge(local[i], incoming[i]));
    }
    return out;
  }
  if (isPlain(local) && isPlain(incoming)) {
    const out: Record<string, unknown> = { ...local };
    for (const [key, value] of Object.entries(incoming)) {
      out[key] = key in local ? deepMerge(local[key], value) : value;
    }
    return out;
  }
  return incoming === undefined ? local : incoming;
}

export { isPlain };
