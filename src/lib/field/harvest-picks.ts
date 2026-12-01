import { seasonOf } from "./budget.ts";
import type { FieldDoc, HarvestRecord } from "./types.ts";

/** One pick per scope and date. Scope is a varietal id, or "" for Whole field. At most 52 characters. */
export function pickId(scope: string, date: string): string {
  return `pick:${scope || "field"}:${date}`;
}

/** The pick saved for this exact scope and date, if any. */
export function pickOn(doc: FieldDoc, scope: string, date: string): HarvestRecord | undefined {
  return doc.harvests.find((row) => (row.varietalId || "") === scope && row.date === date);
}

/**
 * Season tons for a scope: Data's yield rule (nutrient balance, "removed by harvest").
 * "field" is the varietal sum when any varietal pick exists, otherwise the whole-field sum. "" is null.
 * Moved here unchanged from the Data nutrient-balance view so Node can load it.
 */
export function seasonTons(doc: FieldDoc, scope: string, season: number): number | null {
  if (scope === "") return null;
  let varietalSum = 0;
  let hasVarietal = false;
  let fieldSum = 0;
  let hasField = false;
  let scopeSum = 0;
  let hasScope = false;
  for (const row of doc.harvests) {
    if (!row.date || seasonOf(row.date, doc.lat) !== season || !(row.tons >= 0) || !Number.isFinite(row.tons)) continue;
    if (scope !== "field") {
      if (row.varietalId !== scope) continue;
      scopeSum += row.tons;
      hasScope = true;
    } else if (row.varietalId) {
      varietalSum += row.tons;
      hasVarietal = true;
    } else {
      fieldSum += row.tons;
      hasField = true;
    }
  }
  if (scope === "field") return hasVarietal ? varietalSum : hasField ? fieldSum : null;
  return hasScope ? scopeSum : null;
}

/** The season's picks for a scope, oldest first. "field" follows seasonTons: varietal picks if any, else whole-field picks. */
export function seasonPicks(doc: FieldDoc, scope: string, season: number): HarvestRecord[] {
  const inSeason = doc.harvests.filter((row) => !!row.date && seasonOf(row.date, doc.lat) === season);
  if (scope !== "field" && scope !== "") return inSeason.filter((row) => row.varietalId === scope).sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  const varietal = inSeason.filter((row) => !!row.varietalId);
  const rows = varietal.length ? varietal : inSeason.filter((row) => !row.varietalId);
  return rows.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}
