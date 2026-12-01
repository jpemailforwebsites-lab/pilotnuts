const KEYS: Record<string, string> = {
  N: "N",
  P: "P",
  K: "K",
  CA: "Ca",
  MG: "Mg",
  S: "S",
  ZN: "Zn",
  B: "B",
  MN: "Mn",
  FE: "Fe",
  CU: "Cu",
  PH: "pH",
  NITROGEN: "N",
  PHOSPHORUS: "P",
  POTASSIUM: "K",
  CALCIUM: "Ca",
  MAGNESIUM: "Mg",
  SULFUR: "S",
  SULPHUR: "S",
  ZINC: "Zn",
  BORON: "B",
  MANGANESE: "Mn",
  IRON: "Fe",
  COPPER: "Cu",
};

/** Plan symbols, not a blind uppercase. Zn must stay Zn so soil ranges still match. */
export function canonNutrientKey(raw: string): string {
  const cleaned = raw.trim().replace(/-N$/i, "");
  if (!cleaned) return "";
  const upper = cleaned.toUpperCase();
  return KEYS[upper] ?? (upper.length === 1 ? upper : cleaned);
}
