import { seasonOf } from "./budget.ts";
import { laborCategory } from "./labor.ts";
import type { FieldDoc, LaborEntry, ScoutLog } from "./types.ts";
import { effectiveAge, isBaby, plantedYoungCells } from "./baby-block.ts";

/** Seasons 1 and 2 are young. Season 3 on is mature. */
export const YOUNG_THROUGH = 2;

/** Shown on tap when Water share is locked. Not an invented rate. */
export const YOUNG_SHARE_SOURCE = "UCCE Sonoma: young vines get 100%. Deficit may kill young vines.";

/** season − plantedSeason + 1. Year planted is the planted season. */
export function seasonAge(plantedSeason: number, season: number): number {
  return season - plantedSeason + 1;
}

export function isYoungSeason(age: number): boolean {
  return age >= 1 && age <= YOUNG_THROUGH;
}

/** Dim note under Year planted. Season 1 and 2 add " · young". */
export function ageLine(age: number): string {
  return isYoungSeason(age) ? `Season ${age} · young` : `Season ${age}`;
}

export function varietalAge(doc: FieldDoc, varietalId: string, season: number): number | null {
  const varietal = doc.varietals.find((item) => item.id === varietalId && !item.deletedAt);
  if (!varietal || varietal.yearPlanted == null) return null;
  return seasonAge(varietal.yearPlanted, season);
}

/** True when the block's effective age is baby year 1 or 2. A stored share is not rewritten. */
export function varietalYoung(doc: FieldDoc, varietalId: string, season: number): boolean {
  const varietal = doc.varietals.find((item) => item.id === varietalId && !item.deletedAt);
  if (!varietal) return false;
  return isBaby(effectiveAge(varietal, season));
}

/**
 * Share the water engine uses. Young vines are 100. The stored percent is not rewritten.
 * A mature varietal with no share stays null (not set).
 */
export function waterSharePctFor(stored: number | null | undefined, young: boolean): number | null {
  if (young) return 100;
  return typeof stored === "number" && Number.isFinite(stored) ? stored : null;
}

export function varietalWaterShare(doc: FieldDoc, varietalId: string, season: number): number | null {
  const varietal = doc.varietals.find((item) => item.id === varietalId && !item.deletedAt);
  if (!varietal) return null;
  return waterSharePctFor(varietal.waterSharePct, varietalYoung(doc, varietalId, season));
}

function plantDate(doc: FieldDoc, issueId: string): string | null {
  let date: string | null = null;
  for (const entry of doc.labor) {
    if (!isPlantLink(entry, issueId, doc)) continue;
    if (!date || entry.date < date) date = entry.date;
  }
  return date;
}

function isPlantLink(entry: LaborEntry, issueId: string, doc: FieldDoc): boolean {
  if (entry.deletedAt) return false;
  if (entry.issueId !== issueId) return false;
  return laborCategory(entry, doc.projects) === "plant";
}

function replantCells(log: ScoutLog): { r: number; v: number }[] {
  if (!Array.isArray(log.cells)) return [];
  const out: { r: number; v: number }[] = [];
  const seen = new Set<string>();
  for (const cell of log.cells) {
    if (!cell || !Number.isInteger(cell.r) || !Number.isInteger(cell.v)) continue;
    const key = `${cell.r}:${cell.v}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ r: cell.r, v: cell.v });
  }
  return out;
}

/**
 * Cells on replant issues completed through a Labor plant entry.
 * The plant date is that entry's date. A done issue with no plant entry is not young.
 * Read only. Does not rewrite the issue, the stage, or the map.
 */
export function youngCells(doc: FieldDoc, season: number): { r: number; v: number }[] {
  const planted = new Map<string, { season: number; cell: { r: number; v: number } }>();
  for (const log of doc.scouts ?? []) {
    if (log.kind !== "replant" || log.replant !== "done") continue;
    const date = plantDate(doc, log.id);
    if (!date) continue;
    const plantedSeason = seasonOf(date, doc.lat);
    for (const cell of replantCells(log)) {
      const key = `${cell.r}:${cell.v}`;
      const prev = planted.get(key);
      if (!prev || plantedSeason > prev.season) planted.set(key, { season: plantedSeason, cell });
    }
  }
  const out: { r: number; v: number }[] = [];
  const seen = new Set<string>();
  for (const item of planted.values()) {
    if (!isYoungSeason(seasonAge(item.season, season))) continue;
    const key = `${item.cell.r}:${item.cell.v}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(item.cell);
  }
  for (const cell of plantedYoungCells(doc, season)) {
    const key = `${cell.r}:${cell.v}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(cell);
  }
  return out;
}
