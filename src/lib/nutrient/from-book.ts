import type { FieldDoc } from "../field/types";
import type { StockBottle } from "../field/stock";
import type { Lot } from "../stock/ledger";
import { canConvert, convertVolume, toGrams, type MassUnit, type VolumeUnit } from "../units";
import type { LedgerRow } from "./ledger";
import type { AppliedLine, ElementCode, LotCost, ProductAnalysis } from "./types";

const MASS: readonly MassUnit[] = ["lb", "oz", "kg", "g"];
const VOLUME: readonly VolumeUnit[] = ["gal", "L", "ml", "fl oz"];

function isMass(unit: string): unit is MassUnit {
  return (MASS as readonly string[]).includes(unit);
}

function toGal(amount: number, unit: string): number | null {
  if (unit === "qt") return amount * 0.25;
  if ((VOLUME as readonly string[]).includes(unit) && canConvert(unit, "gal", "volume")) {
    return convertVolume(amount, unit as VolumeUnit, "gal");
  }
  return null;
}

/** Grams of product. Liquid needs the density stored on the bottle. No stand-in density. */
export function productGrams(bottle: StockBottle, containers: number): number | null {
  if (!(containers > 0) || !(bottle.size > 0)) return null;
  const raw = containers * bottle.size;
  if (bottle.form === "dry") {
    if (!isMass(bottle.unit)) return null;
    const grams = toGrams(raw, bottle.unit);
    return grams > 0 ? grams : null;
  }
  if (!(bottle.density && bottle.density > 0)) return null;
  const gal = toGal(raw, bottle.unit);
  if (gal == null) return null;
  const grams = gal * bottle.density * toGrams(1, "lb");
  return grams > 0 ? grams : null;
}

export function appliedFromBook(doc: FieldDoc, bottles: readonly StockBottle[]): { lines: AppliedLine[]; skippedNoDensity: number } {
  const lines: AppliedLine[] = [];
  let skippedNoDensity = 0;
  const push = (sendId: string, date: string, bottleId: string | undefined, containers: number | undefined) => {
    if (!bottleId || !(containers && containers > 0)) return;
    const bottle = bottles.find((item) => item.id === bottleId);
    if (!bottle) return;
    const grams = productGrams(bottle, containers);
    if (grams == null) {
      if (bottle.form === "liquid") skippedNoDensity += 1;
      return;
    }
    lines.push({ sendId, blockId: doc.id, productId: bottle.id, amountG: grams, date });
  };
  for (const spray of doc.sprays) push(spray.id, spray.date, spray.bottleId, spray.containers);
  for (const row of doc.fertilizers) push(row.id, row.date, row.bottleId, row.containers);
  return { lines, skippedNoDensity };
}

/** Guaranteed analysis is percent by weight. Blank or zero is left out, not treated as a rate. */
export function analysesFromBottles(bottles: readonly StockBottle[]): ProductAnalysis[] {
  const out: ProductAnalysis[] = [];
  for (const bottle of bottles) {
    for (const [element, percent] of Object.entries(bottle.analysis) as [ElementCode, number][]) {
      if (!(percent > 0)) continue;
      out.push({ productId: bottle.id, element, fraction: percent / 100 });
    }
  }
  return out;
}

function gramsOfAmount(amount: number, unit: string, densityLbPerGal: number | null): number | null {
  if (!(amount > 0)) return null;
  if (isMass(unit)) return toGrams(amount, unit);
  if (!(densityLbPerGal && densityLbPerGal > 0)) return null;
  const gal = toGal(amount, unit);
  if (gal == null) return null;
  return gal * densityLbPerGal * toGrams(1, "lb");
}

function perGram(lot: Lot, densityLbPerGal: number | null): { perG: number; grams: number } | null {
  const perUnit = lot.costPerUnit != null && Number.isFinite(lot.costPerUnit)
    ? lot.costPerUnit
    : lot.costTotal != null && lot.receivedQty > 0 && Number.isFinite(lot.costTotal)
      ? lot.costTotal / lot.receivedQty
      : null;
  if (perUnit == null) return null;
  const one = gramsOfAmount(1, lot.unit, densityLbPerGal);
  const grams = gramsOfAmount(lot.receivedQty, lot.unit, densityLbPerGal);
  if (one == null || !(one > 0) || grams == null || !(grams > 0)) return null;
  return { perG: perUnit / one, grams };
}

/**
 * One cost per product, in dollars per gram, so the ledger's gram math holds.
 * Missing cost or a volume lot with no density stays null. Different lot prices
 * are weighted by the received grams the user entered.
 */
export function costsFromLots(lots: readonly Lot[], bottles: readonly StockBottle[]): LotCost[] {
  const density = new Map(bottles.map((bottle) => [bottle.id, bottle.density]));
  const ids = [...new Set(lots.map((lot) => lot.productId))];
  return ids.map((productId) => {
    const rows = lots.filter((lot) => lot.productId === productId);
    let dollars = 0;
    let grams = 0;
    for (const lot of rows) {
      const priced = perGram(lot, density.get(productId) ?? null);
      if (!priced) return { productId, costPerUnit: null, unit: "g" };
      dollars += priced.perG * priced.grams;
      grams += priced.grams;
    }
    if (!(grams > 0)) return { productId, costPerUnit: null, unit: "g" };
    return { productId, costPerUnit: dollars / grams, unit: "g" };
  });
}

/** A partial price is not a cost per kg. Analysis that is missing never contributes. */
export function hidePartialCost(
  rows: LedgerRow[],
  blockId: string,
  applied: AppliedLine[],
  analyses: ProductAnalysis[],
  costs: LotCost[],
): LedgerRow[] {
  return rows.map((row) => {
    const lines = applied.filter((line) => line.blockId === blockId);
    let saw = false;
    let missing = false;
    for (const line of lines) {
      const frac = analyses.find((an) => an.productId === line.productId && an.element === row.element)?.fraction ?? 0;
      if (frac <= 0) continue;
      saw = true;
      const cost = costs.find((item) => item.productId === line.productId);
      if (!cost || cost.costPerUnit == null) missing = true;
    }
    if (!saw || missing) return { ...row, costPerKg: null };
    return row;
  });
}
