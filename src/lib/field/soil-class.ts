/**
 * Soil lab → Low / Fine / High. One table. Tissue bands stay in season-plan.
 * A value is classified only in ppm (mg/kg is the same number) on the listed method.
 * K, Ca and Mg may also arrive as meq/100g (OSU EC 1478 Table 13).
 */
import type { Nutrient } from "./budget.ts";
import { MACRO, MICRO } from "./budget.ts";

export const WSU_EM111E = "https://pubs.extension.wsu.edu/product/vineyard-nutrient-management-in-washington-state-replaces-pnw622-publication/";
export const OSU_EC_1478 = "https://extension.oregonstate.edu/catalog/pub/ec-1478-soil-test-interpretation-guide";
export const CDFA_FREP = "https://www.cdfa.ca.gov/is/ffldrs/frep/FertilizationGuidelines/Grapevines.html";

export const SOIL_METHOD_PICKS = [
  "Olsen",
  "Bray P1",
  "Mehlich-3",
  "Ammonium acetate",
  "Hot water",
  "DTPA",
  "KCl nitrate",
  "Other",
] as const;

export type SoilMethodPick = (typeof SOIL_METHOD_PICKS)[number];

/** Methods the classifier understands. Mehlich-3, kit and Unknown never get a class. */
export type SoilMethod =
  | "Olsen"
  | "Bray P1"
  | "Mehlich-3"
  | "Ammonium acetate"
  | "Hot water"
  | "DTPA"
  | "KCl nitrate"
  | "sulfate-S"
  | "kit"
  | "Unknown";

export type SoilLevel = "Low" | "Fine" | "High";

export type SoilBand = {
  nutrient: Nutrient;
  method: SoilMethod;
  /** Low is below this. Fine starts here. */
  low: number;
  /** High is above this. Null means there is no High (Bray P1). */
  high: number | null;
  source: string;
  note: string;
};

/** Published cutoffs only. Low is below `low`. High is above `high`. The rest is Fine. */
export const SOIL_BANDS: readonly SoilBand[] = [
  { nutrient: "P", method: "Olsen", low: 6, high: 8, source: WSU_EM111E, note: "WSU EM111E (2018) Table 10" },
  { nutrient: "P", method: "Bray P1", low: 8, high: null, source: CDFA_FREP, note: "CDFA FREP grapevines. No High." },
  { nutrient: "K", method: "Ammonium acetate", low: 100, high: 220, source: WSU_EM111E, note: "WSU EM111E (2018) Table 10" },
  { nutrient: "Mg", method: "Ammonium acetate", low: 60, high: 300, source: WSU_EM111E, note: "Low: WSU EM111E text. High: OSU EC 1478" },
  { nutrient: "Ca", method: "Ammonium acetate", low: 500, high: 2000, source: WSU_EM111E, note: "WSU EM111E (2018) Table 10" },
  { nutrient: "S", method: "sulfate-S", low: 4, high: 25, source: WSU_EM111E, note: "WSU EM111E (2018) Table 10, sulfate-S" },
  { nutrient: "B", method: "Hot water", low: 0.5, high: 1.1, source: WSU_EM111E, note: "WSU EM111E (2018) Table 10" },
  { nutrient: "Zn", method: "DTPA", low: 0.5, high: 2.5, source: WSU_EM111E, note: "WSU EM111E (2018) Table 10" },
  { nutrient: "Mn", method: "DTPA", low: 10, high: 25, source: WSU_EM111E, note: "WSU EM111E (2018) Table 10" },
  { nutrient: "Cu", method: "DTPA", low: 0.4, high: 1, source: WSU_EM111E, note: "WSU EM111E (2018) Table 10" },
];

const MEQ_TO_PPM: Partial<Record<Nutrient, number>> = { K: 390, Ca: 200, Mg: 121 };

export type SoilJudge =
  | { level: SoilLevel }
  | { level: null; reason: "kit" | "unmatched" | "excluded" };

/** Read-only. Does not rewrite a saved report. */
export function readSoilMethod(text: string): SoilMethod {
  const raw = text.trim().toLowerCase();
  if (!raw) return "Unknown";
  if (/kit|\bhome\b/.test(raw)) return "kit";
  if (raw.includes("mehlich")) return "Mehlich-3";
  if (raw.includes("olsen") || raw.includes("bicarbonate") || /^o\s*-?\s*p$/.test(raw)) return "Olsen";
  if (raw.includes("bray")) return "Bray P1";
  if (raw.includes("ammonium acetate") || raw.includes("nh4oac") || raw.includes("nh4-oac")) return "Ammonium acetate";
  if (raw.includes("hot water")) return "Hot water";
  if (raw.includes("dtpa")) return "DTPA";
  if (raw.includes("kcl") || raw.includes("kcl nitrate")) return "KCl nitrate";
  if (raw.includes("sulfate")) return "sulfate-S";
  return "Unknown";
}

/** A picker value when the report text names one. Blank means leave the row on the report text. */
export function suggestedSoilMethod(text: string): SoilMethodPick | "" {
  const method = readSoilMethod(text);
  return (SOIL_METHOD_PICKS as readonly string[]).includes(method) ? method as SoilMethodPick : "";
}

/** Report method that will be stored: typed line, else the row the grower picked. */
export function soilReportMethod(typed: string, rowMethods: readonly string[]): string {
  const text = typed.trim();
  if (text) return text;
  return rowMethods.map((item) => item.trim()).find(Boolean) || "";
}

/** Result method that will be stored. A shown picker value is saved even when the row state was still blank. */
export function soilResultMethod(reportText: string, rowMethod: string): string {
  const row = rowMethod.trim();
  if (row) return row;
  const text = reportText.trim();
  return suggestedSoilMethod(text) || text;
}

/** ppm, or null when this unit is not classified. meq/100g only for K, Ca and Mg. */
export function soilPpm(nutrient: Nutrient, value: number, unit: string): number | null {
  if (!Number.isFinite(value)) return null;
  const u = unit.trim().toLowerCase().replace(/\s+/g, "");
  if (u === "ppm" || u === "mg/kg") return value;
  if (u === "meq/100g") {
    const factor = MEQ_TO_PPM[nutrient];
    return factor == null ? null : value * factor;
  }
  return null;
}

export function classifySoil(input: { nutrient: Nutrient; value: number; unit: string; method: string }): SoilJudge {
  if (input.nutrient === "N") {
    const ppm = soilPpm(input.nutrient, input.value, input.unit);
    if (ppm == null) return { level: null, reason: "unmatched" };
    if (ppm < 5) return { level: "Low" };
    if (ppm > 30) return { level: "High" };
    return { level: "Fine" };
  }
  if (input.nutrient === "Fe") return { level: null, reason: "excluded" };
  let methodText = input.method;
  if (input.nutrient === "S" && /^m-?\s*3$/i.test(methodText.trim())) methodText = "sulfate-S";
  if (input.nutrient === "B" && /ca\s*no₃|cano3|ca\s*no3/i.test(methodText)) methodText = "Hot water";
  const method = (SOIL_METHOD_PICKS as readonly string[]).includes(methodText) || methodText === "sulfate-S" || methodText === "kit" || methodText === "Unknown"
    ? methodText as SoilMethod
    : readSoilMethod(methodText);
  if (method === "kit") return { level: null, reason: "kit" };
  const ppm = soilPpm(input.nutrient, input.value, input.unit);
  const pk = (input.nutrient === "P" && method === "Olsen") || (input.nutrient === "K" && method === "Ammonium acetate")
    ? (input.nutrient === "P" ? { low: 6, high: 8 } : { low: 100, high: 220 })
    : null;
  const band = pk ?? SOIL_BANDS.find((row) => row.nutrient === input.nutrient && row.method === method);
  if (ppm == null || !band) return { level: null, reason: "unmatched" };
  if (ppm < band.low) return { level: "Low" };
  if (band.high != null && ppm > band.high) return { level: "High" };
  return { level: "Fine" };
}

const NUTRIENT_ALIAS: Record<string, Nutrient> = {
  nitrogen: "N", phosphorus: "P", potassium: "K", calcium: "Ca", magnesium: "Mg",
  sulfur: "S", sulphur: "S", zinc: "Zn", boron: "B", manganese: "Mn", iron: "Fe", copper: "Cu",
};

function asNutrient(name: string): Nutrient | null {
  const text = name.trim();
  if (([...MACRO, ...MICRO] as readonly string[]).includes(text)) return text as Nutrient;
  return NUTRIENT_ALIAS[text.toLowerCase()] ?? null;
}

/** The band classifySoil already returns. Null when that analyte has no cutoff. */
export function soilBandWord(input: { nutrient: string; value: string; unit: string; method: string }): SoilLevel | null {
  const nutrient = asNutrient(input.nutrient);
  const value = Number(input.value);
  if (!nutrient || !Number.isFinite(value)) return null;
  return classifySoil({ nutrient, value, unit: input.unit, method: input.method }).level;
}

/** "K 15 ppm · Low" when a cutoff exists. The same words with no band when it does not. */
export function soilResultText(input: { nutrient: string; value: string; unit: string; method: string; missingUnit?: boolean }): string {
  const nutrient = input.nutrient.trim() || "—";
  const value = input.value.trim() || "—";
  const unit = input.unit.trim() || (input.missingUnit ? "unit missing" : "");
  const head = [nutrient, value, unit].filter(Boolean).join(" ");
  const band = soilBandWord(input);
  return band ? `${head} · ${band}` : head;
}

/** Sample depth in feet. Blank or an unrecognized phrase is missing, not guessed. */
export function depthFeet(text: string): number | null {
  const s = text.trim().toLowerCase();
  if (!s) return null;
  const inch = s.match(/(\d+(?:\.\d+)?)\s*(?:inches|inch|in\b|")/);
  if (inch) return Number(inch[1]) / 12;
  const cm = s.match(/(\d+(?:\.\d+)?)\s*cm\b/);
  if (cm) return Number(cm[1]) / 30.48;
  const ft = s.match(/(\d+(?:\.\d+)?)\s*(?:feet|foot|ft\b|')/);
  if (ft) return Number(ft[1]);
  return null;
}

export function nitrateLbPerAc(no3ppm: number, nh4ppm: number, feet: number, sandPct: number | null): number | null {
  if (![no3ppm, nh4ppm, feet].every((n) => Number.isFinite(n) && n >= 0)) return null;
  if (!(feet > 0)) return null;
  const factor = sandPct != null && sandPct > 60 ? 4 : 3.5;
  return (no3ppm + nh4ppm) * factor * feet;
}

export function nitrateLine(lbPerAc: number): string {
  const rounded = Math.round((lbPerAc + Number.EPSILON) * 10) / 10;
  const text = Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
  return `Soil nitrate about ${text} lb/ac before bloom`;
}

/** Name match only. Stock bottles are not marked chloride. */
export function isChlorideProduct(name: string): boolean {
  return /\b(kcl|potassium chloride|muriate of potash|calcium chloride)\b/i.test(name);
}

export const SALTY_WARNING = "Salty soil · no chloride fertilizers";
export const SODIC_WARNING = "Sodic soil · ask about gypsum";
export const UNMATCHED_BASIS = "Soil says · lab method not matched";

export function textureHoldBasis(level: "Low" | "Fine"): string {
  return level === "Low" ? "Soil low · wait for petiole" : "Soil says enough";
}

export function ecCompareLine(value: number, ratio: "1:1" | "2:1"): string {
  const rounded = Math.round((value + Number.EPSILON) * 10) / 10;
  const text = Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
  return `EC ${text} dS/m (${ratio}) cannot be compared to grape limits`;
}
