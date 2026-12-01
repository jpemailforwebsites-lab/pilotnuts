/**
 * One applied reader. Plan, Apply, and Data display this. They do not keep a second one.
 * Soil amounts are elemental pounds. Foliar amounts are elemental grams.
 * A stored share is used as written. A whole-field record with no share is estimated from today's acres.
 */
import { sendSeason, type Nutrient } from "./budget.ts";
import { creditOf, formatPlanLb, formatShownNumber, foliarBoronLb, planBasisLine, planLeft, PLAN_NUTRIENTS, scopeSummary, seasonTable, scopedNutrient } from "./season-plan.ts";
import type { FieldDoc, NutrientShare, NutrientVector } from "./types.ts";

export type AppliedRead = { amount: number; unknown: boolean };

type LedgerRow = {
  id: string;
  date: string;
  varietalId: string;
  allocations?: NutrientShare[];
  nutrients?: NutrientVector;
  eventId?: string;
  sentAcres?: number;
  lbNPerAcre?: number;
  planSeason?: number;
  bottleId?: string;
  product?: string;
};

function rowsOf(doc: FieldDoc, kind: "soil" | "foliar"): LedgerRow[] {
  if (kind === "soil") {
    return doc.fertilizers.map((row) => ({
      id: row.id,
      date: row.date,
      varietalId: row.varietalId,
      allocations: row.allocations,
      nutrients: row.nutrients,
      eventId: row.eventId,
      sentAcres: row.sentAcres,
      lbNPerAcre: row.lbNPerAcre,
      planSeason: row.planSeason,
      bottleId: row.bottleId,
      product: row.product,
    }));
  }
  return doc.sprays.map((row) => ({
    id: row.id,
    date: row.date,
    varietalId: row.varietalId,
    allocations: row.allocations,
    nutrients: row.nutrients,
    eventId: row.eventId,
    sentAcres: row.sentAcres,
    planSeason: row.planSeason,
    bottleId: row.bottleId,
    product: row.product,
  }));
}

/** Acres written on the send, or acres implied by soil N lb ÷ lb N/ac. */
function storedAcres(row: LedgerRow): number | null {
  if (row.sentAcres != null && row.sentAcres > 0) return row.sentAcres;
  const nitrogen = row.nutrients?.N ?? 0;
  if (row.lbNPerAcre != null && row.lbNPerAcre > 0 && nitrogen > 0) return nitrogen / row.lbNPerAcre;
  return null;
}

/** Per-acre Applied. A stored send acres, or acres implied by lb N/ac, keeps the rate from that day. */
export function appliedAcreRate(doc: FieldDoc, kind: "soil" | "foliar", scopeId: string, nutrient: Nutrient, season: number): { rate: number | null; unknown: boolean } {
  if (nutrient === "Fe") return { rate: 0, unknown: false };
  const current = scopeSummary(doc, scopeId).acres;
  const rows = rowsOf(doc, kind).map((row) => ({ ...row, route: kind }));
  let rate = 0;
  let any = false;
  let unknown = false;
  const seen = new Set<string>();
  const seenEvents = new Set<string>();
  for (const row of rows) {
    if (!row.id || seen.has(row.id)) continue;
    seen.add(row.id);
    if (!row.date || sendSeason(row, doc.lat) !== season) continue;
    const credit = creditOf(doc, row, scopeId, rows);
    if (!row.nutrients) {
      if (credit.factor > 0) unknown = true;
      continue;
    }
    // A whole-field send spreads over the field acres, same lb/ac on every scope.
    if (!row.varietalId) {
      const full = row.nutrients[nutrient] ?? 0;
      const fieldAcres = scopeSummary(doc, "field").acres;
      if (full > 0 && Number.isFinite(fieldAcres) && fieldAcres > 0) {
        rate += full / fieldAcres;
        any = true;
        continue;
      }
    }
    // Per-varietal logs from a whole-field send: use that log's rate once so the field matches.
    if (scopeId === "field" && row.varietalId) {
      const eventKey = `${row.eventId || row.id}|${row.bottleId || row.product || ""}|${nutrient}`;
      if (seenEvents.has(eventKey)) continue;
      const productKey = row.bottleId || row.product || "";
      const siblings = !!row.eventId && rows.some((other) =>
        other.id !== row.id &&
        !!other.varietalId &&
        other.eventId === row.eventId &&
        (other.bottleId || other.product || "") === productKey
      );
      if (siblings) {
        const sent = storedAcres(row);
        const piece = row.nutrients[nutrient] ?? 0;
        if (piece > 0 && sent != null && sent > 0) {
          seenEvents.add(eventKey);
          rate += piece / sent;
          any = true;
          continue;
        }
        if (nutrient === "N" && row.lbNPerAcre != null && row.lbNPerAcre > 0) {
          seenEvents.add(eventKey);
          rate += row.lbNPerAcre;
          any = true;
          continue;
        }
      }
    }
    const mass = credit.factor > 0 ? scopedNutrient(row, scopeId, nutrient, credit.factor) : 0;
    if (mass > 0) {
      const denom = sendDenom(row, scopeId, credit.factor, Number.isFinite(current) ? current : 0);
      if (denom != null && denom > 0) {
        rate += mass / denom;
        any = true;
      } else unknown = true;
      continue;
    }
    // No acres left to split a whole-field send. The rate it was sent at still shows.
    if (!(credit.factor > 0) && !row.varietalId && !(Number.isFinite(current) && current > 0)) {
      const full = row.nutrients[nutrient] ?? 0;
      const record = storedAcres(row);
      if (full > 0 && record != null && record > 0) {
        rate += full / record;
        any = true;
      }
    }
  }
  if (kind === "soil" && nutrient === "B") {
    const extra = foliarBoronLb(doc, scopeId, season);
    const acres = Number.isFinite(current) && current > 0 ? current : 0;
    if (extra > 0 && acres > 0) {
      rate += extra / acres;
      any = true;
    }
  }
  return { rate: any ? rate : unknown ? null : 0, unknown };
}

function sendDenom(
  row: LedgerRow & { route: "soil" | "foliar" },
  scopeId: string,
  factor: number,
  currentAcres: number,
): number | null {
  const recordAcres = storedAcres(row);
  if (!row.varietalId) {
    if (recordAcres != null && recordAcres > 0) return scopeId === "field" ? recordAcres : recordAcres * factor;
    return currentAcres > 0 ? currentAcres : null;
  }
  if (scopeId === row.varietalId && recordAcres != null && recordAcres > 0) return recordAcres;
  const shareAcres = row.allocations?.find((item) => item.varietalId === scopeId)?.acres;
  if (shareAcres != null && shareAcres > 0) return shareAcres;
  return currentAcres > 0 ? currentAcres : null;
}

export function seasonScopeFigures(
  doc: FieldDoc,
  kind: "soil" | "foliar",
  scopeId: string,
  season: number,
  plannedTotal: number | null,
  plannedRate: number | null,
  nutrient: Nutrient,
): { planned: number | null; applied: number | null; left: number | null; over: number | null } {
  const acres = scopeSummary(doc, scopeId).acres;
  const current = Number.isFinite(acres) && acres > 0 ? acres : 0;
  const planned = kind !== "soil"
    ? null
    : current > 0
      ? (plannedTotal == null ? null : plannedTotal / current)
      : plannedRate;
  const applied = appliedAcreRate(doc, kind, scopeId, nutrient, season).rate;
  if (planned == null || applied == null) return { planned, applied, left: null, over: null };
  const remain = planLeft(planned, applied);
  return { planned, applied, left: remain.left, over: remain.over };
}
export function appliedRead(doc: FieldDoc, kind: "soil" | "foliar", scopeId: string, nutrient: Nutrient, season: number): AppliedRead {
  let amount = 0;
  let unknown = false;
  const seen = new Set<string>();
  const rows = rowsOf(doc, kind).map((row) => ({ ...row, route: kind }));
  for (const row of rows) {
    if (!row.id || seen.has(row.id)) continue;
    seen.add(row.id);
    if (!row.date || sendSeason(row, doc.lat) !== season) continue;
    const credit = creditOf(doc, row, scopeId, rows);
    if (!(credit.factor > 0)) continue;
    const vector = row.nutrients;
    if (!vector) {
      unknown = true;
      continue;
    }
    const raw = scopedNutrient(row, scopeId, nutrient, credit.factor);
    if (!(raw > 0)) continue;
    amount += raw;
  }
  return { amount, unknown };
}

/** Whole field, or the sum of the varietals on screen. A missing nutrient amount makes that read unknown. */
export function appliedReadScope(
  doc: FieldDoc,
  kind: "soil" | "foliar",
  scope: "field" | readonly string[],
  nutrient: Nutrient,
  season: number,
): AppliedRead {
  if (scope === "field") return appliedRead(doc, kind, "field", nutrient, season);
  if (scope.length === 0) return { amount: 0, unknown: false };
  let amount = 0;
  let unknown = false;
  for (const id of scope) {
    const read = appliedRead(doc, kind, id, nutrient, season);
    amount += read.amount;
    if (read.unknown) unknown = true;
  }
  return { amount, unknown };
}

/** Soil pounds. Grams use formatShownNumber so 0.004 never prints as 0.0. */
export function formatLedgerAmount(n: number | null | undefined): string {
  if (n == null || !Number.isFinite(n)) return "–";
  const abs = Math.abs(n);
  if (abs < 5e-7) return "0";
  if (abs < 1) {
    const rounded = Math.round((n + Number.EPSILON) * 100) / 100;
    return rounded.toFixed(2).replace(/0$/, "").replace(/\.$/, "");
  }
  const rounded = Math.round((n + Number.EPSILON) * 10) / 10;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
}

/** One mass formatter. Soil is pounds. Foliar is grams. Null is an em dash. */
export function formatMass(n: number | null | undefined, unit: "lb" | "g"): string {
  if (n == null || !Number.isFinite(n)) return "—";
  return unit === "g" ? formatShownNumber(n) : formatPlanLb(n);
}

/**
 * Per acre from the season totals. Left is Planned − Applied, then divided.
 * An over-apply stays an over. A real 0 stays 0. Null planned stays null.
 */
export function acreFigures(plannedTotal: number | null, appliedTotal: number, acres: number): {
  planned: number | null;
  applied: number | null;
  left: number | null;
  over: number | null;
} {
  if (!(acres > 0) || !Number.isFinite(appliedTotal)) return { planned: null, applied: null, left: null, over: null };
  const remain = planLeft(plannedTotal, appliedTotal);
  return {
    planned: plannedTotal == null ? null : plannedTotal / acres,
    applied: appliedTotal / acres,
    left: remain.left == null ? null : remain.left / acres,
    over: remain.over == null ? null : remain.over / acres,
  };
}

export type AcreLine = {
  nutrient: Nutrient;
  planned: number | null;
  applied: number | null;
  left: number | null;
  over: number | null;
  plannedTotal: number | null;
  appliedTotal: number;
  acres: number;
  uncertain: boolean;
  basis: string;
  /** Single varietal whose soil N is held at 0. Over still uses that shown Planned. */
  held: boolean;
  /** Any vigor hold on this nutrient, including the whole-field drop. */
  hold: boolean;
  was: number | null;
};

function scopeIds(scope: string | readonly string[]): string[] {
  return typeof scope === "string" ? [scope] : [...scope];
}

function perAcreFigures(
  doc: FieldDoc,
  kind: "soil" | "foliar",
  tables: { id: string; acres: number; rows: ReturnType<typeof seasonTable> }[],
  season: number,
  nutrient: Nutrient,
): { planned: number | null; applied: number | null; left: number | null; over: number | null } {
  const one = (table: (typeof tables)[number]) => {
    const row = table.rows.find((item) => item.nutrient === nutrient);
    const plannedTotal = kind === "soil" ? (row?.plannedLb ?? null) : null;
    const plannedRate = kind !== "soil" || !row ? null : row.nHold?.recordId ? 0 : row.plan.lbPerAc;
    return seasonScopeFigures(doc, kind, table.id, season, plannedTotal, plannedRate, nutrient);
  };
  if (tables.length === 1) return one(tables[0]!);
  let plannedNum = 0;
  let plannedDen = 0;
  let plannedMissing = kind !== "soil";
  let appliedNum = 0;
  let appliedDen = 0;
  let appliedMissing = false;
  let zeroPlanned: number | null = null;
  let zeroApplied: number | null = null;
  for (const table of tables) {
    const fig = one(table);
    if (kind === "soil") {
      if (fig.planned == null) plannedMissing = true;
      else if (table.acres > 0) {
        plannedNum += fig.planned * table.acres;
        plannedDen += table.acres;
      } else if (zeroPlanned == null) zeroPlanned = fig.planned;
    }
    if (fig.applied == null) appliedMissing = true;
    else if (table.acres > 0) {
      appliedNum += fig.applied * table.acres;
      appliedDen += table.acres;
    } else if (zeroApplied == null) zeroApplied = fig.applied;
  }
  const planned = kind !== "soil" || plannedMissing ? null : plannedDen > 0 ? plannedNum / plannedDen : zeroPlanned;
  const applied = appliedMissing && appliedDen === 0 ? null : appliedDen > 0 ? appliedNum / appliedDen : zeroApplied;
  if (planned == null || applied == null) return { planned, applied, left: null, over: null };
  const remain = planLeft(planned, applied);
  return { planned, applied, left: remain.left, over: remain.over };
}

/** Planned from seasonTable, Applied from the ledger, both as per-acre rates. */
export function seasonAcreLines(
  doc: FieldDoc,
  kind: "soil" | "foliar",
  scope: string | readonly string[],
  season: number,
): AcreLine[] {
  const ids = scopeIds(scope);
  const tables = ids.map((id) => {
    const acres = scopeSummary(doc, id).acres;
    return { id, acres: Number.isFinite(acres) && acres > 0 ? acres : 0, rows: seasonTable(doc, id, season) };
  });
  const acres = tables.reduce((sum, table) => sum + table.acres, 0);
  return PLAN_NUTRIENTS.map((nutrient) => {
    let plannedTotal: number | null = kind === "soil" ? 0 : null;
    let unset = kind !== "soil";
    let hold = false;
    let held = false;
    let was: number | null = null;
    const bases: string[] = [];
    for (const table of tables) {
      const row = table.rows.find((item) => item.nutrient === nutrient);
      if (!row) continue;
      bases.push(planBasisLine(row, kind, table.acres));
      if (row.nHold) hold = true;
      if (kind !== "soil") continue;
      if (row.plannedLb == null) unset = true;
      else plannedTotal = (plannedTotal ?? 0) + row.plannedLb;
      if (tables.length === 1 && row.nHold?.recordId) {
        held = true;
        was = table.acres > 0 && row.nHold.wasLb != null ? row.nHold.wasLb / table.acres : null;
      }
    }
    if (unset) plannedTotal = null;
    const read = typeof scope === "string"
      ? appliedRead(doc, kind, scope, nutrient, season)
      : appliedReadScope(doc, kind, scope, nutrient, season);
    const figures = perAcreFigures(doc, kind, tables, season, nutrient);
    const phrases = [...new Set(bases.map((item) => item.trim()).filter(Boolean))];
    return {
      nutrient,
      planned: figures.planned,
      applied: figures.applied,
      left: figures.left,
      over: figures.over,
      plannedTotal,
      appliedTotal: read.amount,
      acres,
      uncertain: read.unknown,
      basis: phrases.length === 0 ? "" : phrases.length === 1 ? phrases[0]! : "Mixed",
      held,
      hold,
      was,
    };
  });
}

export type BottleDraw = { id: string; date: string; title: string; meta: string; delta: string };

/** Sends that named this bottle. Same records as Applied, not a separate stock story. */
export function drawsForBottle(fields: readonly FieldDoc[], bottleId: string): BottleDraw[] {
  const out: BottleDraw[] = [];
  const seen = new Set<string>();
  for (const field of fields) {
    const sprays = field.sprays.map((row) => ({ row, route: "Foliar" as const }));
    const ferts = field.fertilizers.map((row) => ({ row, route: "Soil" as const }));
    for (const item of [...ferts, ...sprays]) {
      if (item.row.bottleId !== bottleId || !item.row.id || seen.has(item.row.id)) continue;
      seen.add(item.row.id);
      const containers = item.row.containers ?? 0;
      out.push({
        id: item.row.id,
        date: item.row.date,
        title: item.row.product || "Send",
        meta: `${item.route === "Foliar" ? "Foliar" : /fertig/i.test(item.row.method ?? "") ? "Fertigation" : /broadcast/i.test(item.row.method ?? "") ? "Broadcast" : "Soil"} · ${field.name || "Field"}${item.row.note ? ` · ${item.row.note}` : ""}`,
        delta: containers > 0 ? `−${formatLedgerAmount(containers)} drawn` : "—",
      });
    }
  }
  return out.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : a.title.localeCompare(b.title)));
}
