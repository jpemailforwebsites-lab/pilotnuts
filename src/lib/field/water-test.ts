import type { NitrateUnits, WaterSourceType, WaterTest } from "./types.ts";
import { NITRATE_UNITS, WATER_SOURCE_TYPES } from "./types.ts";
import { isDateOnly } from "./units.ts";

const SOURCE = new Set<string>(WATER_SOURCE_TYPES);
const UNITS = new Set<string>(NITRATE_UNITS);

const OPTIONAL_NUM = [
  "ph",
  "ecDsM",
  "tdsPpm",
  "bicarbonateMeq",
  "carbonateMeq",
  "boronPpm",
  "chloridePpm",
  "sodiumPpm",
  "sar",
  "nh4nPpm",
] as const;

function text(value: unknown, max: number): string {
  if (typeof value !== "string") return "";
  return value.trim().slice(0, max);
}

function num(value: unknown): number | undefined {
  if (typeof value !== "number" || !Number.isFinite(value)) return undefined;
  return value;
}

/** Required fields only. Optional suitability numbers are copied when they are finite. No bands. */
export function cleanWaterTest(raw: Partial<WaterTest> | null | undefined): WaterTest | null {
  if (!raw || typeof raw.id !== "string" || !raw.id.trim() || raw.id.length > 80) return null;
  if (typeof raw.date !== "string" || !isDateOnly(raw.date)) return null;
  if (typeof raw.sourceType !== "string" || !SOURCE.has(raw.sourceType)) return null;
  const sourceName = text(raw.sourceName, 80);
  if (!sourceName) return null;
  const nitrate = num(raw.nitratePpm);
  if (nitrate == null || nitrate < 0) return null;
  const units: NitrateUnits = raw.nitrateUnits === "NO3" || raw.nitrateUnits === "NO3-N" ? raw.nitrateUnits : "NO3-N";
  const next: WaterTest = {
    id: raw.id.trim(),
    date: raw.date,
    sourceType: raw.sourceType as WaterSourceType,
    sourceName,
    nitratePpm: nitrate,
    nitrateUnits: units,
  };
  const lab = text(raw.labName, 80);
  if (lab) next.labName = lab;
  if (raw.method === "lab" || raw.method === "meter") next.method = raw.method;
  const note = text(raw.note, 200);
  if (note) next.note = note;
  for (const key of OPTIONAL_NUM) {
    const value = num(raw[key]);
    if (value != null) next[key] = value;
  }
  if (raw.picked === true) next.picked = true;
  return next;
}

export function waterTestIssues(raw: Partial<WaterTest> | null | undefined): string | null {
  if (!raw?.id || raw.id.length > 80) return "That water test is missing an id.";
  if (typeof raw.date !== "string" || !isDateOnly(raw.date)) return "Pick the sample date.";
  if (typeof raw.sourceType !== "string" || !SOURCE.has(raw.sourceType)) return "Pick a source.";
  if (!text(raw.sourceName, 80)) return "Name the well or district.";
  if (typeof raw.nitratePpm !== "number" || !Number.isFinite(raw.nitratePpm) || raw.nitratePpm < 0) return "Enter nitrate.";
  if (raw.nitrateUnits !== "NO3-N" && raw.nitrateUnits !== "NO3") return "Pick NO3-N or NO3.";
  if (raw.method != null && raw.method !== "lab" && raw.method !== "meter") return "Method is lab or meter.";
  for (const key of OPTIONAL_NUM) {
    const value = raw[key];
    if (value == null || value === ("" as unknown)) continue;
    if (typeof value !== "number" || !Number.isFinite(value)) return "Check the numbers.";
  }
  return null;
}

/** Older books have no tests. Invalid rows are left out; stored optional numbers are not clamped. */
export function normalizeWaterTests(raw: unknown): WaterTest[] {
  if (!Array.isArray(raw)) return [];
  const out: WaterTest[] = [];
  for (const row of raw) {
    const next = cleanWaterTest(row as Partial<WaterTest>);
    if (next) out.push(next);
  }
  out.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : a.id < b.id ? -1 : 1));
  return out;
}
