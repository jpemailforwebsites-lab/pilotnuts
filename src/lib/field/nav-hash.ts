/**
 * Tab and Data-view history. The rendered place and the hash are the same string.
 * Scope, filter, and expanded rows are not part of a place, so Back cannot clear them.
 */
export type HashTab = "home" | "field" | "stock" | "apply" | "plan" | "data";
export type DataView = "list" | "n" | "tests" | "harvest" | "export" | "compare";

export type Place = {
  tab: HashTab;
  data: DataView;
  /** Compare season, when the view is compare. */
  year?: number;
};

export type NavEntry = { hash: string; place: Place };
export type NavAction = "stay" | "push" | "back" | "replace";

const TABS: readonly HashTab[] = ["home", "field", "stock", "apply", "plan", "data"];
const VIEWS: readonly DataView[] = ["list", "n", "tests", "harvest", "export", "compare"];

export function normalizePlace(place: Place): Place {
  if (place.tab !== "data") return { tab: place.tab, data: "list" };
  if (place.data !== "compare") return { tab: "data", data: place.data };
  return place.year ? { tab: "data", data: "compare", year: place.year } : { tab: "data", data: "compare" };
}

export function samePlace(a: Place, b: Place): boolean {
  const left = normalizePlace(a);
  const right = normalizePlace(b);
  return left.tab === right.tab && left.data === right.data && (left.year ?? null) === (right.year ?? null);
}

export function hashFor(place: Place): string {
  const next = normalizePlace(place);
  if (next.tab !== "data" || next.data === "list") return `#${next.tab}`;
  if (next.data === "compare" && next.year) return `#data/compare/${next.year}`;
  return `#data/${next.data}`;
}

/** Refresh reads the hash and opens that view. #soil and #foliar stay as old names. */
export function placeFromHash(raw: string): Place | null {
  const hash = raw.replace(/^#/, "").trim();
  if (!hash) return null;
  if (hash === "soil") return { tab: "plan", data: "list" };
  if (hash === "foliar") return { tab: "apply", data: "list" };
  if ((TABS as readonly string[]).includes(hash)) return { tab: hash as HashTab, data: "list" };
  if (hash === "data/n") return { tab: "data", data: "n" };
  if (hash === "data/tests") return { tab: "data", data: "tests" };
  if (hash === "data/harvest") return { tab: "data", data: "harvest" };
  if (hash === "data/export") return { tab: "data", data: "export" };
  if (hash === "data/compare") return { tab: "data", data: "compare" };
  const year = /^data\/compare\/(\d{4})$/.exec(hash);
  if (year) return { tab: "data", data: "compare", year: Number(year[1]) };
  return null;
}

export function isSubviewClose(next: Place, top: Place): boolean {
  const child = normalizePlace(top);
  const parent = normalizePlace(next);
  return parent.tab === "data" && parent.data === "list" && child.tab === "data" && child.data !== "list";
}

/** One navigation. Back from a Data sub-view steps one entry; it does not skip to Home. */
export function navStep(stack: readonly NavEntry[], place: Place): { stack: NavEntry[]; action: NavAction } {
  const next = normalizePlace(place);
  const entry = { hash: hashFor(next), place: next };
  const top = stack[stack.length - 1];
  if (!top) return { stack: [entry], action: "replace" };
  if (samePlace(top.place, next)) return { stack: [...stack], action: "stay" };
  if (isSubviewClose(next, top.place)) {
    if (stack.length > 1) return { stack: stack.slice(0, -1), action: "back" };
    return { stack: [entry], action: "replace" };
  }
  if (top.place.data === next.data && top.place.tab === next.tab && top.place.year == null && next.year != null) {
    return { stack: [...stack.slice(0, -1), entry], action: "replace" };
  }
  return { stack: [...stack, entry], action: "push" };
}

export function navPop(stack: readonly NavEntry[]): NavEntry[] {
  return stack.length > 1 ? stack.slice(0, -1) : [...stack];
}

export function knownHashes(): string[] {
  const hashes = TABS.map((tab) => `#${tab}`);
  for (const view of VIEWS) {
    if (view === "list") continue;
    hashes.push(view === "compare" ? "#data/compare" : `#data/${view}`);
  }
  hashes.push("#data/compare/2025", "#soil", "#foliar");
  return hashes;
}
