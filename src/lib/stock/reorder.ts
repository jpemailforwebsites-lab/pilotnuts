import type { Movement } from "./ledger";
import { onHand } from "./ledger";

export interface ReorderLevel {
  productId: string;
  level: number | null;
  unit: string;
}

export function isBelowReorder(
  productId: string,
  movements: Movement[],
  level: number | null,
): boolean {
  if (level == null) return false;
  return onHand(movements, productId) <= level;
}

export function alerts(
  products: { productId: string; name: string }[],
  movements: Movement[],
  levels: ReorderLevel[],
): { productId: string; name: string; onHand: number; level: number }[] {
  const out: { productId: string; name: string; onHand: number; level: number }[] = [];
  for (const p of products) {
    const lv = levels.find((l) => l.productId === p.productId);
    if (!lv || lv.level == null) continue;
    const oh = onHand(movements, p.productId);
    if (oh <= lv.level) {
      out.push({ productId: p.productId, name: p.name, onHand: oh, level: lv.level });
    }
  }
  return out;
}
