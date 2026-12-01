import { bloomDiagnostic } from "./grape-metrics.ts";

export const RECIPE_NAMES = ["Roost", "Catalyst", "Fortify", "Phenol", "Settle", "Vigor"] as const;
export type RecipeName = (typeof RECIPE_NAMES)[number];

/** Client recipe pick. The model does not choose a recipe. */
export function recipeForStage(stage: string): RecipeName | null {
  const s = stage.trim().toLowerCase();
  if (!s) return null;
  if (/\bveraison\b/.test(s)) return "Fortify";
  if (/\b(budbreak|shoot|lag)\b/.test(s)) return "Vigor";
  if (/post[-\s]?harvest/.test(s)) return "Roost";
  if (/\b(bloom|set)\b/.test(s)) return "Settle";
  return null;
}

export function recipeLine(recipe: RecipeName | null, stage: string): string {
  if (!recipe) return "";
  const face = stage.trim();
  const pretty = face ? face[0]!.toUpperCase() + face.slice(1).toLowerCase() : "";
  return pretty ? `${recipe} · ${pretty}` : recipe;
}

export type AnalysisTag = "Watch" | "No band";
export type AnalysisFinding = { nutrient: string; text: string; tag: AnalysisTag };

export type AnalysisCard = {
  verdict: string;
  findings: AnalysisFinding[];
  watch: string;
  recipe: RecipeName | null;
};

function percentUnit(unit: string): boolean {
  const u = unit.trim().toLowerCase();
  return u === "%" || u === "percent" || u === "pct";
}

/** Findings and the watch line come from the published engine, not the model. */
export function tissueAnalysisCard(input: {
  timing: string;
  rows: readonly { nutrient: string; value: string; unit: string }[];
}): AnalysisCard {
  const timing = input.timing.trim().toLowerCase();
  const window = timing === "veraison" ? "veraison" : timing === "bloom" || timing === "set" ? "bloom" : "other";
  const findings: AnalysisFinding[] = [];
  let watch = "";
  let pQuestionable = false;
  let kQuestionable = false;
  for (const row of input.rows) {
    const value = Number(row.value);
    if (!Number.isFinite(value)) continue;
    if ((row.nutrient === "P" || row.nutrient === "K") && percentUnit(row.unit) && window === "bloom") {
      const diagnostic = bloomDiagnostic({ analyte: row.nutrient, value, window: "bloom", unit: "percent" });
      if (diagnostic.band === "Questionable" || diagnostic.band === "Deficient") {
        const ideal = row.nutrient === "P" ? "0.15%" : "1.5%";
        findings.push({ nutrient: row.nutrient, text: `Below the ${ideal} bloom ideal`, tag: "Watch" });
        if (!watch) watch = diagnostic.next;
        if (row.nutrient === "P") pQuestionable = diagnostic.band === "Questionable";
        if (row.nutrient === "K") kQuestionable = diagnostic.band === "Questionable";
      }
    } else if (row.nutrient === "N" && percentUnit(row.unit)) {
      findings.push({ nutrient: "N", text: "Total-N % isn't nitrate-N", tag: "No band" });
    } else if (row.nutrient === "Cu") {
      findings.push({ nutrient: "Cu", text: "No CA bloom class in the pack", tag: "No band" });
    }
  }
  const order = ["P", "K", "N", "Cu", "Ca", "Mg", "S", "Zn", "B", "Mn", "Fe"];
  findings.sort((a, b) => {
    if (a.tag !== b.tag) return a.tag === "Watch" ? -1 : 1;
    return order.indexOf(a.nutrient) - order.indexOf(b.nutrient);
  });
  const verdict = pQuestionable && kQuestionable
    ? "Bloom petiole is mixed — P and K sit in the published questionable band."
    : pQuestionable
      ? "Bloom petiole phosphorus sits in the published questionable band."
      : kQuestionable
        ? "Bloom petiole potassium sits in the published questionable band."
        : findings.some((row) => row.tag === "Watch")
          ? "A published band on this sample is outside the ideal."
          : "No published band on this sample was crossed.";
  if (!watch && findings.some((row) => row.tag === "Watch")) watch = "Questionable tissue is a diagnostic, not a rate.";
  if (!watch) watch = "Where no published range exists, none is invented.";
  return { verdict, findings, watch, recipe: recipeForStage(input.timing) };
}
