import { labSeason, type LabReport } from "../field/plan-evidence.ts";
import { planLabChips, type PlanLabChip } from "./plan-chips.ts";

export type EvidenceLine = {
  label: string;
  chip: PlanLabChip | null;
};

function newest(rows: LabReport[]): LabReport | null {
  if (!rows.length) return null;
  return rows.slice().sort((a, b) => (b.savedAt || "").localeCompare(a.savedAt || "") || (b.date || "").localeCompare(a.date || ""))[0] ?? null;
}

function inSeason(reports: readonly LabReport[], season: number, lat?: number | null): LabReport[] {
  return reports.filter((report) => labSeason(report, lat) === season);
}

/** Soil line: the newest soil report in this season. Never a tissue report. */
export function soilLine(reports: readonly LabReport[], season: number, nutrient: string, lat?: number | null): EvidenceLine {
  const soil = newest(inSeason(reports, season, lat).filter((report) => report.kind === "soil"));
  const chip = soil ? planLabChips(soil).find((row) => row.key === nutrient) ?? null : null;
  return { label: "Soil", chip };
}

/** Petiole Bloom line: the newest bloom tissue in this season. */
export function bloomLine(reports: readonly LabReport[], season: number, nutrient: string, lat?: number | null): EvidenceLine {
  const bloom = newest(inSeason(reports, season, lat).filter((report) => report.kind === "tissue" && report.timing === "bloom"));
  const chip = bloom ? planLabChips(bloom).find((row) => row.key === nutrient) ?? null : null;
  return { label: "Petiole Bloom", chip };
}

/** Petiole Veraison line: the newest veraison tissue in this season. */
export function veraisonLine(reports: readonly LabReport[], season: number, nutrient: string, lat?: number | null): EvidenceLine {
  const veraison = newest(inSeason(reports, season, lat).filter((report) => report.kind === "tissue" && report.timing === "veraison"));
  const chip = veraison ? planLabChips(veraison).find((row) => row.key === nutrient) ?? null : null;
  return { label: "Petiole Veraison", chip };
}

export function evidenceLines(reports: readonly LabReport[], season: number, nutrient: string, lat?: number | null): EvidenceLine[] {
  return [
    soilLine(reports, season, nutrient, lat),
    bloomLine(reports, season, nutrient, lat),
    veraisonLine(reports, season, nutrient, lat),
  ].filter((line) => line.chip);
}
