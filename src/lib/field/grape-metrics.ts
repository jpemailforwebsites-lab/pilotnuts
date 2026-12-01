/**
 * Bearing wine-grape metrics for field soil.
 * Supported figures are provisional or published ranges. Candidates are not
 * approved rates. Missing methods stay null and are listed in BLOCKERS.
 * This pack is not an agronomically complete fertilizer program.
 */
import { seasonOf } from "./budget.ts";
import type { FertilizerEntry, HarvestRecord, Spray } from "./types.ts";

export const PACK_ID = "bearing-wine-field-soil";
export const METHOD_VERSION = "grape-metrics-2026-11-06";

/** lb × this = grams. One conversion, used by this pack only. */
export const GRAMS_PER_LB = 453.59237;
export const P2O5_TO_P = 0.437;
export const K2O_TO_K = 0.830;
export const LB_PER_US_TON = 2000;

/**
 * Jordin's selected provisional planning assumption for this branch.
 * Not a published average, a measurement, or a dosing guarantee.
 */
export const PROVISIONAL_YIELD_TONS_PER_ACRE = 3;

/** Fresh-fruit export, elemental lb per US ton. Not fertilizer rates. */
export const EXPORT_LB_PER_TON = {
  N: 2.9,
  P: 0.56,
  K: 4.9,
  Ca: 1.0,
  Mg: 0.2,
} as const;

export type ExportNutrient = keyof typeof EXPORT_LB_PER_TON;
export type PlanNutrient = ExportNutrient | "S" | "Zn" | "B" | "Mn" | "Fe" | "Cu";

export const BLOCKERS = [
  { id: "n-working-value", text: "The rule that would pick one nitrogen working value inside a published range is unresolved. Candidates 18 and 35 stay inactive." },
  { id: "soil-tissue-response", text: "No source-backed numerical soil or tissue response is in this pack. Diagnostics do not change a fertilizer number." },
  { id: "stage-allocation", text: "Published uptake timing is not a nine-stage allocation. Legacy pace is unverified and adds no allowance." },
  { id: "credit-policy", text: "No method says which application mass or irrigation nitrate is creditable uptake. Foliar mass is not subtracted from a soil guide." },
  { id: "applicability", text: "Drip nitrogen guidance for wine grapes is personal communication, not a universal calibration. Unmatched regions and other production systems do not inherit these figures." },
] as const;

export type Purpose = "wine" | "table" | "raisin" | "unrecorded";
export type RegionId = "california" | "unmatched" | "unrecorded";
export type Bearing = "bearing" | "establishing" | "unrecorded";
export type GrowingSystem = "field-soil" | "substrate" | "unrecorded";
export type Irrigation = "drip" | "furrow" | "other" | "unrecorded";
export type GuideSoil = "sandy" | "medium-fine" | "unrecorded";
export type Vigor = "vigorous" | "medium" | "weak";

export type GrapeContext = {
  purpose: Purpose;
  /** Never filled from a timezone. */
  region: RegionId;
  bearing: Bearing;
  system: GrowingSystem;
  irrigation: Irrigation;
  cultivar: string | null;
  rootstock: string | null;
  /** Raw texture words. A jar result is texture only, not a fertilizer class. */
  soilTexture: string | null;
  guideSoil: GuideSoil;
};

export const EMPTY_CONTEXT: GrapeContext = {
  purpose: "unrecorded",
  region: "unrecorded",
  bearing: "unrecorded",
  system: "unrecorded",
  irrigation: "unrecorded",
  cultivar: null,
  rootstock: null,
  soilTexture: null,
  guideSoil: "unrecorded",
};

export function scopeOf(ctx: GrapeContext): { inScope: boolean; gaps: string[] } {
  const gaps: string[] = [];
  if (ctx.purpose !== "wine") gaps.push(ctx.purpose === "unrecorded" ? "Production purpose is unrecorded." : "This purpose is outside the bearing fresh-wine branch.");
  if (ctx.region !== "california") gaps.push(ctx.region === "unrecorded" ? "Region is unrecorded. Location is not taken from the timezone." : "This region does not inherit the California figures.");
  if (ctx.bearing !== "bearing") gaps.push(ctx.bearing === "unrecorded" ? "Bearing status is unrecorded." : "Establishing vines do not inherit these fertilizer figures.");
  if (ctx.system !== "field-soil") gaps.push(ctx.system === "unrecorded" ? "Soil system is unrecorded." : "Substrates do not inherit these fertilizer figures.");
  return { inScope: gaps.length === 0, gaps };
}

export function roundLb(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

export function formatLb(n: number): string {
  const rounded = roundLb(n);
  return Number.isInteger(rounded) ? String(rounded) : String(rounded);
}

/** Multiply the original coefficient by yield. Never scale an already scaled export. */
export function exportLbPerAcre(nutrient: PlanNutrient, tonsPerAcre: number | null): number | null {
  if (tonsPerAcre == null || !(tonsPerAcre >= 0)) return null;
  if (!(nutrient in EXPORT_LB_PER_TON)) return null;
  return roundLb(EXPORT_LB_PER_TON[nutrient as ExportNutrient] * tonsPerAcre);
}

export type YieldSource = "entered" | "accepted-history" | "provisional" | "unavailable";

export function expectedYield(input: {
  inScope: boolean;
  enteredTonsPerAcre: number | null;
  acceptedHistoryTonsPerAcre: number | null;
}): { tonsPerAcre: number | null; source: YieldSource; note: string } {
  if (input.enteredTonsPerAcre != null && input.enteredTonsPerAcre >= 0) {
    return { tonsPerAcre: input.enteredTonsPerAcre, source: "entered", note: "Grower estimate for this season. Not a measurement." };
  }
  if (input.acceptedHistoryTonsPerAcre != null && input.acceptedHistoryTonsPerAcre >= 0) {
    return { tonsPerAcre: input.acceptedHistoryTonsPerAcre, source: "accepted-history", note: "Estimate accepted from a previous harvest. Not a measurement of this season." };
  }
  if (!input.inScope) {
    return { tonsPerAcre: null, source: "unavailable", note: "The 3 ton planning assumption applies only on the bearing fresh-wine, California field-soil branch." };
  }
  return {
    tonsPerAcre: PROVISIONAL_YIELD_TONS_PER_ACRE,
    source: "provisional",
    note: "Provisional planning assumption of 3 US tons per acre. Not a published average or a fertilizer allowance.",
  };
}

export type HarvestEvidence = {
  id: string;
  weightLb: number;
  status: "measurement" | "estimate" | "unrecorded";
  date: string | null;
  season: number | null;
  scopeId: string;
  harvestedAcres: number | null;
  partial: boolean;
};

/** Historical yield only when the area matches the scope and is a real area. */
export function historicalTonsPerAcre(row: HarvestEvidence, scopeId: string): number | null {
  if (row.scopeId !== scopeId) return null;
  if (row.harvestedAcres == null || !(row.harvestedAcres > 0)) return null;
  if (!(row.weightLb >= 0)) return null;
  return roundLb(row.weightLb / LB_PER_US_TON / row.harvestedAcres);
}

export function previousHarvestOffer(row: HarvestEvidence, scopeId: string, currentSeason: number): { tonsPerAcre: number | null; offer: boolean; note: string } {
  if (row.partial) return { tonsPerAcre: null, offer: false, note: "A partial pick is not this season's expected yield." };
  if (row.season == null || row.date == null) return { tonsPerAcre: null, offer: false, note: "Undated harvest is kept and not assigned a season." };
  if (row.season >= currentSeason) return { tonsPerAcre: null, offer: false, note: "This season's pick is harvest-export reporting, not next season's expected yield." };
  const tons = historicalTonsPerAcre(row, scopeId);
  if (tons == null) return { tonsPerAcre: null, offer: false, note: "No matching harvested area, so no yield is derived." };
  return { tonsPerAcre: tons, offer: true, note: "Offered as evidence. It becomes this season's expected yield only after acceptance, and it stays an estimate." };
}

/** Actual harvested export from a recorded weight. Not a dose and not next year's yield. */
export function harvestedExportLb(nutrient: PlanNutrient, weightLb: number | null): number | null {
  if (weightLb == null || !(weightLb >= 0)) return null;
  if (!(nutrient in EXPORT_LB_PER_TON)) return null;
  return roundLb(EXPORT_LB_PER_TON[nutrient as ExportNutrient] * (weightLb / LB_PER_US_TON));
}

const DRIP_NOTE = "Wine-grape use of the drip column is personal communication, not a universal wine-grape calibration.";

export type NitrogenGuide = {
  applicable: boolean;
  irrigation: Irrigation | null;
  published: string | null;
  candidate: number | null;
  candidateNote: string | null;
  /** Non-null only for the published point 0. Range candidates are never the allowance. */
  allowanceLbPerAcre: number | null;
  note: string;
};

/**
 * Conditional nitrogen guide, lb N/acre.
 * Drip candidates 18 and 35 are app-selected midpoints and are not activated.
 * Furrow never receives 18 or 35.
 */
export function nitrogenGuide(input: {
  inScope: boolean;
  irrigation: Irrigation;
  vigor: Vigor | null;
  guideSoil: GuideSoil;
}): NitrogenGuide {
  const idle = (note: string): NitrogenGuide => ({
    applicable: false,
    irrigation: null,
    published: null,
    candidate: null,
    candidateNote: null,
    allowanceLbPerAcre: null,
    note,
  });
  if (!input.inScope) return idle("Nitrogen guide stays blank outside bearing wine grapes in California field soil.");
  if (input.irrigation !== "drip" && input.irrigation !== "furrow") return idle("Irrigation is not drip or furrow, so no column is selected.");
  if (input.vigor == null) return idle("Vigor is unrecorded. Medium vigor is not assumed.");
  const drip = input.irrigation === "drip";
  if (input.vigor === "medium" && input.guideSoil === "sandy") return idle("Medium vigor conflicts with sandy soil. No rate is selected.");
  if (input.vigor === "weak" && input.guideSoil === "medium-fine") return idle("Weak canopy conflicts with medium or fine soil. No rate is selected.");
  if (input.vigor === "medium" && input.guideSoil !== "medium-fine") return idle("Medium vigor needs medium or fine soil on the record. Missing texture does not select a rate.");
  if (input.vigor === "weak" && input.guideSoil !== "sandy") return idle("A weak canopy needs sandy soil on the record. Missing texture does not select a rate.");
  if (input.vigor === "vigorous") {
    return {
      applicable: true,
      irrigation: input.irrigation,
      published: "0",
      candidate: null,
      candidateNote: null,
      allowanceLbPerAcre: 0,
      note: drip ? `Published drip cell is 0 lb N/acre for vigorous growth. ${DRIP_NOTE}` : "Published furrow cell is 0 lb N/acre for vigorous growth.",
    };
  }
  if (input.vigor === "medium") {
    return {
      applicable: true,
      irrigation: input.irrigation,
      published: drip ? "10–25" : "20–40",
      candidate: null,
      candidateNote: drip ? "The published drip cell is 10–25. No working value is selected." : "Furrow stays on the published 20–40 range. The drip candidates are not used.",
      allowanceLbPerAcre: null,
      note: drip ? DRIP_NOTE : "Furrow range is published. No working value is selected.",
    };
  }
  return {
    applicable: true,
    irrigation: input.irrigation,
    published: drip ? "30–40" : "50–60",
    candidate: drip ? 35 : null,
    candidateNote: drip ? "35 is the midpoint of 30 and 40. It is an app candidate, not a published average, and it is not an approved rate." : "Furrow stays on the published 50–60 range. The drip candidates are not used.",
    allowanceLbPerAcre: null,
    note: drip ? DRIP_NOTE : "Furrow range is published. No working value is selected.",
  };
}

export type TissueWindow = "bloom" | "veraison" | "other";
export type TissueAnalyte = "nitrate-n" | "total-n" | "P" | "K";

export type Diagnostic = {
  band: "Deficient" | "Questionable" | "Adequate" | "Excessive" | null;
  ambiguous: boolean;
  unclassified: boolean;
  dosingChange: null;
  next: string;
};

/** Bloom petiole bands. Ambiguous and unclassified results are flagged, not invented. */
export function bloomDiagnostic(input: { analyte: TissueAnalyte; value: number; window: TissueWindow; unit: string }): Diagnostic {
  const none = (next: string): Diagnostic => ({ band: null, ambiguous: false, unclassified: false, dosingChange: null, next });
  if (input.window !== "bloom") return none("These bands are for full-bloom petioles. A veraison or other sample is not classified with them.");
  if (input.analyte === "total-n") return none("Total nitrogen is not a substitute for nitrate-N.");
  if (input.analyte === "nitrate-n") {
    if (input.unit !== "ppm") return none("Nitrate-N bands are in ppm.");
    if (input.value === 500 || input.value === 1200) {
      return { band: null, ambiguous: true, unclassified: false, dosingChange: null, next: "This result sits on a published boundary. No class and no rate are invented." };
    }
    if (input.value > 1200 && input.value <= 2000) {
      return { band: null, ambiguous: false, unclassified: true, dosingChange: null, next: "Nitrate-N above 1200 through 2000 ppm means no N needed this season." };
    }
    if (input.value < 350) return { band: "Deficient", ambiguous: false, unclassified: false, dosingChange: null, next: "A low petiole does not add a fertilizer increment." };
    if (input.value < 500) return { band: "Questionable", ambiguous: false, unclassified: false, dosingChange: null, next: "Questionable nitrate is a diagnostic, not a rate." };
    if (input.value < 1200) return { band: "Adequate", ambiguous: false, unclassified: false, dosingChange: null, next: "Adequate nitrate does not calculate a fertilizer rate." };
    return { band: "Excessive", ambiguous: false, unclassified: false, dosingChange: null, next: "Excessive nitrate means no N needed this season." };
  }
  const unit = input.unit === "percent" || input.unit === "%";
  if (!unit) return none("Phosphorus and potassium bands are in percent.");
  const questionableEnd = input.analyte === "P" ? 0.15 : 1.5;
  const deficientBelow = input.analyte === "P" ? 0.1 : 1;
  if (input.value === questionableEnd) {
    return { band: null, ambiguous: true, unclassified: false, dosingChange: null, next: "This result sits on a published boundary. No class and no rate are invented." };
  }
  if (input.value < deficientBelow) return { band: "Deficient", ambiguous: false, unclassified: false, dosingChange: null, next: "A low tissue result does not add a fertilizer increment." };
  if (input.value < questionableEnd) return { band: "Questionable", ambiguous: false, unclassified: false, dosingChange: null, next: "Questionable tissue is a diagnostic, not a rate." };
  return { band: "Adequate", ambiguous: false, unclassified: false, dosingChange: null, next: "Adequate tissue does not calculate a fertilizer rate." };
}

export function soilTissueConflict(soilHigh: boolean, tissueLow: boolean): string | null {
  if (!soilHigh || !tissueLow) return null;
  return "Soil reads high and tissue reads low. Check sampling, water, the root zone, and nutrient interactions. No fertilizer increase is calculated.";
}

export type EvidenceStatus = "active" | "corrected" | "withdrawn";
export type MethodEvidence = {
  id: string;
  kind: "synthetic-method" | "diagnostic-only";
  value: number | null;
  status: EvidenceStatus;
  replacesId?: string | null;
};

/** Recompute from the original base. Diagnostic-only evidence does not change the number. */
export function evaluateAllowance(base: number | null, evidence: readonly MethodEvidence[]): { allowance: number | null; fallback: number | null; usedId: string | null } {
  const replaced = new Set(evidence.map((row) => row.replacesId).filter((id): id is string => !!id));
  const active = evidence.filter((row) => row.status === "active" && !replaced.has(row.id) && row.kind === "synthetic-method" && row.value != null);
  const latest = active[active.length - 1] ?? null;
  if (!latest) return { allowance: base, fallback: base, usedId: null };
  return { allowance: latest.value, fallback: base, usedId: latest.id };
}

export type MassBasis = "elemental" | "P2O5" | "K2O" | "unknown";
export type AppRoute = "soil" | "foliar" | "other";

export type Allocation = { areaId: string; share: number };

export type Quantity =
  | { kind: "mass"; lb: number; basis: MassBasis }
  | { kind: "volume"; gallons: number; densityLbPerGal: number | null; basis: MassBasis };

export type ApplicationEvent = {
  id: string;
  nutrient: string;
  route: AppRoute;
  quantity: Quantity;
  date: string | null;
  season: number | null;
  scopeId: string;
  allocation: Allocation[];
  reversalOf?: string | null;
  /** Another id for the same physical event. Not added. */
  duplicateOf?: string | null;
};

export function toElementalLb(lb: number, basis: MassBasis): number | null {
  if (basis === "elemental") return lb;
  if (basis === "P2O5") return lb * P2O5_TO_P;
  if (basis === "K2O") return lb * K2O_TO_K;
  return null;
}

export function exactElementalLb(quantity: Quantity): { lb: number | null; exact: boolean } {
  if (quantity.kind === "volume") {
    if (quantity.densityLbPerGal == null || !(quantity.densityLbPerGal > 0)) return { lb: null, exact: false };
    const mass = toElementalLb(quantity.gallons * quantity.densityLbPerGal, quantity.basis);
    return mass == null ? { lb: null, exact: false } : { lb: mass, exact: true };
  }
  const mass = toElementalLb(quantity.lb, quantity.basis);
  return mass == null ? { lb: null, exact: false } : { lb: mass, exact: true };
}

/** Share of one event on the requested areas. Overlap or a share above 1 returns null. */
export function massForAreas(totalLb: number, allocation: readonly Allocation[], areaIds: readonly string[]): number | null {
  const unique = [...new Set(areaIds)];
  let share = 0;
  for (const id of unique) {
    const parts = allocation.filter((row) => row.areaId === id);
    if (parts.length !== 1) return null;
    share += parts[0].share;
  }
  if (!(share >= 0) || share > 1 + 1e-9) return null;
  return totalLb * share;
}

export type Account = {
  knownAppliedLb: number;
  eligibleLb: number;
  foliarLb: number;
  allRoutesLb: number;
  unresolvedIds: string[];
  uncertain: boolean;
  comparison: { available: false; reason: string } | { available: true; remaining: number; over: number };
  events: readonly ApplicationEvent[];
};

function inSeason(event: ApplicationEvent, season: number | null, lat: number | null): boolean {
  if (season == null) return true;
  if (event.season != null) return event.season === season;
  if (!event.date) return false;
  return seasonOf(event.date, lat) === season;
}

/**
 * One physical application once. Foliar is reported and is not eligible soil mass.
 * Unknown basis, missing density, undated rows, and unmarked duplicate ids block comparison.
 */
export function account(events: readonly ApplicationEvent[], input: {
  allowanceLb: number | null;
  season: number | null;
  areaId: string;
  lat?: number | null;
}): Account {
  const seen = new Set<string>();
  let known = 0;
  let eligible = 0;
  let foliar = 0;
  const unresolved: string[] = [];
  let uncertain = false;
  for (const event of events) {
    if (seen.has(event.id)) continue;
    seen.add(event.id);
    if (event.duplicateOf) {
      uncertain = true;
      unresolved.push(event.id);
      continue;
    }
    const dated = inSeason(event, input.season, input.lat ?? null);
    if (input.season != null && !event.date && event.season == null) {
      uncertain = true;
      unresolved.push(event.id);
      continue;
    }
    if (!dated) continue;
    const exact = exactElementalLb(event.quantity);
    if (!exact.exact || exact.lb == null) {
      uncertain = true;
      unresolved.push(event.id);
      continue;
    }
    const share = massForAreas(exact.lb, event.allocation, [input.areaId]);
    if (share == null) {
      uncertain = true;
      unresolved.push(event.id);
      continue;
    }
    if (event.route === "foliar") {
      foliar += share;
      known += share;
    } else if (event.route === "soil") {
      eligible += share;
      known += share;
    } else {
      uncertain = true;
      unresolved.push(event.id);
    }
  }
  const comparison = input.allowanceLb == null
    ? { available: false as const, reason: "No supported allowance." }
    : uncertain
      ? { available: false as const, reason: "Unresolved application history. Remaining is not cleared." }
      : { available: true as const, remaining: Math.max(0, input.allowanceLb - eligible), over: Math.max(0, eligible - input.allowanceLb) };
  return {
    knownAppliedLb: roundLb(known),
    eligibleLb: roundLb(eligible),
    foliarLb: roundLb(foliar),
    allRoutesLb: roundLb(eligible + foliar),
    unresolvedIds: unresolved,
    uncertain,
    comparison,
    events,
  };
}

/** Supplied nitrate mass. Never a credit against the nitrogen guide. */
export function irrigationNitrateLb(ppm: number, gallons: number): { suppliedLb: number; creditable: false } {
  const liters = gallons * 3.785411784;
  const mg = ppm * liters;
  return { suppliedLb: mg / (GRAMS_PER_LB * 1000), creditable: false };
}

export function bookApplicationNotes(fertilizers: readonly FertilizerEntry[], sprays: readonly Spray[]): string {
  const soil = fertilizers.length;
  const foliar = sprays.length;
  if (soil === 0 && foliar === 0) return "No application is on the book.";
  return `${soil} soil and ${foliar} foliar records have no analysis basis on file, so they are not exact mass and remaining is not calculated.`;
}

export type NutrientView = {
  nutrient: PlanNutrient;
  figure: string;
  role: "Export estimate" | "Guide" | "Unsupported" | "Out of scope";
  lines: string[];
};

export function nutrientViews(input: {
  ctx: GrapeContext;
  vigor: Vigor | null;
  enteredTonsPerAcre: number | null;
  acceptedHistoryTonsPerAcre: number | null;
  acres: number;
  areaId: string;
  season: number | null;
  soilEvents: readonly ApplicationEvent[];
  petiole: { analyte: TissueAnalyte; value: number; window: TissueWindow; unit: string } | null;
  soilHigh: Partial<Record<PlanNutrient, boolean>>;
}): NutrientView[] {
  const scope = scopeOf(input.ctx);
  const yieldRow = expectedYield({
    inScope: scope.inScope,
    enteredTonsPerAcre: input.enteredTonsPerAcre,
    acceptedHistoryTonsPerAcre: input.acceptedHistoryTonsPerAcre,
  });
  const guide = nitrogenGuide({
    inScope: scope.inScope,
    irrigation: input.ctx.irrigation,
    vigor: input.vigor,
    guideSoil: input.ctx.guideSoil,
  });
  const diagnostic = input.petiole ? bloomDiagnostic(input.petiole) : null;
  const nutrients: PlanNutrient[] = ["N", "P", "K", "Ca", "Mg", "S", "Zn", "B", "Mn", "Fe", "Cu"];
  return nutrients.map((nutrient) => {
    if (!scope.inScope) {
      return { nutrient, figure: "—", role: "Out of scope", lines: scope.gaps };
    }
    const lines: string[] = [];
    if (nutrient === "N") {
      lines.push(guide.note);
      if (guide.published) lines.push(`Published range ${guide.published} lb N/acre.`);
      if (guide.candidate != null) lines.push(guide.candidateNote ?? "");
      if (diagnostic && input.petiole?.analyte === "nitrate-n") lines.push(diagnostic.next);
      const allowance = guide.allowanceLbPerAcre == null || !(input.acres > 0) ? null : roundLb(guide.allowanceLbPerAcre * input.acres);
      const books = account(input.soilEvents.filter((event) => event.nutrient === "N"), { allowanceLb: allowance, season: input.season, areaId: input.areaId, lat: null });
      if (books.comparison.available) lines.push(`Remaining ${formatLb(books.comparison.remaining)} lb. Over ${formatLb(books.comparison.over)} lb.`);
      else lines.push(books.comparison.reason);
      lines.push("Fruit-export nitrogen is not added to this guide.");
      return {
        nutrient,
        figure: guide.allowanceLbPerAcre === 0 ? "0" : guide.published ?? "—",
        role: "Guide",
        lines: lines.filter(Boolean),
      };
    }
    const exported = exportLbPerAcre(nutrient, yieldRow.tonsPerAcre);
    if (exported == null) {
      return {
        nutrient,
        figure: "—",
        role: "Unsupported",
        lines: ["No supported fertilizer quantity. This is not zero.", yieldRow.note],
      };
    }
    lines.push(`${formatLb(exported)} lb/acre fruit-export estimate. ${yieldRow.note}`);
    lines.push("Exported nutrients are not a fertilizer allowance and not permission to apply.");
    if (diagnostic && (nutrient === "P" || nutrient === "K") && input.petiole?.analyte === nutrient) lines.push(diagnostic.next);
    const conflict = soilTissueConflict(!!input.soilHigh[nutrient], diagnostic?.band === "Deficient");
    if (conflict && (nutrient === "P" || nutrient === "K")) lines.push(conflict);
    lines.push("No comparable allowance, so remaining is not shown.");
    return { nutrient, figure: formatLb(exported), role: "Export estimate", lines };
  });
}

export function harvestEvidenceFromRecord(row: HarvestRecord, season: number | null, partial: boolean): HarvestEvidence {
  return {
    id: row.id,
    weightLb: row.tons * LB_PER_US_TON,
    status: "unrecorded",
    date: row.date || null,
    season,
    scopeId: row.varietalId || "field",
    harvestedAcres: row.plantedAcres > 0 ? row.plantedAcres : null,
    partial,
  };
}
