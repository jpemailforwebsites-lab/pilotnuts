import { displayRange, rangeBounds } from "./ranges.ts";
import { canonNutrientKey } from "./keys.ts";
import { tissueUnit } from "../field/lab-read.ts";
import type { BudgetAmount, LabSheet, LabValue, NutrientResult, SheetAnalysis } from "./types.ts";
import { MEDIUM_VIGOR_N_LB_AC, PROVISIONAL_N_LB_PER_AC } from "../field/season-plan.ts";

export type { BudgetAmount, LabSheet, NutrientResult, SheetAnalysis } from "./types";

const PREFERRED = ["N", "K", "P", "Ca", "Mg", "Mn", "Fe", "Cu", "B", "Zn", "S"];

const NAMES: Record<string, string> = {
  N: "Nitrogen",
  P: "Phosphorus",
  K: "Potassium",
  Ca: "Calcium",
  Mg: "Magnesium",
  Mn: "Manganese",
  Fe: "Iron",
  Cu: "Copper",
  B: "Boron",
  Zn: "Zinc",
  S: "Sulfur",
};

export function nutrientName(key: string): string {
  return NAMES[key] || key;
}

export function shortNote(text: string): string {
  const clean = text.replace(/\s+/g, " ").trim();
  if (!clean) return "";
  const sentence = clean.split(/(?<=\.)\s/)[0] ?? clean;
  return sentence.trim();
}

export function getStatus(n: NutrientResult): "LOW" | "OK" | "HIGH" {
  const bounds = rangeBounds(n.rangeText || "");
  if (bounds) {
    if (n.value > bounds.hi) return "HIGH";
    if (n.value < bounds.lo) return "LOW";
    return "OK";
  }
  if (n.needsAction) return "LOW";
  const read = (n.plainRead || "").toLowerCase();
  if (/high|appears high|excessive|spray|contamination/.test(read)) return "HIGH";
  return "OK";
}

export function noteFor(n: NutrientResult): string {
  const status = getStatus(n);
  if (status === "OK") return "";
  if (n.key === "Cu" && status === "HIGH" && n.value > 15) return "Likely left over from copper sprays, not the vine. No copper needed.";
  if (n.key === "Zn" && status === "HIGH" && n.value > 50) return "Likely from fungicide sprays. No zinc needed.";
  if (n.key === "N" && status === "LOW") {
    return `Vines need it for leaves and growth. ${n.rate || "Add 10–25 lb N per acre, bud break to bloom."} Too much delays ripening.`;
  }
  let note = shortNote(n.plainRead);
  if (n.rate) note += ` ${n.rate}`;
  if (n.stageAdvice) note += ` ${n.stageAdvice}`;
  if (n.caution) note += ` ${n.caution.split(".")[0]}.`;
  return note.replace(/\s+/g, " ").trim();
}

export function nextStep(key: string, n: NutrientResult | undefined, budgetVal: BudgetAmount): string {
  if (!n) return "";
  if (n.stageAdvice) return n.stageAdvice.replace(/\.$/, "");
  if (typeof budgetVal === "string" && /10-25|10–25/.test(budgetVal)) return "Apply at bloom or post-harvest";
  if (key === "K") return "Apply after harvest";
  if (key === "N") return "Apply early or post-harvest";
  return "See season notes";
}

function readOf(key: string, value: number, lo: number, hi: number): { plainRead: string; needsAction: boolean; rate: string; stageAdvice: string; caution: string } {
  if (value > hi) {
    if (key === "Cu" && value > 15) {
      return { plainRead: "appears high from copper sprays", needsAction: false, rate: "", stageAdvice: "", caution: "" };
    }
    if (key === "Zn" && value > 50) {
      return { plainRead: "appears high from fungicide sprays", needsAction: false, rate: "", stageAdvice: "", caution: "" };
    }
    return { plainRead: "appears high", needsAction: false, rate: "", stageAdvice: "", caution: "" };
  }
  if (value < lo) {
    if (key === "N") {
      return {
        plainRead: "low",
        needsAction: true,
        rate: "Add 10–25 lb N per acre, bud break to bloom.",
        stageAdvice: "Apply early or post-harvest",
        caution: "Too much delays ripening.",
      };
    }
    if (key === "K") {
      return { plainRead: "low", needsAction: true, rate: "", stageAdvice: "Apply after harvest", caution: "" };
    }
    return { plainRead: "low", needsAction: true, rate: "", stageAdvice: "", caution: "" };
  }
  return { plainRead: "within range", needsAction: false, rate: "", stageAdvice: "", caution: "" };
}

export type LabBudgetContext = { vigor?: string | null; irrigation?: string | null };

/** The number Plan's season table uses for nitrogen. Medium vigor is 17.5, not a second rate. */
export function planNeededN(input: LabBudgetContext = {}): number {
  if (input.vigor === "vigorous") return 0;
  if (input.vigor === "medium") return MEDIUM_VIGOR_N_LB_AC;
  return PROVISIONAL_N_LB_PER_AC;
}

export function labNeededN(input: LabBudgetContext = {}, level?: "LOW" | "OK" | "HIGH"): number {
  if (level === "HIGH") return 0;
  if (level === "LOW") return 20;
  return planNeededN(input);
}

function budgetOf(n: NutrientResult, ctx: LabBudgetContext): BudgetAmount | null {
  if (n.key === "N") return labNeededN(ctx, getStatus(n));
  if (n.rate.trim()) return n.rate.trim();
  return null;
}

function bracketRange(printed: string | undefined, fallback: string): string {
  const raw = printed?.trim() ?? "";
  if (!raw || !rangeBounds(raw)) return fallback;
  return raw.startsWith("[") ? raw : `[${raw}]`;
}

function valueOf(values: LabSheet["values"], key: string): LabValue | undefined {
  if (values[key] && Number.isFinite(values[key].value)) return values[key];
  for (const rawKey of Object.keys(values)) {
    if (canonNutrientKey(rawKey) !== key) continue;
    const raw = values[rawKey];
    if (raw && Number.isFinite(raw.value)) return raw;
  }
  return undefined;
}

export function analyzeSample(sample: LabSheet, ctx: LabBudgetContext = {}): SheetAnalysis {
  const type = sample.type === "soil" ? "soil" : "petiole";
  const stage = sample.stage || (type === "soil" ? "Soil" : "Petiole");
  const keys = [...new Set(Object.keys(sample.values).map((key) => canonNutrientKey(key)))].filter((key) => key && key !== "pH");
  keys.sort((a, b) => {
    const ia = PREFERRED.indexOf(a);
    const ib = PREFERRED.indexOf(b);
    if (ia === -1 && ib === -1) return a.localeCompare(b);
    if (ia === -1) return 1;
    if (ib === -1) return -1;
    return ia - ib;
  });
  const allNutrients: NutrientResult[] = [];
  for (const key of keys) {
    const raw = valueOf(sample.values, key);
    if (!raw) continue;
    const methodRange = type === "soil" && !raw.rangeText
      ? (key === "P" && /olsen|^o\s*-?\s*p$/i.test(raw.method ?? "") ? "[6–8]"
        : key === "K" && /ammonium acetate|nh4\s*-?\s*oac/i.test(raw.method ?? "") ? "[100–220]"
        : "")
      : "";
    const fallback = methodRange || displayRange(key, type, stage);
    const rangeText = bracketRange(raw.rangeText, fallback);
    const bounds = rangeBounds(rangeText) ?? rangeBounds(fallback) ?? { lo: 0, hi: Number.POSITIVE_INFINITY };
    const read = readOf(key, raw.value, bounds.lo, bounds.hi);
    allNutrients.push({
      key,
      value: raw.value,
      unit: type === "soil" ? (raw.unit || "ppm") : tissueUnit(key, raw.unit || ""),
      rangeText,
      ...read,
    });
  }
  const soil: Record<string, BudgetAmount> = {};
  for (const n of allNutrients) {
    if (!n.needsAction) continue;
    const amt = budgetOf(n, ctx);
    if (amt == null) continue;
    soil[n.key] = amt;
  }
  return { allNutrients, budget: { soil } };
}
