import {
  canConvert,
  convertMass,
  convertVolume,
  type MassUnit,
  type VolumeUnit,
} from "../../lib/units";
import type { StockItem } from "../stock/StockPage";
import type { Movement } from "../../lib/stock/ledger";
import { onHand } from "../../lib/stock/ledger";
import { addCalendarDays } from "../../lib/stock/lots";

export interface ApplyLine {
  id: string;
  productId: string;
  name: string;
  kind: "mass" | "volume";
  amount: number;
  unit: MassUnit | VolumeUnit | "";
}

export type Shortfall = {
  name: string;
  needed: number;
  onHand: number;
  short: number;
  unit: string;
};

export type RateProblem = {
  name: string;
  reason: string;
};

export type ApplyProblems = {
  shortfalls: Shortfall[];
  rates: RateProblem[];
};

const DEFAULT_UNIT = { mass: "lb" as const, volume: "gal" as const };

/** Positive amount, convertible unit, and enough on-hand stock. No agronomic caps. */
export function applyGate(
  stock: StockItem[],
  lines: ApplyLine[],
  displayUnit: { mass: MassUnit; volume: VolumeUnit } = DEFAULT_UNIT,
  movements: Movement[] = [],
): ApplyProblems {
  const stockByProduct = new Map<string, StockItem>();
  stock.forEach((item) => stockByProduct.set(item.productId, item));
  const shortfalls: Shortfall[] = [];
  const rates: RateProblem[] = [];
  for (const line of lines) {
    const product = stockByProduct.get(line.productId);
    const name = line.name || product?.name || line.productId;
    if (!Number.isFinite(line.amount) || line.amount <= 0) {
      rates.push({ name, reason: "Amount is not a positive number" });
      continue;
    }
    if (!line.unit) {
      rates.push({ name, reason: "Missing unit" });
      continue;
    }
    if (!product) {
      rates.push({ name, reason: "No matching stock product" });
      continue;
    }
    if (line.kind !== product.kind) {
      rates.push({ name, reason: "Unit kind does not match stock" });
      continue;
    }
    if (!canConvert(line.unit, product.unit, line.kind)) {
      rates.push({ name, reason: "Unit cannot convert to stock unit" });
      continue;
    }
    const targetUnit = line.kind === "mass" ? displayUnit.mass : displayUnit.volume;
    const needed =
      line.kind === "mass"
        ? convertMass(line.amount, line.unit as MassUnit, displayUnit.mass)
        : convertVolume(line.amount, line.unit as VolumeUnit, displayUnit.volume);
    const tracked = movements.some((m) => m.productId === line.productId);
    const raw = tracked ? onHand(movements, line.productId) : product.amount;
    const onHandDisplay =
      line.kind === "mass"
        ? convertMass(raw, product.unit as MassUnit, displayUnit.mass)
        : convertVolume(raw, product.unit as VolumeUnit, displayUnit.volume);
    if (needed > onHandDisplay) {
      shortfalls.push({
        name,
        needed,
        onHand: onHandDisplay,
        short: needed - onHandDisplay,
        unit: targetUnit,
      });
    }
  }
  return { shortfalls, rates };
}

/** Longest user-entered REI/PHI only. Blank stays null — nothing is filled in. */
export function sendClearance(
  products: { reiHours?: number | null; phiDays?: number | null }[],
  now = new Date(),
  today = now.toISOString().slice(0, 10),
): { reiUntil: string | null; phiUntil: string | null } {
  let maxReiHours = 0;
  let maxPhiDays = 0;
  let anyRei = false;
  let anyPhi = false;
  for (const product of products) {
    if (product.reiHours != null && Number.isFinite(product.reiHours)) {
      anyRei = true;
      maxReiHours = Math.max(maxReiHours, product.reiHours);
    }
    if (product.phiDays != null && Number.isFinite(product.phiDays)) {
      anyPhi = true;
      maxPhiDays = Math.max(maxPhiDays, product.phiDays);
    }
  }
  return {
    reiUntil: anyRei ? new Date(now.getTime() + maxReiHours * 3600_000).toISOString() : null,
    phiUntil: anyPhi ? addCalendarDays(today, maxPhiDays) : null,
  };
}
