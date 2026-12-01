/**
 * Plan page budget engine (RESTORE-LIVE-PARITY).
 *
 * Reconstructed from the published lasa22 bundle (field-app-C3DRuDo3-b2.js, built 2026-11-06T13:32Z):
 * minified `my`..`Uy`. The editable source for this engine was not recovered, so this file reproduces
 * the delivered behaviour as-is. Every number below is copied from that bundle; none was added here.
 * The baseline audit (design/slownomo-nutrient-rule/baseline-audit/audit.md) documents known gaps
 * in this engine (uncited crop card, false 0 for micros, no season key on Applied). They are kept on
 * purpose: this is a parity restore, not a fix.
 */
import { GRAPE_RAIL } from "./rail.ts";

export const PLAN_TITLE = "Plan";

export type PlanNutrient = "N" | "P" | "K" | "Ca" | "Mg" | "S" | "Zn" | "B" | "Mn" | "Fe" | "Cu";
export const PLAN_NUTRIENTS: PlanNutrient[] = ["N", "P", "K", "Ca", "Mg", "S", "Zn", "B", "Mn", "Fe", "Cu"];
/** Element order on the Plan graphs trend chips. */
export const PLAN_TREND_ELEMENTS = ["N", "P", "K", "Ca", "Mg", "S", "Fe", "Mn", "Zn", "Cu", "B"];

/** Available water holding by texture class, as shipped (in/ft). */
export const AWHC_BY_TEXTURE: Record<string, number> = {
  sand: 0.7,
  "loamy sand": 1.1,
  "sandy loam": 1.4,
  loam: 1.8,
  "silt loam": 1.8,
  "sandy clay loam": 1.3,
  "clay loam": 1.6,
  "silty clay loam": 1.9,
  "silty clay": 2.4,
  clay: 2.2,
};
const K_FIXING_TEXTURES = ["clay", "clay loam", "silty clay", "silty clay loam", "sandy clay"];

export type Vigor = "vigorous" | "medium" | "weak";

/** Grape crop card exactly as shipped in the live bundle (`vy`). Not cited in code; see audit.md. */
export const GRAPE_CARD = {
  id: "grape",
  name: "Grape",
  unitsYield: "tons",
  removalLbPerTon: { N: 2.9, P: 0.56, K: 4.9, Ca: 1, Mg: 0.2 } as Partial<Record<PlanNutrient, number>>,
  salinityWarnEce: 1.5,
  salinityHardZeroEce: null as number | null,
  buildLbPerAcre: { P: 0, K: 0 },
  coldYieldTAc: 7,
  regionChips: [
    { id: "coast", label: "Coast", tons: 3.6 },
    { id: "sjv", label: "SJV", tons: 9.5 },
  ],
  coldVigor: "medium" as Vigor,
  kcPerShade: 0.017,
  defaultRootFt: 2,
  petioleNo3ZeroAbove: 2000,
  galPerAcreInch: 27154,
};

export const PLAN_CATEGORIES = ["Low", "Medium", "High", "Excess"] as const;
export type PlanCategory = string;

/** Layout constants shipped with the Plan table (`xy`). */
export const PLAN_LAYOUT = {
  phoneContentPx: 700,
  headerPx: 44,
  pillsPx: 40,
  stripPx: 36,
  tableHeadPx: 28,
  waterPx: 48,
  rowPx: 36,
  rows: 11,
};

function norm(texture: string | null | undefined): string {
  return (texture ?? "").trim().toLowerCase();
}

export function awhcFor(texture: string | null | undefined): number | null {
  const key = norm(texture);
  return key in AWHC_BY_TEXTURE ? AWHC_BY_TEXTURE[key] : null;
}

export function fixesK(texture: string | null | undefined): boolean {
  return K_FIXING_TEXTURES.includes(norm(texture));
}

export function nSplitsFor(texture: string | null | undefined): number | null {
  const key = norm(texture);
  if (!key) return null;
  return key === "sand" || key === "loamy sand" ? 2 : 1;
}

export function isExcessCategory(category: string | null | undefined): boolean {
  return category === "Excess" || category === "VH" || category === "above_maintenance";
}

export function meterFor(category: string): number {
  if (category === "no_data") return 0;
  const index = (PLAN_CATEGORIES as readonly string[]).indexOf(category);
  return index < 0 ? 0.5 : (index + 1) / PLAN_CATEGORIES.length;
}

export type PlanInputs = {
  crop: "grape" | null;
  texture: string | null;
  acres: number;
  yieldTPerAc: number | null;
  vigor: Vigor | null;
  petioleNo3: number | null;
  tissue: Partial<Record<PlanNutrient, string>>;
  soil: Partial<Record<PlanNutrient, string>>;
  hasSoilTest: boolean;
  ece: number | null;
  rdiPct: number | null;
  mad: number | null;
  shadePct: number | null;
  etoWeekIn: number | null;
  rootFt: number | null;
  emittersPerAc: number | null;
  gph: number | null;
  rainIn: number;
  stage: string | null;
};

function isCold(input: Pick<PlanInputs, "petioleNo3" | "vigor" | "yieldTPerAc">): boolean {
  return input.petioleNo3 == null && input.vigor == null && input.yieldTPerAc == null;
}

export type Confidence = "Dialed" | "Good" | "Basic" | "Starter";

export function confidenceOf(input: Pick<PlanInputs, "hasSoilTest" | "texture" | "yieldTPerAc" | "vigor" | "petioleNo3">): { level: Confidence; filled: number } {
  let filled = 0;
  if (input.hasSoilTest) filled = 1;
  if (filled >= 1 && input.texture) filled = 2;
  if (filled >= 2 && (input.yieldTPerAc != null || input.vigor != null)) filled = 3;
  if (filled >= 3 && input.petioleNo3 != null) filled = 4;
  const level: Confidence = filled >= 4 ? "Dialed" : filled === 3 ? "Good" : filled === 2 ? "Basic" : "Starter";
  return { level, filled };
}

export type NextOpens = "test" | "texture" | "yield" | "petiole" | "none";

export function nextStep(input: Pick<PlanInputs, "stage" | "hasSoilTest" | "texture" | "yieldTPerAc" | "vigor" | "petioleNo3">): { label: string; opens: NextOpens } {
  const stage = (input.stage ?? "").toLowerCase();
  if (!input.hasSoilTest) return { label: "Add a soil test", opens: "test" };
  if (!input.texture) return { label: "Name the soil texture.", opens: "texture" };
  if (input.yieldTPerAc == null && input.vigor == null) {
    return { label: stage.includes("harvest") ? "Add this harvest weight" : "Add last harvest weight", opens: "yield" };
  }
  if (input.petioleNo3 == null) {
    return {
      label: stage.includes("bloom") ? "Bloom is on. A bloom petiole is a diagnostic, not a rate." : "A bloom petiole is a diagnostic, not a rate.",
      opens: "petiole",
    };
  }
  return { label: "Nothing else to add.", opens: "none" };
}

export function removalCap(nutrient: PlanNutrient, tons: number, acres: number, mul: number): number {
  const perTon = GRAPE_CARD.removalLbPerTon[nutrient];
  return perTon == null ? 0 : perTon * tons * acres * mul;
}

/** "Dialed" shows as "Ready" on the strip. */
export function confidenceLabel(level: Confidence): string {
  return level === "Dialed" ? "Ready" : level;
}

export type PlanMark = "Cut" | "REMED" | "SLAN" | "none";

export function markLabel(mark: PlanMark, petiole: boolean, over: boolean): string {
  if (over) return "Over";
  if (mark === "Cut") return "Excess";
  if (mark === "none") return "";
  if (petiole) return "Petiole says";
  return mark === "REMED" ? "Crop says" : "Soil says";
}

export function runHoursLine(hours: number | null | undefined): string | null {
  return hours == null || !Number.isFinite(hours) ? null : `Run ${hours.toFixed(1)} hrs this week`;
}

export function markFor(nutrient: PlanNutrient, input: Pick<PlanInputs, "vigor" | "yieldTPerAc">, cut: boolean, none: boolean): PlanMark {
  if (none) return "none";
  if (cut) return "Cut";
  if ((nutrient === "N" || nutrient === "P" || nutrient === "K") && (input.vigor != null || input.yieldTPerAc != null)) return "REMED";
  return "SLAN";
}

/** Bloom or any later stage: a saved yield/vigor/petiole shows the "Caps updated" flash. */
export function isBloomOrLater(stage: string | null | undefined): boolean {
  const name = (stage ?? "").toLowerCase();
  return name.includes("bloom") || name.includes("set") || name.includes("veraison") || name.includes("post") || name.includes("harvest");
}

/** Per-stage share (percent) of the season pace for one nutrient, on the grape rail. */
export function stageShares(nutrient: string): { name: string; pct: number }[] {
  const row = GRAPE_RAIL.pace?.[nutrient];
  let prev = 0;
  return GRAPE_RAIL.stages.map((stage, index) => {
    const value = row?.[index];
    const share = Math.max(0, (typeof value === "number" ? value : prev) - prev);
    if (typeof value === "number") prev = value;
    return { name: stage.name, pct: Math.round(share * 100) };
  });
}

/** Cap reserved for stages after `stage`. Unknown stage names reserve nothing (as shipped). */
export function laterReserve(nutrient: string, stage: string, cap: number): number {
  const shares = stageShares(nutrient);
  const index = shares.findIndex((item) => item.name.toLowerCase() === stage.toLowerCase());
  const later = index < 0 ? [] : shares.slice(index + 1);
  return cap * (later.reduce((sum, item) => sum + item.pct, 0) / 100);
}

export function capState(input: { applied: number; newCap: number; laterReserve: number; atBloom: boolean }) {
  const over = input.applied > input.newCap;
  const remaining = over ? 0 : input.newCap - input.applied - input.laterReserve;
  return {
    applied: input.applied,
    cap: input.newCap,
    remaining,
    locked: over,
    over,
    flash: input.atBloom ? "Caps updated · Applied kept." : null,
  };
}

export type PlanRow = {
  element: PlanNutrient;
  cap: number | null;
  capMul: number | null;
  tag: string;
  mark: PlanMark;
  category: string;
  meter: number;
  defaulted: boolean;
};

export type WaterResult = {
  locked: boolean;
  note: string;
  inches: number | null;
  hours: number | null;
  maxSetIn: number | null;
  awhc: number | null;
};

/**
 * Retired parity formula. Plan no longer shows these caps as fertilizer allowances.
 * Kept so the old arithmetic stays tested and is not mistaken for the grape guide.
 */
export function planBudget(input: PlanInputs) {
  const cold = isCold(input);
  const gated = !input.crop;
  const { level, filled } = confidenceOf(input);
  const next = nextStep(input);
  const yieldIsDefault = input.yieldTPerAc == null;
  const tons = input.yieldTPerAc ?? GRAPE_CARD.coldYieldTAc;
  const vigorIsDefault = input.vigor == null;
  const vigor = input.vigor ?? GRAPE_CARD.coldVigor;
  // Retired formula no longer supplies 18.
  const nBase = 0;
  const eceWarn = input.ece != null && input.ece >= GRAPE_CARD.salinityWarnEce;
  const banner = !gated && cold ? "Provisional — soil + CA defaults. Add a bloom petiole to lock the budget." : null;
  const rows: PlanRow[] = PLAN_NUTRIENTS.map((element) => {
    const soil = input.soil[element];
    const tissue = input.tissue[element];
    if (((element === "B" || element === "Cu") && !soil && !tissue) || soil === "no_data") {
      return { element, cap: null, capMul: null, tag: "no data", mark: "none", category: "no_data", meter: 0, defaulted: false };
    }
    let mul = 1;
    let tag = cold || yieldIsDefault ? "Cold-start default" : "Removal";
    const category = tissue ?? soil ?? "Medium";
    if ((element === "N" && input.petioleNo3 != null && input.petioleNo3 > GRAPE_CARD.petioleNo3ZeroAbove) || isExcessCategory(tissue) || isExcessCategory(soil)) {
      mul = 0;
      tag = "Excess cut";
    } else if (tissue && element !== "N") {
      tag = "Petiole";
    } else if (!cold && !yieldIsDefault && element !== "N") {
      tag = "Removal";
    }
    if (element === "N" && tag !== "Excess cut") {
      tag = input.petioleNo3 == null ? (vigorIsDefault ? "Cold-start default" : "Removal") : "Petiole";
    }
    const acres = input.acres > 0 ? input.acres : 0;
    let cap = 0;
    if (!gated) cap = element === "N" ? nBase * acres * mul : removalCap(element, tons, acres, mul);
    const shown = category === "deficient" ? "Low" : category === "adequate" ? "Medium" : category;
    return {
      element,
      cap: gated ? null : cap,
      capMul: gated ? null : mul,
      tag,
      mark: markFor(element, input, mul === 0, false),
      category: shown,
      meter: meterFor(category === "deficient" ? "Low" : category === "adequate" ? "Medium" : category === "VH" ? "Excess" : category),
      defaulted: element === "N" ? vigorIsDefault && tag !== "Excess cut" : yieldIsDefault && tag !== "Excess cut",
    };
  });
  return {
    gated,
    cold,
    banner: gated ? null : banner,
    confidence: level,
    filled,
    next,
    rows: gated ? rows.map((row) => ({ ...row, cap: null, capMul: null })) : rows,
    water: gated ? null : planWater(input),
    nBase: gated ? null : nBase,
    yieldUsed: gated ? null : tons,
    yieldIsDefault,
    vigorUsed: gated ? null : vigor,
    vigorIsDefault,
    eceWarn,
    kFixation: fixesK(input.texture),
    nSplits: nSplitsFor(input.texture),
  };
}

export function planWater(input: Pick<PlanInputs, "texture" | "rdiPct" | "mad" | "shadePct" | "etoWeekIn" | "rootFt" | "emittersPerAc" | "gph" | "rainIn">): WaterResult {
  const awhc = awhcFor(input.texture);
  if (input.rdiPct == null || input.mad == null) {
    return { locked: true, note: "set RDI & MAD to unlock", inches: null, hours: null, maxSetIn: null, awhc };
  }
  const rootFt = input.rootFt ?? GRAPE_CARD.defaultRootFt;
  const maxSetIn = input.mad * (awhc ?? 0) * rootFt;
  if (input.shadePct == null || input.etoWeekIn == null || !(input.emittersPerAc && input.gph)) {
    return { locked: true, note: "set RDI & MAD to unlock", inches: null, hours: null, maxSetIn, awhc };
  }
  const kc = GRAPE_CARD.kcPerShade * input.shadePct;
  const etc = input.etoWeekIn * kc;
  const effectiveRain = input.rainIn > 0.25 ? (input.rainIn - 0.25) * 0.8 : 0;
  const inches = etc * (input.rdiPct / 100) - effectiveRain;
  return {
    locked: false,
    note: "",
    inches,
    hours: (inches * GRAPE_CARD.galPerAcreInch) / (input.emittersPerAc * input.gph),
    maxSetIn,
    awhc,
  };
}

/** Home soil kit result (N/P/K categories only). */
export function kitReadings(kit: Record<"N" | "P" | "K", string>) {
  return (["N", "P", "K"] as const).map((element) => ({ element, category: kit[element], source: "Kit" }));
}

/** Pounds of each nutrient in `lb` of a Stock product, from its analysis percentages. */
export function poundsFromAnalysis(lb: number, analysis: Partial<Record<string, number>> | null | undefined): { ok: true; lb: Partial<Record<PlanNutrient, number>> } | { ok: false; reason: string } {
  if (!analysis) return { ok: false, reason: "link a Stock product" };
  const out: Partial<Record<PlanNutrient, number>> = {};
  let any = false;
  for (const element of PLAN_NUTRIENTS) {
    const pct = analysis[element];
    if (typeof pct === "number" && pct > 0) {
      out[element] = (pct / 100) * lb;
      any = true;
    }
  }
  return any ? { ok: true, lb: out } : { ok: false, reason: "link a Stock product" };
}
