import type { Lot, Movement } from "./ledger.ts";
import { onHand, onHandByLot, recordUsed } from "./ledger.ts";

const DUST = 1e-4;

/** Draw from earliest expiry first. Lots with no expiry go last. Does not invent a lot. */
export function allocateFEFO(
  productId: string,
  needed: number,
  unit: string,
  sendId: string,
  lots: Lot[],
  movements: Movement[],
): { movements: Movement[]; short: number } {
  const candidates = lots
    .filter((l) => l.productId === productId)
    .map((l) => ({ lot: l, available: onHandByLot(movements, l.id) }))
    .filter((c) => c.available > 0)
    .sort((a, b) => {
      if (!a.lot.expiry && !b.lot.expiry) return 0;
      if (!a.lot.expiry) return 1;
      if (!b.lot.expiry) return -1;
      return a.lot.expiry.localeCompare(b.lot.expiry);
    });
  const created: Movement[] = [];
  let remain = needed;
  for (const c of candidates) {
    if (remain <= DUST) break;
    const take = Math.min(remain, c.available);
    created.push(recordUsed(productId, take, unit, sendId, c.lot.id));
    remain -= take;
  }
  return { movements: created, short: remain > DUST ? remain : 0 };
}

/**
 * FEFO lots first, then movements that have no lot. Never draws more than
 * onHand. A physical count with no lot still caps the total, so a later send
 * cannot push the book below zero. Anything over on hand is short and nothing
 * is drawn: Send refuses the existing "is short" message. Old rows stay as written.
 */
export function allocateSend(
  productId: string,
  needed: number,
  unit: string,
  sendId: string,
  lots: Lot[],
  movements: Movement[],
): { movements: Movement[]; short: number } {
  if (!(needed > DUST)) return { movements: [], short: 0 };
  const room = Math.max(0, onHand(movements, productId));
  if (needed > room + DUST) return { movements: [], short: needed - room };
  const alloc = allocateFEFO(productId, needed, unit, sendId, lots, movements);
  if (alloc.short <= DUST) return alloc;
  const unlotted = movements
    .filter((m) => m.productId === productId && !m.lotId)
    .reduce((sum, m) => sum + m.quantity, 0);
  const take = Math.min(alloc.short, Math.max(0, unlotted));
  if (take <= DUST) return alloc;
  return {
    movements: [...alloc.movements, recordUsed(productId, take, unit, sendId)],
    short: alloc.short - take > DUST ? alloc.short - take : 0,
  };
}
