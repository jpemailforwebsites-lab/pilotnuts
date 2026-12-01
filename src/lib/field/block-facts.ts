import type { BlockFacts, BlockFactsChange, BlockFloor, BlockIrrigation, BlockPrunings, FieldDoc, Op, Varietal } from "./types.ts";

/** Chip labels → stored keys. Only the keys are stored. */
export const BLOCK_IRRIGATION_CHIPS: readonly { label: string; key: BlockIrrigation }[] = [
  { label: "None", key: "none" },
  { label: "Drip", key: "drip" },
  { label: "Sprinkler", key: "sprinkler" },
  { label: "Furrow", key: "furrow" },
];
export const BLOCK_FLOOR_CHIPS: readonly { label: string; key: BlockFloor }[] = [
  { label: "Legume", key: "legume" },
  { label: "Winter", key: "winter" },
  { label: "Summer", key: "summer" },
  { label: "Sod", key: "sod" },
  { label: "Bare", key: "bare" },
];
export const BLOCK_PRUNINGS_CHIPS: readonly { label: string; key: BlockPrunings }[] = [
  { label: "Left", key: "left" },
  { label: "Removed", key: "removed" },
];

function known<T extends string>(value: unknown, chips: readonly { key: T }[]): T | undefined {
  return chips.find((chip) => chip.key === value)?.key;
}

/** Known keys and values only. Deficit only with drip. No fact left → undefined (no empty husk). */
export function cleanBlockFacts(raw: unknown): BlockFacts | undefined {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  const item = raw as Record<string, unknown>;
  const out: BlockFacts = {};
  const irrigation = known(item.irrigation, BLOCK_IRRIGATION_CHIPS);
  const floor = known(item.floor, BLOCK_FLOOR_CHIPS);
  const prunings = known(item.prunings, BLOCK_PRUNINGS_CHIPS);
  if (irrigation) out.irrigation = irrigation;
  if (irrigation === "drip" && item.deficit === true) out.deficit = true;
  if (floor) out.floor = floor;
  if (prunings) out.prunings = prunings;
  if (!out.irrigation && !out.floor && !out.prunings) return undefined;
  if (typeof item.updatedAt === "string" && item.updatedAt.length <= 40) out.updatedAt = item.updatedAt;
  return out;
}

/** applyOp side: put one change onto the stored object. null clears a key; undefined/absent leaves it. */
export function mergeBlockFacts(current: unknown, change: unknown): BlockFacts | undefined {
  const next: Record<string, unknown> = { ...(cleanBlockFacts(current) ?? {}) };
  if (change && typeof change === "object" && !Array.isArray(change)) {
    for (const [key, value] of Object.entries(change as Record<string, unknown>)) {
      if (value === undefined) continue;
      if (value === null) delete next[key];
      else next[key] = value;
    }
  }
  return cleanBlockFacts(next);
}

function sameFacts(a: BlockFacts | undefined, b: BlockFacts | undefined): boolean {
  return (a?.irrigation ?? null) === (b?.irrigation ?? null)
    && !!a?.deficit === !!b?.deficit
    && (a?.floor ?? null) === (b?.floor ?? null)
    && (a?.prunings ?? null) === (b?.prunings ?? null);
}

/** Collapsed summary: irrigation · floor · prunings, a dash for each blank. No rootstock, no Deficit. */
export function blockFactsSummary(raw: unknown): string {
  const facts = cleanBlockFacts(raw);
  const irrigation = BLOCK_IRRIGATION_CHIPS.find((chip) => chip.key === facts?.irrigation)?.label ?? "—";
  const floor = BLOCK_FLOOR_CHIPS.find((chip) => chip.key === facts?.floor)?.label ?? "—";
  const prunings = BLOCK_PRUNINGS_CHIPS.find((chip) => chip.key === facts?.prunings)?.label ?? "—";
  return `${irrigation} · ${floor} · ${prunings}`;
}

/** One field.meta op for one tap, or null when the stored facts would not change (no op, no history line). */
export function blockFactsOp(doc: FieldDoc, change: BlockFactsChange, nowIso: string = new Date().toISOString()): Op | null {
  const before = cleanBlockFacts(doc.blockFacts);
  if (sameFacts(before, mergeBlockFacts(before, change))) return null;
  return {
    id: crypto.randomUUID(),
    fieldId: doc.id,
    type: "field.meta",
    baseVersion: doc.version,
    patch: { blockFacts: { ...change, updatedAt: nowIso } },
  };
}

/**
 * Rootstock for the Plan scope. `varietal` is set only when the card may edit it:
 * a selected varietal, or whole field with exactly one active varietal. Whole field with
 * two or more varietals shows the shared text (or "" when blank or mixed) and offers no editor.
 */
export function rootstockView(doc: FieldDoc, scopeId: string): { text: string; varietal: Varietal | null } {
  const active = doc.varietals.filter((item) => !item.deletedAt);
  if (scopeId !== "field") {
    const one = active.find((item) => item.id === scopeId) ?? null;
    return { text: (one?.rootstock ?? "").trim(), varietal: one };
  }
  if (active.length === 1) return { text: (active[0]!.rootstock ?? "").trim(), varietal: active[0]! };
  const texts = new Set(active.map((item) => (item.rootstock ?? "").trim()));
  return { text: texts.size === 1 ? [...texts][0]! : "", varietal: null };
}

/** One varietal.patch (the whole varietal, as every rootstock editor sends), or null when unchanged. Never touches blockFacts. */
export function rootstockOp(doc: FieldDoc, varietal: Varietal, text: string): Op | null {
  const next = text.trim().slice(0, 40);
  if (next === (varietal.rootstock ?? "").trim()) return null;
  return {
    id: crypto.randomUUID(),
    fieldId: doc.id,
    type: "varietal.patch",
    baseVersion: doc.version,
    varietal: { ...varietal, rootstock: next },
  };
}
