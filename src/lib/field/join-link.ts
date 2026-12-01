export const JOIN_KEY = "fv.pendingJoin";
export const JOIN_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
export const JOIN_MISSING_LINE = "No invite for this account. Sign in with the email it was sent to.";
export type JoinStep = "here" | "switch" | "missing";

const FARM_ID = /^farm-[A-Za-z0-9-]{1,80}$/;

export function joinIdFromSearch(search: string): string {
  try {
    const cleaned = search.startsWith("?") ? search.slice(1) : search;
    const params = new URLSearchParams(cleaned);
    const id = (params.get("join") || "").trim();
    return FARM_ID.test(id) ? id : "";
  } catch {
    return "";
  }
}

export function stashJoin(search: string, storage: Storage | null | undefined, now: number): string {
  const id = joinIdFromSearch(search);
  if (id && storage) {
    try {
      storage.setItem(JOIN_KEY, JSON.stringify({ id: id, at: now }));
    } catch {
      /* ignore */
    }
  }
  return id;
}

export function readJoin(storage: Storage | null | undefined, now: number): string {
  if (!storage) return "";
  let raw = "";
  try {
    raw = storage.getItem(JOIN_KEY) || "";
  } catch {
    return "";
  }
  if (!raw) return "";
  try {
    const parsed = JSON.parse(raw);
    if (
      typeof parsed.id !== "string" ||
      !FARM_ID.test(parsed.id) ||
      typeof parsed.at !== "number" ||
      !isFinite(parsed.at) ||
      parsed.at > now + 60000 ||
      now - parsed.at > JOIN_MAX_AGE_MS
    ) {
      try {
        storage.removeItem(JOIN_KEY);
      } catch {
        /* ignore */
      }
      return "";
    }
    return parsed.id;
  } catch {
    try {
      storage.removeItem(JOIN_KEY);
    } catch {
      /* ignore */
    }
    return "";
  }
}

export function clearJoin(storage: Storage | null | undefined): void {
  if (!storage) return;
  try {
    storage.removeItem(JOIN_KEY);
  } catch {
    /* ignore */
  }
}

export function joinStep(pending: string, farms: { id: string }[], activeId: string): JoinStep {
  if (pending === activeId) return "here";
  if (farms.some((f) => f.id === pending)) return "switch";
  return "missing";
}
