/**
 * Read-only harvest sheet for Data. Totals match the yield chip's season read.
 * No rates, caps, or a second harvest store.
 */
import { seasonOf } from "./budget.ts";
import { activeVarietals } from "./doc.ts";
import { seasonTons } from "./harvest-picks.ts";
import type { FieldDoc, HarvestRecord } from "./types.ts";
import { formatDay } from "./units.ts";

export type HarvestPick = {
  id: string;
  date: string;
  dateLabel: string;
  tons: string;
  brix: string;
  note: string;
};

export type HarvestGroup = {
  id: string;
  name: string;
  color: string;
  picks: HarvestPick[];
};

export type HarvestView = {
  season: number;
  nextSeason: number;
  groups: HarvestGroup[];
  /** Whole-field tons, the value next season's Yield chip reads. "—" when nothing was picked. */
  total: string;
  carry: string;
};

/**
 * Varietal-first (FX-11), the same rule as dosing and snapshots: at Whole field, varietal picks add up when any exist,
 * otherwise Whole field picks count. A varietal is its own picks. This is seasonTons; there is no second copy.
 */
export function carriedTons(doc: FieldDoc, scopeId: string, season: number): number | null {
  return seasonTons(doc, scopeId, season);
}

/** The footer's tons digits: two decimals, trailing zeros dropped (0.964 -> "0.96", 2.1 -> "2.1"). */
export function carryNumber(tons: number): string {
  const rounded = Math.round((tons + Number.EPSILON) * 100) / 100;
  return Math.abs(rounded) < 5e-7 ? "0" : rounded.toFixed(2).replace(/\.?0+$/, "");
}

export function carryText(tons: number): string {
  return `${carryNumber(tons)} t`;
}

/** FX-11: sheet rows use the footer's digits. The Tons column has no unit. */
function tonsCell(tons: number): string {
  return carryNumber(tons);
}

export function brixLabel(tenths: number | null | undefined): string {
  if (tenths == null || !Number.isInteger(tenths)) return "—";
  return (tenths / 10).toFixed(1);
}

function pickOf(record: HarvestRecord): HarvestPick {
  return {
    id: record.id,
    date: record.date,
    dateLabel: formatDay(record.date),
    tons: tonsCell(record.tons),
    brix: brixLabel(record.brixTenths),
    note: record.note?.trim() || "—",
  };
}

export function harvestView(doc: FieldDoc, scopeId: string, season: number): HarvestView {
  const scope = scopeId || "field";
  const rows = doc.harvests
    .filter((row) => row.date && seasonOf(row.date, doc.lat) === season)
    .filter((row) => scope === "field" || row.varietalId === scope)
    .slice()
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.id < b.id ? -1 : 1));
  const varietals = activeVarietals(doc);
  const order = new Map<string, number>();
  varietals.forEach((item, index) => order.set(item.id, index));
  const ids = [...new Set(rows.map((row) => row.varietalId || ""))];
  ids.sort((a, b) => {
    if (!a) return -1;
    if (!b) return 1;
    return (order.get(a) ?? 999) - (order.get(b) ?? 999) || a.localeCompare(b);
  });
  const groups: HarvestGroup[] = ids.map((id) => {
    const varietal = id ? varietals.find((item) => item.id === id) : null;
    return {
      id: id || "field",
      name: id ? varietal?.name || "Varietal" : "Whole field",
      color: id ? varietal?.color || "#9caf88" : "#e0b84c",
      picks: rows.filter((row) => (row.varietalId || "") === id).map(pickOf),
    };
  });
  const total = carriedTons(doc, "field", season);
  return {
    season,
    nextSeason: season + 1,
    groups,
    total: total == null ? "—" : carryText(total),
    carry: `Carries to ${season + 1} Plan`,
  };
}
