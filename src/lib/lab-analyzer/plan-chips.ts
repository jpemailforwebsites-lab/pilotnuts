import { labSeason, type LabReport } from "../field/plan-evidence.ts";
import { tissueUnit } from "../field/lab-read.ts";
import { analyzeSample, getStatus, type LabBudgetContext } from "./engine.ts";
import { reportToSheet } from "./from-report.ts";
import { canonNutrientKey } from "./keys.ts";

export type PlanLabChip = {
  key: string;
  label: string;
  status: "LOW" | "OK" | "HIGH";
};

const PLAN_ORDER = ["N", "P", "K", "Ca", "Mg", "S", "Zn", "B", "Mn", "Fe", "Cu"];

/** "4.33% LOW" or "471 ppm HIGH". Percent is glued. Other units keep a space. */
export function formatPlanChip(value: string, unit: string, status: "LOW" | "OK" | "HIGH"): string {
  const raw = value.trim();
  const u = unit.trim();
  if (u === "%" || u.toLowerCase() === "percent") return `${raw}% ${status}`;
  if (!u) return `${raw} ${status}`;
  return `${raw} ${u} ${status}`;
}

export function planLabChips(report: LabReport, ctx?: LabBudgetContext): PlanLabChip[] {
  const analysis = analyzeSample(reportToSheet(report), ctx);
  const printed = new Map<string, { value: string; unit: string }>();
  for (const row of report.results ?? []) {
    const key = canonNutrientKey(row.nutrient);
    if (!key || printed.has(key)) continue;
    printed.set(key, { value: (row.value ?? "").trim(), unit: (row.unit ?? "").trim() });
  }
  const chips: PlanLabChip[] = [];
  for (const nutrient of analysis.allNutrients) {
    if (!PLAN_ORDER.includes(nutrient.key)) continue;
    const src = printed.get(nutrient.key);
    const status = getStatus(nutrient);
    const printedUnit = src?.unit || nutrient.unit || "";
    const unit = report.kind === "tissue" ? tissueUnit(nutrient.key, printedUnit) : printedUnit;
    chips.push({
      key: nutrient.key,
      status,
      label: formatPlanChip(src?.value || String(nutrient.value), unit, status),
    });
  }
  chips.sort((a, b) => PLAN_ORDER.indexOf(a.key) - PLAN_ORDER.indexOf(b.key));
  return chips;
}

export type FoliarLeaf = { key: string; value: string; unit: string; status: "LOW" | "OK" | "HIGH" };

/** Tissue only. One line per nutrient the petiole or leaf report actually flags. */
export function foliarLeafLines(report: LabReport): FoliarLeaf[] {
  if (report.kind !== "tissue") return [];
  const analysis = analyzeSample(reportToSheet(report));
  const printed = new Map<string, { value: string; unit: string }>();
  for (const row of report.results ?? []) {
    const key = canonNutrientKey(row.nutrient);
    if (!key || printed.has(key)) continue;
    printed.set(key, { value: (row.value ?? "").trim(), unit: (row.unit ?? "").trim() });
  }
  const lines: FoliarLeaf[] = [];
  for (const nutrient of analysis.allNutrients) {
    if (!PLAN_ORDER.includes(nutrient.key)) continue;
    const src = printed.get(nutrient.key);
    if (!src?.value) continue;
    lines.push({
      key: nutrient.key,
      value: src.value,
      unit: tissueUnit(nutrient.key, src.unit || nutrient.unit || ""),
      status: getStatus(nutrient),
    });
  }
  lines.sort((a, b) => PLAN_ORDER.indexOf(a.key) - PLAN_ORDER.indexOf(b.key));
  return lines;
}

/** "4.33%" or "134 ppm". Percent is glued. Other units keep a space. */
export function foliarLeafText(leaf: FoliarLeaf): string {
  const raw = leaf.value.trim();
  const u = leaf.unit.trim();
  if (u === "%" || u.toLowerCase() === "percent") return `${raw}%`;
  if (!u) return raw;
  return `${raw} ${u}`;
}

function addedAt(report: LabReport): string {
  return report.savedAt || report.editedAt || "";
}

function newestOf(reports: LabReport[], pred: (r: LabReport) => boolean, season: number, lat?: number | null): LabReport | null {
  const matching = reports.filter((report) => labSeason(report, lat) === season && pred(report));
  if (!matching.length) return null;
  matching.sort((a, b) => addedAt(b).localeCompare(addedAt(a)) || (b.date || "").localeCompare(a.date || ""));
  return matching[0] ?? null;
}

/**
 * Newest soil, bloom petiole, and veraison petiole for the season.
 * Each kind is kept independently; a new one of one kind does not wipe the others.
 */
export function planEvidenceReports(reports: LabReport[], season: number, lat?: number | null): { soil: LabReport | null; bloom: LabReport | null; veraison: LabReport | null } {
  return {
    soil: newestOf(reports, (r) => r.kind === "soil", season, lat),
    bloom: newestOf(reports, (r) => r.kind === "tissue" && (r.tissue === "petiole" || r.tissue === "blade") && r.timing === "bloom", season, lat),
    veraison: newestOf(reports, (r) => r.kind === "tissue" && (r.tissue === "petiole" || r.tissue === "blade") && r.timing === "veraison", season, lat),
  };
}

/**
 * The evidence Plan shows for chips this season.
 * Uses the newest among the kept soil / bloom / veraison reports (by savedAt).
 * A newly added soil therefore becomes the chip source until a later petiole is added.
 * Falls back to the single newest report if none of the slots exist.
 * A report stamped with this season counts even if its sample date is from another year.
 */
export function planChipReport(reports: LabReport[], season: number, lat?: number | null): LabReport | null {
  const evidence = planEvidenceReports(reports, season, lat);
  const candidates = [evidence.soil, evidence.bloom, evidence.veraison].filter((r): r is LabReport => r != null);
  if (candidates.length) {
    candidates.sort((a, b) => addedAt(b).localeCompare(addedAt(a)) || (b.date || "").localeCompare(a.date || ""));
    return candidates[0] ?? null;
  }
  const inSeason = reports.filter((report) => labSeason(report, lat) === season);
  if (inSeason.length) {
    inSeason.sort((a, b) => addedAt(b).localeCompare(addedAt(a)) || (b.date || "").localeCompare(a.date || ""));
    return inSeason[0] ?? null;
  }
  const undated = reports.filter((report) => labSeason(report, lat) == null);
  undated.sort((a, b) => addedAt(b).localeCompare(addedAt(a)));
  return undated[0] ?? null;
}

export type PlanChipFlightAsk = { nonce: number; scopeId: string; reportId: string };

let pendingFlight: PlanChipFlightAsk | null = null;

export function requestPlanChipFlight(ask: PlanChipFlightAsk): void {
  pendingFlight = ask;
}

export function peekPlanChipFlight(): PlanChipFlightAsk | null {
  return pendingFlight;
}

export function consumePlanChipFlight(): PlanChipFlightAsk | null {
  const ask = pendingFlight;
  pendingFlight = null;
  return ask;
}
