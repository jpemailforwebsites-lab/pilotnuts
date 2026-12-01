import type { HarvestEntry, RemovalRate } from "./types";
export function removalFor(
  entry: HarvestEntry,
  rates: RemovalRate[],
  element: string,
): number | null {
  const rate = rates.find((r) => r.crop === entry.crop && r.element === element);
  if (!rate || rate.gPerUnit == null) return null;
  return entry.yieldAmount * rate.gPerUnit;
}
