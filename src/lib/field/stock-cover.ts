/**
 * Item-sheet supply and coverage. Every nutrient number is nutrientEffect
 * (the same function Apply uses) or a stored send. No new conversion.
 */
import type { Nutrient } from "./budget.ts";
import { formatPlanLb, nutrientEffect, PLAN_NUTRIENTS, seasonTable } from "./season-plan.ts";
import { basisForProduct, type CatalogProduct, type StockBottle } from "./stock.ts";
import { usedFace } from "./send-record.ts";
import type { FieldDoc, NutrientVector } from "./types.ts";

export function countItems(n: number): string {
  return n === 1 ? "1 item" : `${n} items`;
}

/** Usual use is the note written when the product is received. Anything else is unset. */
export function usualRoute(notes: string | null | undefined): "soil" | "foliar" | null {
  const text = (notes ?? "").toLowerCase();
  if (/\broute:\s*foliar\b/.test(text)) return "foliar";
  if (/\broute:\s*soil\b/.test(text)) return "soil";
  return null;
}

/** Same name the Shelf confirm sheet uses for a catalog row. */
export function catalogFill(product: CatalogProduct): { name: string; form: StockBottle["form"]; unit: StockBottle["unit"]; size: number; analysis: Partial<Record<Nutrient, number>> } {
  let name = product.name.replace(/\s+\d.*$/, "").replace(/\s+\d+(?:\.\d+)?-\d.*$/, "").trim() || product.name;
  if (product.id === "cat-fish-hydro") name = "Fish hydrolysate";
  return { name, form: product.form, unit: product.unit, size: product.size, analysis: { ...product.analysis } };
}

export function photoData(value: string | null | undefined): string | undefined {
  if (typeof value !== "string") return undefined;
  if (!value.startsWith("data:image/") || value.length >= 180000) return undefined;
  return value;
}

type SupplyProduct = {
  form: StockBottle["form"];
  unit: string;
  density: number | null;
  analysis: Partial<Record<Nutrient, number>>;
  pkBasis?: StockBottle["pkBasis"] | null;
};

/** Elemental pounds from one unit of product. Route is soil so the result is lb, not grams. */
export function unitSupply(product: SupplyProduct) {
  return nutrientEffect({
    form: product.form,
    unit: product.unit,
    amount: 1,
    density: product.density,
    analysis: product.analysis,
    pkBasis: basisForProduct(product.pkBasis),
    route: "soil",
  });
}

/** Grower-facing pounds. Plan's formatPlanLb, with anything past two decimals rounded so 0.3496 reads 0.35. */
export function formatShownLb(n: number | null | undefined): string {
  if (n == null || !Number.isFinite(n)) return "—";
  const plan = formatPlanLb(n);
  const fraction = plan.includes(".") ? plan.split(".")[1] ?? "" : "";
  if (fraction.length > 2) return (Math.round(n * 100) / 100).toFixed(2);
  return plan;
}

function meetsLeft(shown: number, left: number): boolean {
  return shown + 1e-9 >= left;
}

/** Single coverage line. Unit on the amount, nutrient at the end. */
export function coverLine(row: CoverRow): string {
  const left = formatShownLb(row.left);
  if (meetsLeft(row.shown, row.left)) return `Covers all ${left} lb ${row.nutrient} left`;
  return `Covers ${formatShownLb(row.shown)} of ${left} lb ${row.nutrient}`;
}

/** One nutrient row under a multi-nutrient cover card. */
export function coverRowText(row: CoverRow): string {
  const left = formatShownLb(row.left);
  if (meetsLeft(row.shown, row.left)) return `All ${left} lb`;
  return `${formatShownLb(row.shown)} of ${left} lb`;
}

/** Same words as supplyLine, with grower rounding on each nutrient. */
export function supplyLineShown(product: SupplyProduct): string | null {
  const effect = unitSupply(product);
  const parts = PLAN_NUTRIENTS.flatMap((nutrient) => {
    const value = effect.nutrients[nutrient] ?? 0;
    if (!(value > 0)) return [];
    return [`${formatShownLb(value)} lb ${nutrient}`];
  });
  if (parts.length === 0) return null;
  const weight = product.form === "liquid" && product.unit === "gal" && product.density != null && product.density > 0
    ? ` (${formatShownLb(product.density)} lb)`
    : "";
  return `1 ${product.unit}${weight} gives ${parts.join(" · ")}`;
}

export function supplyLine(product: SupplyProduct): string | null {
  const effect = unitSupply(product);
  const parts = PLAN_NUTRIENTS.flatMap((nutrient) => {
    const value = effect.nutrients[nutrient] ?? 0;
    if (!(value > 0)) return [];
    return [`${formatPlanLb(value)} lb ${nutrient}`];
  });
  if (parts.length === 0) return null;
  const weight = product.form === "liquid" && product.unit === "gal" && product.density != null && product.density > 0
    ? ` (${formatPlanLb(product.density)} lb)`
    : "";
  return `1 ${product.unit}${weight} gives ${parts.join(" · ")}`;
}

export type CoverRow = { nutrient: Nutrient; shown: number; left: number };

export function fieldLeft(doc: FieldDoc, season: number): Partial<Record<Nutrient, number | null>> {
  const out: Partial<Record<Nutrient, number | null>> = {};
  for (const row of seasonTable(doc, "field", season)) out[row.nutrient] = row.leftLb;
  return out;
}

/**
 * Whole-field coverage for a soil usual-use product.
 * Supply is nutrientEffect of the amount on hand, route soil.
 * Shown is min(supply, Plan left). A nutrient is omitted when it is not supplied or left is not above 0.
 */
export function coverageRows(
  product: SupplyProduct,
  onHandAmount: number,
  leftLb: Partial<Record<Nutrient, number | null | undefined>>,
  usual: "soil" | "foliar" | null,
): CoverRow[] | null {
  if (usual !== "soil") return null;
  if (!(onHandAmount > 0)) return null;
  const effect = nutrientEffect({
    form: product.form,
    unit: product.unit,
    amount: onHandAmount,
    density: product.density,
    analysis: product.analysis,
    pkBasis: basisForProduct(product.pkBasis),
    route: "soil",
  });
  const rows: CoverRow[] = [];
  for (const nutrient of PLAN_NUTRIENTS) {
    const supply = effect.nutrients[nutrient] ?? 0;
    const left = leftLb[nutrient];
    if (!(supply > 0) || left == null || !(left > 0)) continue;
    rows.push({ nutrient, shown: Math.min(supply, left), left });
  }
  return rows.length > 0 ? rows : null;
}

export type ProductSend = {
  id: string;
  date: string;
  varietalId: string;
  route: "soil" | "foliar";
  amountLabel: string;
  nutrients: NutrientVector;
};

/** Last sends that named this product. Nutrients are the stored record, not a new calculation. */
export function sendsForProduct(fields: readonly FieldDoc[], productId: string): ProductSend[] {
  const out: ProductSend[] = [];
  const seen = new Set<string>();
  for (const field of fields) {
    for (const row of field.fertilizers) {
      if (row.bottleId !== productId || !row.id || seen.has(row.id)) continue;
      seen.add(row.id);
      out.push({
        id: row.id,
        date: row.date,
        varietalId: row.varietalId || "",
        route: "soil",
        amountLabel: usedFace(row),
        nutrients: row.nutrients ? { ...row.nutrients } : {},
      });
    }
    for (const row of field.sprays) {
      if (row.bottleId !== productId || !row.id || seen.has(row.id)) continue;
      seen.add(row.id);
      out.push({
        id: row.id,
        date: row.date,
        varietalId: row.varietalId || "",
        route: "foliar",
        amountLabel: usedFace(row),
        nutrients: row.nutrients ? { ...row.nutrients } : {},
      });
    }
  }
  out.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : a.id.localeCompare(b.id)));
  return out;
}

export function latestSends(fields: readonly FieldDoc[], productId: string): ProductSend[] {
  return sendsForProduct(fields, productId).slice(0, 3);
}

/** Stored nutrient mass. Soil records are pounds. Foliar records are grams. */
export function storedNutrientText(nutrients: NutrientVector | undefined, route: "soil" | "foliar"): string {
  const unit = route === "foliar" ? "g" : "lb";
  const parts = PLAN_NUTRIENTS.flatMap((nutrient) => {
    const value = nutrients?.[nutrient] ?? 0;
    if (!(value > 0)) return [];
    return [`${formatPlanLb(value)} ${unit} ${nutrient}`];
  });
  return parts.join(" · ");
}
