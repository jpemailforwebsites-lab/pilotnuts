import type { Nutrient } from "../field/budget.ts";
import { appliedAcreRate, formatLedgerAmount } from "../field/nutrient-ledger.ts";
import type { FieldDoc } from "../field/types.ts";

const NUTRIENTS = new Set<string>(["N", "P", "K", "Ca", "Mg", "S", "Zn", "B", "Mn", "Fe", "Cu"]);

export type LabLedger = { doc: FieldDoc; scopeId: string; season: number };

/** Per-acre Applied from the same soil ledger Plan uses. Null when the rate cannot be known. */
export function labAppliedRate(doc: FieldDoc, scopeId: string, season: number, nutrient: string): number | null {
  if (!NUTRIENTS.has(nutrient)) return null;
  return appliedAcreRate(doc, "soil", scopeId, nutrient as Nutrient, season).rate;
}

/** Same tenths Plan prints, so 9.4 stays 9.4. */
export function formatLabAmount(n: number | null | undefined): string {
  return formatLedgerAmount(n);
}

/** Left is Needed minus Applied, and it does not go below 0. */
export function labLeftAmount(needed: number, applied: number | null): number {
  return Math.max(0, needed - (applied ?? 0));
}
