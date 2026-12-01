import type { AppliedLine, BudgetTarget, ElementCode, HarvestEntry, LotCost, ProductAnalysis, RemovalRate } from "./types";
export interface LedgerRow {
  element: ElementCode;
  appliedG: number;
  removedG: number;
  balanceG: number;
  targetG: number | null;
  gapG: number | null;
  costPerKg: number | null;
}
export function computeLedger(
  blockId: string,
  elements: ElementCode[],
  applied: AppliedLine[],
  analyses: ProductAnalysis[],
  targets: BudgetTarget[],
  harvests: HarvestEntry[],
  rates: RemovalRate[],
  costs: LotCost[],
): LedgerRow[] {
  return elements.map((el) => {
    const appliedG = applied
      .filter((a) => a.blockId === blockId)
      .reduce((sum, line) => {
        const frac = analyses.find((an) => an.productId === line.productId && an.element === el)?.fraction ?? 0;
        return sum + line.amountG * frac;
      }, 0);
    const removedG = harvests
      .filter((h) => h.blockId === blockId)
      .reduce((sum, h) => {
        const rate = rates.find((r) => r.crop === h.crop && r.element === el);
        if (!rate || rate.gPerUnit == null) return sum;
        return sum + h.yieldAmount * rate.gPerUnit;
      }, 0);
    const target = targets.find((t) => t.blockId === blockId && t.element === el);
    const targetG = target ? target.targetG : null;
    const gapG = targetG == null ? null : targetG - appliedG;
    const costPerKg = (() => {
      const contributing = applied.filter((a) => a.blockId === blockId);
      let totalCost = 0;
      let totalNutrientG = 0;
      for (const line of contributing) {
        const frac = analyses.find((an) => an.productId === line.productId && an.element === el)?.fraction ?? 0;
        if (frac <= 0) continue;
        const cost = costs.find((c) => c.productId === line.productId);
        if (!cost || cost.costPerUnit == null) continue;
        totalCost += line.amountG * cost.costPerUnit;
        totalNutrientG += line.amountG * frac;
      }
      if (totalNutrientG <= 0) return null;
      return (totalCost / totalNutrientG) * 1000;
    })();
    return {
      element: el,
      appliedG,
      removedG,
      balanceG: appliedG - removedG,
      targetG,
      gapG,
      costPerKg,
    };
  });
}
