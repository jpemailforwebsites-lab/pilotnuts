/**
 * Irrigation-water watch lines for the Plan water card.
 * Bands are the ones the card states. They do not change a nutrient budget.
 *
 * EC: from 1.0 dS/m salt builds and yield slips; severe above 2.7.
 *   UC ANR salinity notes, Wine Australia salinity, AWRI.
 * Boron: grapes are hurt from about 0.5 ppm in the water. UC ANR.
 * Chloride: own roots burn from about 140 ppm (near 4 meq/L).
 * Nitrate-N: from 5 ppm the extra nitrogen pushes vigor and delays ripening.
 * Bicarbonate: from 2 meq/L drippers can plug.
 * SAR under 3 and sodium under 70 ppm stay clear.
 */
import { toNo3nPpm } from "./water-credit.ts";
import type { WaterTest } from "./types.ts";

export type WatchLevel = "clear" | "caution" | "avoid";

export type WaterWatch = {
  id: "B" | "EC" | "Cl" | "NO3-N" | "HCO3";
  mark: string;
  title: string;
  value: string;
  level: WatchLevel;
  word: string;
  detail?: string;
  tip?: string;
};

export type WaterSuitability = {
  summary: string;
  chips: string[];
  rows: WaterWatch[];
  clearLine: string | null;
};

function num(value: number | undefined, digits: number): string {
  if (value == null || !Number.isFinite(value)) return "";
  const rounded = Math.round((value + Number.EPSILON) * 10 ** digits) / 10 ** digits;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(digits).replace(/0+$/, "").replace(/\.$/, "");
}

function word(level: WatchLevel): string {
  if (level === "avoid") return "Avoid";
  if (level === "caution") return "Caution";
  return "Clear";
}

export function waterSuitability(test: WaterTest): WaterSuitability {
  const rows: WaterWatch[] = [];
  if (test.boronPpm != null && Number.isFinite(test.boronPpm)) {
    const level: WatchLevel = test.boronPpm >= 1 ? "avoid" : test.boronPpm >= 0.5 ? "caution" : "clear";
    if (level !== "clear") {
      rows.push({ id: "B", mark: "B", title: "Can cut yield", value: `${num(test.boronPpm, 2)} ppm`, level, word: word(level) });
    }
  }
  if (test.ecDsM != null && Number.isFinite(test.ecDsM)) {
    const level: WatchLevel = test.ecDsM > 2.7 ? "avoid" : test.ecDsM >= 1 ? "caution" : "clear";
    if (level !== "clear") {
      rows.push({
        id: "EC",
        mark: "EC",
        title: "Salt builds, yield slips",
        value: `${num(test.ecDsM, 1)} dS/m`,
        level,
        word: word(level),
        detail: "From 1.0 dS/m salt builds in the roots and yield slips. Severe above 2.7.",
        tip: "A winter flush moves salt below the roots.",
      });
    }
  }
  if (test.chloridePpm != null && Number.isFinite(test.chloridePpm)) {
    const level: WatchLevel = test.chloridePpm >= 350 ? "avoid" : test.chloridePpm >= 140 ? "caution" : "clear";
    if (level !== "clear") {
      rows.push({ id: "Cl", mark: "Cl", title: "Leaf burn on own roots", value: `${num(test.chloridePpm, 0)} ppm`, level, word: word(level) });
    }
  }
  if (Number.isFinite(test.nitratePpm)) {
    const no3n = toNo3nPpm(test.nitratePpm, test.nitrateUnits);
    const level: WatchLevel = no3n >= 5 ? "caution" : "clear";
    if (level !== "clear") {
      rows.push({ id: "NO3-N", mark: "NO3-N", title: "Extra vigor, later ripening", value: `${num(no3n, 2)} ppm`, level, word: word(level) });
    }
  }
  if (test.bicarbonateMeq != null && Number.isFinite(test.bicarbonateMeq)) {
    const level: WatchLevel = test.bicarbonateMeq >= 2 ? "caution" : "clear";
    if (level !== "clear") {
      rows.push({ id: "HCO3", mark: "HCO3", title: "Drippers can plug", value: `${num(test.bicarbonateMeq, 1)} meq/L`, level, word: word(level) });
    }
  }
  const sodiumKnown = test.sodiumPpm != null && Number.isFinite(test.sodiumPpm);
  const sarKnown = test.sar != null && Number.isFinite(test.sar);
  let clearLine: string | null = null;
  if (sodiumKnown || sarKnown) {
    const sodiumOk = !sodiumKnown || (test.sodiumPpm ?? 0) < 70;
    const sarOk = !sarKnown || (test.sar ?? 0) < 3;
    if (sodiumOk && sarOk) clearLine = "Na · SAR clear";
  }
  const chips = rows.filter((row) => (row.id === "B" || row.id === "EC" || row.id === "Cl") && row.level !== "clear").map((row) => row.mark);
  const hasB = chips.includes("B");
  const hasSalt = chips.includes("EC") || chips.includes("Cl");
  let summary = "Looks clear";
  if (hasB && hasSalt) summary = "Boron and salt to watch";
  else if (hasB) summary = "Boron to watch";
  else if (hasSalt) summary = "Salt to watch";
  else if (rows.length) summary = rows[0]!.title;
  return { summary, chips, rows, clearLine };
}
