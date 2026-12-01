import type { Lot, Movement } from "./ledger.ts";
import { onHand } from "./ledger.ts";
export interface SampleProduct {
  productId: string;
  name: string;
  unit: string;
  kind: "mass" | "volume";
  soilAmendment?: boolean;
}
export function sampleLotNumber(productId: string): string {
  return `SAMPLE-${productId}`;
}

export function seedSampleLots(
  products: SampleProduct[],
  movements: Movement[],
  existing: Lot[],
): Lot[] {
  const out: Lot[] = [];
  for (const p of products) {
    if (existing.some((l) => l.productId === p.productId)) continue;
    const qty = onHand(movements, p.productId);
    if (qty <= 0) continue;
    out.push({
      id: crypto.randomUUID(),
      productId: p.productId,
      lotNumber: sampleLotNumber(p.productId),
      expiry: null,
      supplierId: null,
      locationId: null,
      costTotal: null,
      costPerUnit: null,
      receivedQty: qty,
      unit: p.unit,
      receivedDate: new Date().toISOString().slice(0, 10),
    });
  }
  return out;
}

/** Sample lots were stored as SAMPLE- plus four characters. Expand those to the full product id. */
export function repairSampleLotNumbers(lots: Lot[], products: SampleProduct[]): { lots: Lot[]; changed: boolean } {
  let changed = false;
  const next = lots.map((lot) => {
    const product = products.find((item) => item.productId === lot.productId);
    if (!product) return lot;
    const full = sampleLotNumber(product.productId);
    const cut = `SAMPLE-${product.productId.slice(0, 4)}`;
    if (lot.lotNumber === cut && cut !== full) {
      changed = true;
      return { ...lot, lotNumber: full };
    }
    return lot;
  });
  return { lots: changed ? next : lots, changed };
}
