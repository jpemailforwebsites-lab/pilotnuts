import { seasonMarks, viewSeason } from "./phenology.ts";
import { seasonOf } from "./budget.ts";
import type { StageRecord } from "./stage-log.ts";
import type { FieldDoc } from "./types.ts";

function validSeason(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 1900 && value <= 2200;
}

/**
 * The field's current season: the highest season among this field's live mature
 * stage records and its saved season marks. Falls back to viewSeason when neither exists.
 * Not the Plan/Data season chip.
 */
export function currentFieldSeason(doc: FieldDoc, records: readonly StageRecord[], today: string): number {
  let max: number | null = null;
  for (const r of records) {
    if (r.fieldId !== doc.id || r.deletedAt || r.varietalId || !validSeason(r.season)) continue;
    if (max === null || r.season > max) max = r.season;
  }
  for (const m of seasonMarks(doc)) {
    if (!validSeason(m.season)) continue;
    if (max === null || m.season > max) max = m.season;
  }
  return max ?? viewSeason(doc, today);
}

/**
 * Season stamped on a flag-walk save. A reopened walk keeps its stored season;
 * a legacy walk with none keeps the season Data shows for it (seasonOf its date).
 * A new walk takes the field's current season.
 */
export function flagWalkSeason(
  existing: { season?: unknown; date?: string } | undefined,
  doc: FieldDoc,
  records: readonly StageRecord[],
  today: string,
): number {
  if (existing && validSeason(existing.season)) return existing.season;
  if (existing && typeof existing.date === "string" && /^\d{4}-\d{2}-\d{2}/.test(existing.date)) {
    return seasonOf(existing.date.slice(0, 10), doc.lat);
  }
  return currentFieldSeason(doc, records, today);
}
