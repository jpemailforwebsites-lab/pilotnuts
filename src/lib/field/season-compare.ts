/**
 * Season compare for Data. Applied numbers come from appliedRead.
 * Sends, labor, and water come from the timeline totals. No rates, caps, or targets.
 */
import { seasonOf, sendSeason, type Nutrient } from "./budget.ts";
import { activeVarietals } from "./doc.ts";
import { appliedRead } from "./nutrient-ledger.ts";
import { creditOf, formatPlanLb, formatShownNumber } from "./season-plan.ts";
import { ELEMENT_NAME } from "./soil-status.ts";
import { compactGal, hoursText, timelineRows } from "./timeline.ts";
import { seasonTons } from "./harvest-picks.ts";
import { carryNumber, carryText } from "./harvest-view.ts";
import { STOCK_NUTRIENTS } from "./stock.ts";
import type { FieldDoc, LaborEntry } from "./types.ts";

export type CompareSide = { text: string; amount: number | null };

export type CompareNutrient = {
  nutrient: Nutrient;
  name: string;
  left: CompareSide;
  right: CompareSide;
  change: string;
};

export type CompareLine = { label: string; left: string; right: string; change: string };

export type ComparePart = {
  id: string;
  name: string;
  color: string;
  left: string;
  right: string;
  change: string;
};

export type SeasonCompare = {
  season: number;
  other: number;
  soil: CompareNutrient[];
  foliar: CompareNutrient[];
  work: CompareLine[];
  yield: CompareLine & { parts: ComparePart[] };
  /** Hidden until a harvest pick in either season stored a Brix. */
  brix: CompareLine | null;
};

const ZERO = 5e-7;

function routeRecorded(doc: FieldDoc, kind: "soil" | "foliar", scopeId: string, season: number): boolean {
  const source = kind === "soil" ? doc.fertilizers : doc.sprays;
  const rows = source.map((row) => ({ ...row, route: kind }));
  const seen = new Set<string>();
  for (const row of rows) {
    if (!row.id || seen.has(row.id)) continue;
    seen.add(row.id);
    if (!row.date || sendSeason(row, doc.lat) !== season) continue;
    if (creditOf(doc, row, scopeId, rows).factor > 0) return true;
  }
  return false;
}

function sideAmount(recorded: boolean, amount: number): CompareSide {
  if (!recorded) return { text: "—", amount: null };
  return { text: "", amount };
}

function nutrientChange(left: number | null, right: number | null, format: (n: number) => string): string {
  if (left == null || right == null) return "—";
  const diff = left - right;
  if (Math.abs(diff) < ZERO) return "0";
  const text = format(diff);
  return text.startsWith("-") ? text : `+${text}`;
}

function nutrientRows(doc: FieldDoc, kind: "soil" | "foliar", scopeId: string, season: number, other: number): CompareNutrient[] {
  const format = kind === "soil" ? formatPlanLb : formatShownNumber;
  const leftOn = routeRecorded(doc, kind, scopeId, season);
  const rightOn = routeRecorded(doc, kind, scopeId, other);
  const rows: CompareNutrient[] = [];
  for (const nutrient of STOCK_NUTRIENTS) {
    const leftRead = appliedRead(doc, kind, scopeId, nutrient, season);
    const rightRead = appliedRead(doc, kind, scopeId, nutrient, other);
    const left = sideAmount(leftOn, leftRead.amount);
    const right = sideAmount(rightOn, rightRead.amount);
    const leftValue = left.amount != null && Math.abs(left.amount) >= ZERO;
    const rightValue = right.amount != null && Math.abs(right.amount) >= ZERO;
    if (!leftValue && !rightValue) continue;
    rows.push({
      nutrient,
      name: ELEMENT_NAME[nutrient],
      left: { text: left.amount == null ? "—" : format(left.amount), amount: left.amount },
      right: { text: right.amount == null ? "—" : format(right.amount), amount: right.amount },
      change: nutrientChange(left.amount, right.amount, format),
    });
  }
  return rows;
}

function countSide(rows: ReturnType<typeof timelineRows>, type: "send" | "labor" | "water"): number | null {
  const found = rows.filter((row) => row.type === type);
  return found.length ? found.length : null;
}

function sumSide(rows: ReturnType<typeof timelineRows>, key: "hours" | "gallons"): number | null {
  const type = key === "hours" ? "labor" : "water";
  const found = rows.filter((row) => row.type === type);
  if (!found.length) return null;
  return found.reduce((sum, row) => sum + (row[key] ?? 0), 0);
}

function signedCount(left: number | null, right: number | null): string {
  if (left == null || right == null) return "—";
  const diff = left - right;
  if (diff === 0) return "0";
  return diff > 0 ? `+${diff}` : String(diff);
}

function signedUnit(left: number | null, right: number | null, format: (n: number) => string, zero: string): string {
  if (left == null || right == null) return "—";
  const diff = left - right;
  if (Math.abs(diff) < ZERO) return zero;
  const text = format(diff);
  return text.startsWith("-") ? text : `+${text}`;
}

function workLines(doc: FieldDoc, labor: readonly LaborEntry[] | undefined, scopeId: string, season: number, other: number, unit: "gal" | "L"): CompareLine[] {
  const leftRows = timelineRows(doc, scopeId, season, { labor, volumeUnit: unit });
  const rightRows = timelineRows(doc, scopeId, other, { labor, volumeUnit: unit });
  const sendsLeft = countSide(leftRows, "send");
  const sendsRight = countSide(rightRows, "send");
  const hoursLeft = sumSide(leftRows, "hours");
  const hoursRight = sumSide(rightRows, "hours");
  const waterLeft = sumSide(leftRows, "gallons");
  const waterRight = sumSide(rightRows, "gallons");
  return [
    {
      label: "Sends",
      left: sendsLeft == null ? "—" : String(sendsLeft),
      right: sendsRight == null ? "—" : String(sendsRight),
      change: signedCount(sendsLeft, sendsRight),
    },
    {
      label: "Labor",
      left: hoursLeft == null ? "—" : hoursText(hoursLeft),
      right: hoursRight == null ? "—" : hoursText(hoursRight),
      change: signedUnit(hoursLeft, hoursRight, hoursText, "0 h"),
    },
    {
      label: "Water",
      left: waterLeft == null ? "—" : compactGal(waterLeft, unit),
      right: waterRight == null ? "—" : compactGal(waterRight, unit),
      change: signedUnit(waterLeft, waterRight, (n) => compactGal(n, unit), compactGal(0, unit)),
    },
  ];
}

/** Varietal-first (FX-11): varietal picks add up when any exist, otherwise Whole field picks. Same read the yield chip uses (seasonTons). */
function harvestTons(doc: FieldDoc, scopeId: string, season: number): number | null {
  return seasonTons(doc, scopeId, season);
}

/** The harvest footer's digits (two decimals), so a part matches the Yield total. */
function tonsNumber(n: number): string {
  return carryNumber(n);
}

function yieldLine(doc: FieldDoc, scopeId: string, season: number, other: number): SeasonCompare["yield"] {
  const left = harvestTons(doc, scopeId, season);
  const right = harvestTons(doc, scopeId, other);
  const parts: ComparePart[] = [];
  if (scopeId === "field") {
    for (const varietal of activeVarietals(doc)) {
      const a = harvestTons(doc, varietal.id, season);
      const b = harvestTons(doc, varietal.id, other);
      if (a == null && b == null) continue;
      parts.push({
        id: varietal.id,
        name: varietal.name,
        color: varietal.color || "#e0b84c",
        left: a == null ? "—" : tonsNumber(a),
        right: b == null ? "—" : tonsNumber(b),
        change: signedUnit(a, b, tonsNumber, "0"),
      });
    }
  }
  return {
    label: "Yield",
    left: left == null ? "—" : carryText(left),
    right: right == null ? "—" : carryText(right),
    change: signedUnit(left, right, (n) => carryText(n), "0 t"),
    parts,
  };
}

function brixValues(doc: FieldDoc, scopeId: string, season: number): number[] {
  const values: number[] = [];
  for (const row of doc.harvests) {
    if (!row.date || seasonOf(row.date, doc.lat) !== season) continue;
    if (scopeId !== "field" && row.varietalId !== scopeId) continue;
    if (row.brixTenths == null || !Number.isInteger(row.brixTenths)) continue;
    values.push(row.brixTenths / 10);
  }
  return values;
}

function brixAvg(values: number[]): number | null {
  if (!values.length) return null;
  return Math.round((values.reduce((sum, value) => sum + value, 0) / values.length) * 10) / 10;
}

function brixText(value: number | null): string {
  return value == null ? "—" : value.toFixed(1);
}

function brixChange(left: number | null, right: number | null): string {
  if (left == null || right == null) return "—";
  const diff = Math.round((left - right) * 10) / 10;
  if (diff === 0) return "0";
  const text = diff.toFixed(1);
  return text.startsWith("-") ? text : `+${text}`;
}

function brixLine(doc: FieldDoc, scopeId: string, season: number, other: number): CompareLine | null {
  const left = brixAvg(brixValues(doc, scopeId, season));
  const right = brixAvg(brixValues(doc, scopeId, other));
  if (left == null && right == null) return null;
  return {
    label: "Brix at pick, avg",
    left: brixText(left),
    right: brixText(right),
    change: brixChange(left, right),
  };
}

export function seasonCompare(input: {
  doc: FieldDoc;
  labor?: readonly LaborEntry[];
  scopeId: string;
  season: number;
  other: number;
  volumeUnit?: "gal" | "L";
}): SeasonCompare {
  const scopeId = input.scopeId || "field";
  const unit = input.volumeUnit ?? "gal";
  return {
    season: input.season,
    other: input.other,
    soil: nutrientRows(input.doc, "soil", scopeId, input.season, input.other),
    foliar: nutrientRows(input.doc, "foliar", scopeId, input.season, input.other),
    work: workLines(input.doc, input.labor, scopeId, input.season, input.other, unit),
    yield: yieldLine(input.doc, scopeId, input.season, input.other),
    brix: brixLine(input.doc, scopeId, input.season, input.other),
  };
}
