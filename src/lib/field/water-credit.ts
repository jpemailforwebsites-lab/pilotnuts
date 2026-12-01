/**
 * Irrigation N from a water test and valve-run volume.
 * lb N/ac = ppm NO3-N × acre-inches × 0.227 (UC ANR / CDFA).
 * ppm NO3-N = ppm NO3 × 0.226 (Norton UCCE).
 * 1 acre-inch = 27,154 gal, the figure already on the plan card.
 * Fertigation product N is not read here.
 */
import { seasonOf } from "./budget.ts";
import { GRAMS_PER_LB } from "./grape-metrics.ts";
import { GRAPE_CARD } from "./plan-budget.ts";
import { formatPlanLb } from "./season-plan.ts";
import type { FieldDoc, WaterTest } from "./types.ts";
import { formatDay } from "./units.ts";
import { runVolume } from "./water.ts";
import { activeValves } from "./doc.ts";

/** UC ANR / CDFA. ppm NO3-N × acre-inches × this = lb N per acre. */
export const LB_PER_PPM_ACRE_INCH = 0.227;
/** Norton UCCE. ppm NO3 × this = ppm NO3-N. */
export const NO3_TO_NO3N = 0.226;
/** Gallons in one acre-inch. Same figure as the plan card. */
export const GAL_PER_ACRE_INCH = GRAPE_CARD.galPerAcreInch;

export const WATER_N_FORMULA = `lb N/ac = ppm NO3-N × acre-inches × ${LB_PER_PPM_ACRE_INCH}`;
export const WATER_N_NO3 = `ppm NO3 × ${NO3_TO_NO3N} = ppm NO3-N`;
export const WATER_N_VOLUME = `acre-inches = gallons ÷ ${GAL_PER_ACRE_INCH}`;
/** Same 0.227 factor, in grams. Boron ppm uses it because 1 ppm is 1 mg/L. */
export const G_PER_PPM_ACRE_INCH = LB_PER_PPM_ACRE_INCH * GRAMS_PER_LB;

export type IrrigationStatus = "credit" | "needs-test" | "needs-volume";

export type IrrigationCredit = {
  status: IrrigationStatus;
  /** Total pounds. Null when the line is missing, not zero. */
  lb: number | null;
  lbPerAc: number | null;
  perAcreText: string;
  /** Test date, source, and units. Empty when there is no usable test. */
  detail: string;
  gallons: number;
  /** Volume of water, acre-inches. Depth is this divided by acres. */
  acreInches: number;
  tests: number;
};

export function toNo3nPpm(ppm: number, units: "NO3-N" | "NO3"): number {
  return units === "NO3" ? ppm * NO3_TO_NO3N : ppm;
}

/** Total lb N. acreInches is a volume (gallons ÷ 27,154), so this is ppm × volume × 0.227. */
export function irrigationLbN(ppmNo3n: number, acreInches: number): number {
  return ppmNo3n * acreInches * LB_PER_PPM_ACRE_INCH;
}

function keyOf(name: string): string {
  return name.trim().toLowerCase();
}

function seasonTests(doc: FieldDoc, season: number): WaterTest[] {
  return (doc.waterTests ?? []).filter((test) => test.date && seasonOf(test.date, doc.lat) === season && Number.isFinite(test.nitratePpm) && test.nitratePpm >= 0 && test.sourceName.trim());
}

/** Gallons of ran water for this scope. A varietal gets its share of the valve. */
export function scopeRunGallons(doc: FieldDoc, scopeId: string, season: number, valveId = ""): { gallons: number; bySource: Map<string, number> } {
  return collectGallons(doc, scopeId, (run) => !!run.date && seasonOf(run.date, doc.lat) === season && (!valveId || run.valveId === valveId));
}

/** Gallons whose date falls in the inclusive span ending on asOf. Same edges as the boron cap. */
export function scopeRunGallonsBetween(doc: FieldDoc, scopeId: string, asOf: string, span: number, valveId = ""): { gallons: number; bySource: Map<string, number> } {
  return collectGallons(doc, scopeId, (run) => !!run.date && inSpan(run.date, asOf, span) && (!valveId || run.valveId === valveId));
}

function inSpan(date: string, asOf: string, span: number): boolean {
  const at = Date.parse(`${date.slice(0, 10)}T00:00:00Z`);
  const end = Date.parse(`${asOf.slice(0, 10)}T00:00:00Z`);
  if (!Number.isFinite(at) || !Number.isFinite(end) || at > end) return false;
  return at >= end - (span - 1) * 86400000;
}

function collectGallons(
  doc: FieldDoc,
  scopeId: string,
  keep: (run: FieldDoc["runs"][number]) => boolean,
): { gallons: number; bySource: Map<string, number> } {
  const bySource = new Map<string, number>();
  let gallons = 0;
  for (const run of doc.runs) {
    if (run.status !== "ran" || !keep(run)) continue;
    const share = runVolume(doc, run, scopeId);
    if (!(share > 0)) continue;
    gallons += share;
    const source = (run.source ?? "").trim();
    if (source) bySource.set(keyOf(source), (bySource.get(keyOf(source)) ?? 0) + share);
  }
  return { gallons, bySource };
}

function chosen(tests: readonly WaterTest[]): WaterTest[] {
  const picked = tests.filter((test) => test.picked);
  return picked.length ? picked : [...tests];
}

function meanPpm(tests: readonly WaterTest[]): number {
  const rows = chosen(tests);
  return rows.reduce((sum, test) => sum + toNo3nPpm(test.nitratePpm, test.nitrateUnits), 0) / rows.length;
}

function unitsLabel(tests: readonly WaterTest[]): string {
  const kinds = new Set(tests.map((test) => test.nitrateUnits));
  return kinds.size === 1 ? [...kinds][0]! : "NO3-N";
}

function detailOf(tests: readonly WaterTest[]): string {
  if (!tests.length) return "";
  const names = [...new Set(tests.map((test) => test.sourceName.trim()))].join(", ");
  const latest = [...tests].sort((a, b) => (a.date < b.date ? 1 : -1))[0]!;
  const avg = tests.length > 1 ? " · avg" : "";
  return `${names} · ${unitsLabel(tests)}${avg} · ${formatDay(latest.date)}`;
}

/**
 * Irrigation N for one scope and season.
 * A run with a source uses that source's tests (simple average, or the picked test).
 * Runs with no source use a volume-weighted average of tests that have volume,
 * or a simple average when no run names a source.
 * acres is the scope's field acres, used only for lb/ac.
 */
export function irrigationCredit(doc: FieldDoc, scopeId: string, season: number, acres: number, valveId = ""): IrrigationCredit {
  const tests = seasonTests(doc, season);
  const volume = scopeRunGallons(doc, scopeId, season, valveId);
  const empty: IrrigationCredit = {
    status: tests.length ? "needs-volume" : "needs-test",
    lb: null,
    lbPerAc: null,
    perAcreText: "",
    detail: tests.length ? detailOf(chosen(tests)) : "",
    gallons: volume.gallons,
    acreInches: volume.gallons / GAL_PER_ACRE_INCH,
    tests: tests.length,
  };
  if (!tests.length || !(volume.gallons > 0)) return empty;
  const got = poundsFromVolume(tests, volume);
  const acreInches = volume.gallons / GAL_PER_ACRE_INCH;
  const lbPerAc = acres > 0 ? got.lb / acres : null;
  return {
    status: "credit",
    lb: got.lb,
    lbPerAc,
    perAcreText: lbPerAc == null ? "—" : formatPlanLb(lbPerAc),
    detail: detailOf(got.used),
    gallons: volume.gallons,
    acreInches,
    tests: got.used.length,
  };
}

/** Total pounds from a gallon split and the tests that describe it. Acres are not in this. */
function poundsFromVolume(
  tests: readonly WaterTest[],
  volume: { gallons: number; bySource: Map<string, number> },
): { lb: number; used: WaterTest[] } {
  const groups = new Map<string, WaterTest[]>();
  for (const test of tests) {
    const key = keyOf(test.sourceName);
    const list = groups.get(key) ?? [];
    list.push(test);
    groups.set(key, list);
  }
  let matchedGal = 0;
  let lb = 0;
  const used: WaterTest[] = [];
  for (const [key, gallons] of volume.bySource) {
    const group = groups.get(key);
    if (!group || !(gallons > 0)) continue;
    const pick = chosen(group);
    lb += irrigationLbN(meanPpm(pick), gallons / GAL_PER_ACRE_INCH);
    matchedGal += gallons;
    used.push(...pick);
  }
  const loose = volume.gallons - matchedGal;
  if (loose > 1e-9) {
    const weighted = [...groups.entries()].map(([key, group]) => {
      const pick = chosen(group);
      return { ppm: meanPpm(pick), w: volume.bySource.get(key) ?? 0, pick };
    });
    const weight = weighted.reduce((sum, row) => sum + row.w, 0);
    let ppm: number;
    let pool: WaterTest[];
    if (weight > 0) {
      ppm = weighted.reduce((sum, row) => sum + row.ppm * row.w, 0) / weight;
      pool = weighted.filter((row) => row.w > 0).flatMap((row) => row.pick);
    } else {
      const anyPicked = tests.some((test) => test.picked);
      pool = anyPicked ? tests.filter((test) => test.picked) : [...tests];
      ppm = pool.reduce((sum, test) => sum + toNo3nPpm(test.nitratePpm, test.nitrateUnits), 0) / pool.length;
    }
    lb += irrigationLbN(ppm, loose / GAL_PER_ACRE_INCH);
    for (const test of pool) {
      if (!used.some((item) => item.id === test.id)) used.push(test);
    }
  }
  return { lb, used };
}

/** Plan and Apply share this Left. Water does not change the planned pounds. */
export function displayedNitrogenLeft(
  doc: FieldDoc,
  scopeId: string,
  season: number,
  acres: number,
  left: number | null,
): { left: number | null; water: number | null } {
  const credit = irrigationCredit(doc, scopeId, season, acres);
  const water = credit.status === "credit" && credit.lbPerAc != null && credit.lbPerAc > 0 ? credit.lbPerAc : null;
  return { left: nitrogenLeftAfterWater(left, water), water };
}

/** Plan's Left, after irrigation N. Planned pounds are not touched. Null stays null. */
export function nitrogenLeftAfterWater(left: number | null, waterLbPerAc: number | null): number | null {
  if (left == null || waterLbPerAc == null || !(waterLbPerAc > 0)) return left;
  return Math.max(0, left - waterLbPerAc);
}

export type IrrigationPart = { id: string; name: string; color: string; lb: number; gallons: number };

/** Each valve's share of this scope's irrigation N. Parts sum to the scope's total pounds. */
export function irrigationValveParts(doc: FieldDoc, scopeId: string, season: number): IrrigationPart[] {
  const tests = seasonTests(doc, season);
  if (!tests.length) return [];
  const parts: IrrigationPart[] = [];
  for (const valve of activeValves(doc)) {
    const volume = scopeRunGallons(doc, scopeId, season, valve.id);
    if (!(volume.gallons > 0)) continue;
    const got = poundsFromVolume(tests, volume);
    parts.push({ id: valve.id, name: valve.name, color: valve.color, lb: got.lb, gallons: volume.gallons });
  }
  return parts;
}

export type WaterBoronLine = {
  date: string;
  source: string;
  ppm: number;
  inches: number;
  gPerAc: number;
  lb: number;
  gallons: number;
};

/**
 * Irrigation boron toward the cap. Each run uses its own season's tests,
 * and only a test dated on or before that run. The line is dated by the run.
 * One line per day and source, so the 366-day window reads run dates.
 */
function countedBoronLines(
  doc: FieldDoc,
  scopeId: string,
  acres: number,
  keep: (run: FieldDoc["runs"][number]) => boolean,
): WaterBoronLine[] {
  if (!(acres > 0)) return [];
  const buckets = new Map<string, { date: string; source: string; gallons: number; ppmGal: number }>();
  for (const run of doc.runs) {
    if (run.status !== "ran" || !run.date || !keep(run)) continue;
    const hit = boronForRun(doc, run);
    if (!hit) continue;
    const gallons = runVolume(doc, run, scopeId);
    if (!(gallons > 0)) continue;
    const key = `${run.date.slice(0, 10)}|${keyOf(hit.source)}`;
    const bucket = buckets.get(key) ?? { date: run.date.slice(0, 10), source: hit.source, gallons: 0, ppmGal: 0 };
    bucket.gallons += gallons;
    bucket.ppmGal += hit.ppm * gallons;
    if (run.date.slice(0, 10) > bucket.date) bucket.date = run.date.slice(0, 10);
    buckets.set(key, bucket);
  }
  const lines: WaterBoronLine[] = [];
  for (const bucket of buckets.values()) {
    const ppm = bucket.gallons > 0 ? bucket.ppmGal / bucket.gallons : 0;
    const inches = (bucket.gallons / GAL_PER_ACRE_INCH) / acres;
    const gPerAc = ppm * inches * G_PER_PPM_ACRE_INCH;
    lines.push({
      date: bucket.date,
      source: bucket.source,
      ppm,
      inches,
      gPerAc,
      lb: (gPerAc * acres) / GRAMS_PER_LB,
      gallons: bucket.gallons,
    });
  }
  return lines.sort((a, b) => (a.date < b.date ? -1 : 1));
}

export function waterBoronLines(doc: FieldDoc, scopeId: string, acres: number, asOf: string, span: 366 | 730): WaterBoronLine[] {
  return countedBoronLines(doc, scopeId, acres, (run) => inSpan(run.date, asOf, span));
}

/** ppm B for one run: this season only, and only tests dated on or before the run. */
function boronForRun(doc: FieldDoc, run: FieldDoc["runs"][number]): { ppm: number; source: string } | null {
  const day = run.date.slice(0, 10);
  const season = seasonOf(day, doc.lat);
  const tests = seasonBoronTests(doc, season).filter((test) => test.date.slice(0, 10) <= day);
  if (!tests.length) return null;
  const source = (run.source ?? "").trim();
  const group = source ? tests.filter((test) => keyOf(test.sourceName) === keyOf(source)) : [];
  const pick = chosen(group.length ? group : tests);
  if (!pick.length) return null;
  const ppm = pick.reduce((sum, test) => sum + (test.boronPpm ?? 0), 0) / pick.length;
  const latest = [...pick].sort((a, b) => (a.date < b.date ? 1 : -1))[0]!;
  return { ppm, source: latest.sourceName.trim() };
}

function seasonBoronTests(doc: FieldDoc, season: number): WaterTest[] {
  return (doc.waterTests ?? []).filter((test) =>
    !!test.date && seasonOf(test.date, doc.lat) === season && test.boronPpm != null && Number.isFinite(test.boronPpm) && test.boronPpm >= 0 && test.sourceName.trim(),
  );
}

export type SeasonBoron = {
  /** Counted runs. Null when nothing counts yet. */
  line: WaterBoronLine | null;
  /** Earliest boron test this season, when no run counts yet. */
  after: string | null;
};

/**
 * This season's boron toward the cap. Same rule as the cap: a run counts only
 * from its own season's tests dated on or before the run, matched by source,
 * otherwise that season's picked tests. A valve id keeps that valve's runs.
 * Water nitrogen is not read here.
 */
export function seasonBoron(doc: FieldDoc, scopeId: string, acres: number, season: number, valveId = ""): SeasonBoron {
  const lines = countedBoronLines(
    doc,
    scopeId,
    acres,
    (run) => seasonOf(run.date, doc.lat) === season && (!valveId || run.valveId === valveId),
  );
  if (!lines.length) {
    const tests = seasonBoronTests(doc, season);
    if (!tests.length) return { line: null, after: null };
    const earliest = [...tests].sort((a, b) => (a.date < b.date ? -1 : 1))[0]!;
    return { line: null, after: earliest.date.slice(0, 10) };
  }
  if (lines.length === 1) return { line: lines[0]!, after: null };
  const gallons = lines.reduce((sum, line) => sum + line.gallons, 0);
  const gPerAc = lines.reduce((sum, line) => sum + line.gPerAc, 0);
  const latest = [...lines].sort((a, b) => (a.date < b.date ? 1 : -1))[0]!;
  return {
    line: {
      date: latest.date,
      source: latest.source,
      ppm: gallons > 0 ? lines.reduce((sum, line) => sum + line.ppm * line.gallons, 0) / gallons : latest.ppm,
      inches: lines.reduce((sum, line) => sum + line.inches, 0),
      gPerAc,
      lb: lines.reduce((sum, line) => sum + line.lb, 0),
      gallons,
    },
    after: null,
  };
}
