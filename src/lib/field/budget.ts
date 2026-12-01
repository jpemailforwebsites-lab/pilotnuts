import { activeValves, activeVarietals } from "./doc.ts";
import { cellAcres, cellIndex, cellKey, countCells, displayAcres, isFieldSpace } from "./math.ts";
import type { FieldDoc } from "./types.ts";

/** Grams (foliar) or pounds (soil). */
export type BudgetUnit = "g" | "lb";

export const MACRO = ["N", "P", "K", "Ca", "Mg", "S"] as const;
export const MICRO = ["Zn", "B", "Mn", "Fe", "Cu"] as const;
export type Nutrient = (typeof MACRO)[number] | (typeof MICRO)[number];

export type BudgetKind = "foliar" | "soil";

type Side = {
  unit: BudgetUnit;
  /** Seasonal cap for one acre. Foliar is grams. Soil is pounds. */
  capsPerAcre: { [K in Nutrient]: number };
};

/**
 * Placeholder caps per route. Stages and pace now come from the crop pack's rail (rail.ts).
 * Expected = pace(stage) × cap. Cap = capsPerAcre × the selected group's acres.
 */
export const BUDGET: Record<BudgetKind, Side> = {
  foliar: {
    unit: "g",
    capsPerAcre: { N: 40, P: 18, K: 55, Ca: 28, Mg: 12, S: 10, Zn: 68, B: 14, Mn: 22, Fe: 18, Cu: 6 },
  },
  soil: {
    unit: "lb",
    capsPerAcre: { N: 30, P: 20, K: 40, Ca: 25, Mg: 10, S: 8, Zn: 2, B: 1, Mn: 3, Fe: 4, Cu: 0.5 },
  },
};

export type BudgetRow = {
  applied: number;
  /** null when the pack has no cited pace for this nutrient (NOT FOUND). */
  expected: number | null;
  cap: number;
  left: number;
  inTank: null;
};

/**
 * Applied starts at 0. In tank is empty until a mix exists. capMul 0 is a real Cap of 0 (Excess). Missing factor stays 1.
 * pace comes from rail.ts paceFor. Pace never limits room: Left = Cap − Applied at every stage.
 */
export function budgetRow(kind: BudgetKind, pace: number | null, nutrient: Nutrient, acres: number, applied = 0, capMul = 1): BudgetRow {
  const spec = BUDGET[kind];
  const mul = Number.isFinite(capMul) && capMul >= 0 ? capMul : 1;
  const cap = spec.capsPerAcre[nutrient] * acres * mul;
  const expected = pace == null ? null : pace * cap;
  return { applied, expected, cap, left: cap - applied, inTank: null };
}

export function formatBudget(n: number | null): string {
  if (n == null || !Number.isFinite(n)) return "–";
  const rounded = Math.round((n + Number.EPSILON) * 10) / 10;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
}

/** Planted vines in these cells × cell area. The headland lane and a typed acreage are not in this. */
export function regionAcres(doc: FieldDoc, keys: Iterable<string>): number {
  return countCells(doc, keys).vines * cellAcres(doc.vineFt, doc.rowFt);
}

/**
 * True when any active varietal has mapped field spaces but zero planted vines.
 * In that case the whole field is split by mapped spaces so a drawn area never reads 0 ac.
 * Otherwise shares stay on planted vines (bit-identical to the prior rule).
 */
function spaceSplitForZeroVines(doc: FieldDoc): boolean {
  for (const item of activeVarietals(doc)) {
    const keys = assignedKeys(doc, doc.varietalIds, item.id);
    if (keys.length === 0) continue;
    const count = countCells(doc, keys);
    if (count.spaces > 0 && count.vines === 0) return true;
  }
  return false;
}

/**
 * Water's acre figure. The field label, or a varietal's planted-vine share of that label.
 * Not plan acres. A typed acreage and the headland lane stay in this number.
 * Falls back to mapped field spaces only when a receiving varietal has cells but 0 vines.
 */
export function labelShareAcres(doc: FieldDoc, scopeId: string): number {
  const shown = displayAcres(doc).acres;
  if (!scopeId || scopeId === "field") return shown;
  const field = countCells(doc);
  const keys: string[] = [];
  for (let r = 1; r <= doc.rows; r += 1) {
    for (let v = 1; v <= doc.vinesPerRow; v += 1) {
      const index = cellIndex(doc.vinesPerRow, r, v);
      if ((doc.varietalIds[index] ?? "") !== scopeId) continue;
      if (!isFieldSpace(doc, r, v)) continue;
      keys.push(cellKey(r, v));
    }
  }
  const count = countCells(doc, keys);
  if (spaceSplitForZeroVines(doc)) {
    if (!(field.spaces > 0)) return 0;
    return (count.spaces / field.spaces) * shown;
  }
  // Planted-vine path — exact prior operation order for bit-identical results.
  if (!(field.vines > 0)) return 0;
  return (count.vines / field.vines) * shown;
}

export type MapBudgetGroup = {
  id: string;
  name: string;
  kind: "varietal" | "group";
  color: string;
  acres: number;
  vines: number;
};

function assignedKeys(doc: FieldDoc, ids: readonly string[], id: string): string[] {
  const keys: string[] = [];
  for (let r = 1; r <= doc.rows; r += 1) {
    for (let v = 1; v <= doc.vinesPerRow; v += 1) {
      const index = cellIndex(doc.vinesPerRow, r, v);
      if ((ids[index] ?? "") !== id) continue;
      if (!isFieldSpace(doc, r, v)) continue;
      keys.push(cellKey(r, v));
    }
  }
  return keys;
}

/** Varietal regions, then valves saved with Group. Empty assignments are skipped. */
export function mapBudgetGroups(doc: FieldDoc): MapBudgetGroup[] {
  const out: MapBudgetGroup[] = [];
  const push = (kind: "varietal" | "group", id: string, name: string, color: string, ids: readonly string[]) => {
    const keys = assignedKeys(doc, ids, id);
    if (keys.length === 0) return;
    const fieldCount = countCells(doc);
    const count = countCells(doc, keys);
    const vines = count.vines;
    const shown = displayAcres(doc).acres;
    // Same rule as labelShareAcres: planted vines by default; spaces when any varietal has 0 vines.
    const acres = spaceSplitForZeroVines(doc)
      ? (fieldCount.spaces > 0 ? (count.spaces / fieldCount.spaces) * shown : 0)
      : (fieldCount.vines > 0 ? (vines / fieldCount.vines) * shown : 0);
    out.push({
      id: `${kind}:${id}`,
      name: name.trim() || (kind === "varietal" ? "Varietal" : "Group"),
      kind,
      color,
      acres,
      vines,
    });
  };
  for (const item of activeVarietals(doc)) push("varietal", item.id, item.name, item.color, doc.varietalIds);
  for (const item of activeValves(doc)) push("group", item.id, item.name, item.color, doc.valveIds);
  return out;
}

/* ONE_RAIL B3: one budget across routes (Section 3, C1-C11). Jordin approved 2026-11-01. */

/** One constant for g to lb everywhere in the shared budget (C7). */
export const G_PER_LB = 453.6;

/** Cited all-route caps, lb per acre per year: N CAP1 60 (CORE L869), B CAP6 1 (CORE L979). Others have no cap ("-"). */
export const SHARED_CAPS: Partial<Record<Nutrient, number>> = { N: 60, B: 1 };

/** CAP1 foliar N sub-limit, lb per acre per season: default 5, range 0-10 (CORE L936-940). */
export const FOLIAR_N_LIMIT = { fallback: 5, min: 0, max: 10 };

/** Foliar P, K, Ca, Mg get no Suggested amount and no behind-pace prompt (C9). */
export const NO_FOLIAR_SUGGEST: readonly Nutrient[] = ["P", "K", "Ca", "Mg"];

/**
 * G-SEASON (DESIGN): the season is the calendar year; south of the equator it runs
 * July 1 to June 30 and is named by its start year (Appendix B SH note, Gauge note 2).
 */
export function seasonOf(date: string, lat: number | null | undefined): number {
  const year = Number(date.slice(0, 4));
  if (typeof lat === "number" && lat < 0) return Number(date.slice(5, 7)) >= 7 ? year : year - 1;
  return year;
}

/** Plan season stored on a send. A send with no stored season still reads as its calendar year. */
export function readPlanSeason(value: unknown): number | undefined {
  if (typeof value === "number" && Number.isInteger(value) && value >= 1900 && value <= 2200) return value;
  return undefined;
}

export function sendSeason(row: { date?: string | null; planSeason?: number | null }, lat: number | null | undefined): number {
  const stored = readPlanSeason(row.planSeason);
  if (stored != null) return stored;
  return seasonOf(row.date ?? "", lat);
}

export type SharedRow = {
  nutrient: Nutrient;
  soilLb: number;
  foliarLb: number;
  /** soil lb + foliar g / 453.6, every route 1:1 (C5, C8). */
  applied: number;
  /** pace × min(E, C), or pace × E when there is no cap (C4). null when pace or E is NOT FOUND. */
  expected: number | null;
  /** null shows "-" (C3, C11). */
  cap: number | null;
  /** max(0, C − Applied − planned), and for B the M5 three-term minimum. null when there is no cap. */
  left: number | null;
  /** Left is 0: no more of this nutrient by any route this season (CORE L936-938). */
  hold: boolean;
};

/** One shared row for one varietal (C1-C7). capMul is the caller's min(plant, soil) band factor (C3). */
export function sharedRow(input: {
  nutrient: Nutrient;
  pace: number | null;
  annual: number | null;
  acres: number;
  capMul?: number;
  soilLb: number;
  foliarG: number;
  plannedLb?: number;
  windowLeft?: number | null;
}): SharedRow {
  const mul = input.capMul != null && Number.isFinite(input.capMul) && input.capMul >= 0 ? input.capMul : 1;
  const perAcre = SHARED_CAPS[input.nutrient];
  const cap = perAcre == null ? null : perAcre * input.acres * mul;
  const foliarLb = input.foliarG / G_PER_LB;
  const applied = input.soilLb + foliarLb;
  const expected = input.pace == null || input.annual == null ? null : input.pace * (cap == null ? input.annual : Math.min(input.annual, cap));
  let left = cap == null ? null : Math.max(0, cap - applied - (input.plannedLb ?? 0));
  if (left != null && input.windowLeft != null) left = Math.max(0, Math.min(left, input.windowLeft));
  return { nutrient: input.nutrient, soilLb: input.soilLb, foliarLb, applied, expected, cap, left, hold: left === 0 };
}

/** U8 line under a row. */
export function allRoutesText(row: SharedRow, acres: number): string {
  const base = `All routes this season: soil ${formatBudget(row.soilLb)} + foliar ${formatBudget(row.foliarLb)} = ${formatBudget(row.applied)}`;
  if (row.cap == null || !(acres > 0)) return `${base} lb ${row.nutrient}`;
  return `${base} of ${formatBudget(row.cap / acres)} lb ${row.nutrient}/ac`;
}

/**
 * Room for one route today (C7a, G0). Pace never limits it. A closed route gets 0 and
 * never borrows the other route's room. null = no shared cap; only route gates bind.
 */
export function routeRoom(row: SharedRow, open: boolean): number | null {
  if (!open) return 0;
  return row.left;
}

/** M8: a pass fits only if it is within Foliar Left and shared Left. Exact compare; blocked, never trimmed. */
export function passFits(passLbPerAcre: number, acres: number, foliarLeft: number, sharedLeft: number | null): boolean {
  const need = Math.round(passLbPerAcre * acres * 1e9);
  return need <= Math.round(foliarLeft * 1e9) && (sharedLeft == null || need <= Math.round(sharedLeft * 1e9));
}

/** Foliar N Left: the sub-limit less foliar N so far, never above shared Left. 0 at HOLD (M9: no meter without the clamp). */
export function foliarNLeft(row: SharedRow, acres: number, limitPerAcre = FOLIAR_N_LIMIT.fallback): number {
  const limit = Math.min(FOLIAR_N_LIMIT.max, Math.max(FOLIAR_N_LIMIT.min, limitPerAcre)) * acres;
  return Math.max(0, Math.min(limit - row.foliarLb, row.left ?? 0));
}

/**
 * M4/M5 B windows: room under every 366-day (1.0 lb/ac) and 730-day (2.0 lb/ac)
 * window that holds date D, from dated B amounts in lb (CORE L138-140, L1003-1010).
 */
export function boronWindowLeft(entries: readonly { date: string; lb: number }[], date: string, acres: number): number {
  const day = (iso: string) => Math.round(Date.parse(`${iso.slice(0, 10)}T00:00:00Z`) / 86400000);
  const d = day(date);
  const sum = (end: number, span: number) => entries.reduce((total, row) => {
    const at = day(row.date);
    return at <= end && at >= end - (span - 1) ? total + row.lb : total;
  }, 0);
  let room = Infinity;
  const ends = [d, ...entries.map((row) => day(row.date)).filter((at) => at > d)];
  for (const end of ends) {
    if (end - d <= 365) room = Math.min(room, 1.0 * acres - sum(end, 366));
    if (end - d <= 729) room = Math.min(room, 2.0 * acres - sum(end, 730));
  }
  return Math.max(0, room);
}

/**
 * Applied for one varietal this season, by route (C5, Section 9a). A whole-field entry
 * (empty varietalId) is split by acre share, so the field total is not double counted.
 */
export function sharedApplied(doc: FieldDoc, varietalId: string, nutrient: Nutrient, season: number): { soilLb: number; foliarG: number; boron: { date: string; lb: number }[] } {
  const groups = mapBudgetGroups(doc);
  const acresOf = (id: string) => groups.find((group) => group.id === `varietal:${id}`)?.acres ?? 0;
  const total = activeVarietals(doc).reduce((sum, item) => sum + acresOf(item.id), 0);
  const share = total > 0 ? acresOf(varietalId) / total : 0;
  const weight = (id: string) => (id === varietalId ? 1 : id ? 0 : share);
  let soilLb = 0;
  let foliarG = 0;
  const boron: { date: string; lb: number }[] = [];
  for (const row of doc.fertilizers) {
    const w = weight(row.varietalId);
    const amount = (row.nutrients?.[nutrient] ?? 0) * w;
    if (nutrient === "B" && amount > 0) boron.push({ date: row.date, lb: amount });
    if (sendSeason(row, doc.lat) === season) soilLb += amount;
  }
  for (const spray of doc.sprays) {
    const w = weight(spray.varietalId);
    const amount = (spray.nutrients?.[nutrient] ?? 0) * w;
    if (nutrient === "B" && amount > 0) boron.push({ date: spray.date, lb: amount / G_PER_LB });
    if (sendSeason(spray, doc.lat) === season) foliarG += amount;
  }
  return { soilLb, foliarG, boron };
}
