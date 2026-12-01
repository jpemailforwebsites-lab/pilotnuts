import type { Lot, Movement } from "./ledger";
import { allocateFEFO } from "./fefo";
export function sendOnce(
  productId: string,
  needed: number,
  unit: string,
  sendId: string,
  lots: Lot[],
  movements: Movement[],
  who: string,
  target: string,
): Movement[] {
  const { movements: created } = allocateFEFO(productId, needed, unit, sendId, lots, movements);
  return created.map((m) => ({
    ...m,
    sourceLabel: `${who} · ${target} · ${sendId.slice(0, 6)}`,
  }));
}
