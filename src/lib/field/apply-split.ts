import type { Nutrient } from "./budget.ts";
import { recordShare } from "./season-plan.ts";
import type { NutrientShare, NutrientVector } from "./types.ts";

/** One receiving field or varietal. Acreage is read from Field, never typed. */
export type SplitRecipient = {
  key: string;
  fieldId: string;
  /** Empty when the recipient is the whole field. */
  varietalId: string;
  name: string;
  acres: number;
};

export type SplitShare = SplitRecipient & { share: number };

/** A whole-field recipient already covers its varietals. Those varietals are not a second credit. */
export function withoutOverlap(rows: readonly SplitRecipient[]): SplitRecipient[] {
  const whole = new Set(rows.filter((row) => !row.varietalId).map((row) => row.fieldId));
  return rows.filter((row) => !row.varietalId || !whole.has(row.fieldId));
}

export function sharesOf(rows: readonly SplitRecipient[]): { ok: true; shares: SplitShare[] } | { ok: false; reason: string } {
  const kept = withoutOverlap(rows);
  if (kept.length === 0) return { ok: false, reason: "Choose at least one receiving field." };
  if (kept.some((row) => !(row.acres > 0) || !Number.isFinite(row.acres))) {
    return { ok: false, reason: "A receiving field has no acreage, so the split cannot be sent." };
  }
  const total = kept.reduce((sum, row) => sum + row.acres, 0);
  return { ok: true, shares: kept.map((row) => ({ ...row, share: row.acres / total })) };
}

/** Parts sum to the original total. The last part absorbs float residue. */
export function allocateTotal(total: number, shares: readonly number[]): number[] {
  if (shares.length === 0) return [];
  const out: number[] = [];
  let used = 0;
  for (let i = 0; i < shares.length - 1; i += 1) {
    const part = total * shares[i]!;
    out.push(part);
    used += part;
  }
  out.push(total - used);
  return out;
}

export function splitVector(nutrients: NutrientVector, shares: readonly number[]): NutrientVector[] {
  const columns = shares.map(() => ({}) as NutrientVector);
  for (const key of Object.keys(nutrients) as Nutrient[]) {
    const parts = allocateTotal(nutrients[key] ?? 0, shares);
    parts.forEach((part, index) => {
      if (part !== 0) columns[index]![key] = part;
    });
  }
  return columns;
}

/** Fraction of the batch that belongs to the budget currently on screen. */
export function viewedFraction(rows: readonly SplitRecipient[], viewFieldId: string, viewVarietalId: string): number {
  const split = sharesOf(rows);
  if (!split.ok) return 0;
  if (!viewVarietalId) {
    return split.shares.filter((row) => row.fieldId === viewFieldId).reduce((sum, row) => sum + row.share, 0);
  }
  const hit = split.shares.find((row) => row.fieldId === viewFieldId && row.varietalId === viewVarietalId);
  return hit ? hit.share : 0;
}

/**
 * Credit already stored on a record. Later acreage is ignored.
 * A selected log is a subset of Applied: this does not add a second credit.
 */
export function storedCredit(row: { varietalId: string; allocations?: NutrientShare[]; nutrients?: NutrientVector }, scopeId: string, nutrient: Nutrient): number {
  const share = recordShare(row, scopeId);
  if (share === "unresolved") return 0;
  return (row.nutrients?.[nutrient] ?? 0) * share;
}
