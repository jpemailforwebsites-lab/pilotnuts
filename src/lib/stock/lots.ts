import type { Lot, Movement } from "./ledger";
import { onHandByLot } from "./ledger";

export type LotFlag = "ok" | "expiring" | "expired" | "none";

/** Calendar add that does not depend on the machine timezone. */
export function addCalendarDays(isoDate: string, days: number): string {
  const [y, m, d] = isoDate.split("-").map((part) => Number(part));
  if (!y || !m || !d) return isoDate;
  const dt = new Date(Date.UTC(y, m - 1, d));
  dt.setUTCDate(dt.getUTCDate() + days);
  return dt.toISOString().slice(0, 10);
}

export function lotStatus(expiry: string | null, today: string): LotFlag {
  if (!expiry) return "none";
  if (expiry < today) return "expired";
  if (expiry <= addCalendarDays(today, 30)) return "expiring";
  return "ok";
}

export function lotsForProduct(lots: Lot[], productId: string, movements: Movement[], today: string) {
  return lots
    .filter((l) => l.productId === productId)
    .map((l) => ({
      ...l,
      onHand: onHandByLot(movements, l.id),
      status: lotStatus(l.expiry, today),
    }))
    .filter((l) => l.onHand > 0)
    .sort((a, b) => {
      if (!a.expiry && !b.expiry) return 0;
      if (!a.expiry) return 1;
      if (!b.expiry) return -1;
      return a.expiry.localeCompare(b.expiry);
    });
}
