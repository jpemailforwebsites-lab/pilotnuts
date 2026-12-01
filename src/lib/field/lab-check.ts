/**
 * Check-results roster. The importer and the stress test both use this.
 * A nutrient the reader left out is a folded NOT FOUND row. Spot is not a nutrient.
 */
export type CheckRow = {
  field: string;
  nutrient: string;
  value: string;
  unit: string;
  method: string;
  check: boolean;
  source: string;
  rangeText?: string;
};

export const SCREEN_ALWAYS = ["pH", "Cl"] as const;
export const SCREEN_EXTRA = new Set(["Buffer pH", "Soluble salts", "Excess lime", "EC", "Na"]);
export const SOIL_CHECK_ORDER = ["N", "P", "K", "Ca", "Mg", "S", "Zn", "B", "Mn", "Fe", "Cu"] as const;
export const TISSUE_CHECK_ORDER = ["N", "P", "K", "Ca", "Mg", "S", "Zn", "B", "Mn", "Fe", "Cu"] as const;

export function isScreenRow(row: Pick<CheckRow, "field" | "nutrient">): boolean {
  return (SCREEN_ALWAYS as readonly string[]).includes(row.nutrient)
    || (SCREEN_ALWAYS as readonly string[]).includes(row.field)
    || SCREEN_EXTRA.has(row.field)
    || SCREEN_EXTRA.has(row.nutrient);
}

export function needsCheck(row: Pick<CheckRow, "value">): boolean {
  return !row.value.trim();
}

function byNutrient(a: CheckRow, b: CheckRow): number {
  const order = SOIL_CHECK_ORDER as readonly string[];
  const ia = order.indexOf(a.nutrient);
  const ib = order.indexOf(b.nutrient);
  if (ia === -1 && ib === -1) return 0;
  if (ia === -1) return 1;
  if (ib === -1) return -1;
  return ia - ib;
}

/** Found rows stay. Missing plan nutrients are folded, empty, and marked for NOT FOUND. */
export function checkRoster(source: readonly CheckRow[], nutrients: readonly string[]): CheckRow[] {
  const real = source.filter((row) => !isScreenRow(row));
  const have = new Set(real.map((row) => row.nutrient));
  const missing = nutrients.filter((nutrient) => !have.has(nutrient)).map((nutrient): CheckRow => ({
    field: nutrient,
    nutrient,
    value: "",
    unit: "",
    method: "",
    check: true,
    source: "",
  }));
  return [...real, ...missing].sort(byNutrient);
}
