import { seasonOf } from "./budget.ts";
import type { Op, ScoutLog } from "./types.ts";
import { formatDay } from "./units.ts";

/** Typed name wins. A blank save stays the generic report name. */
export function flagWalkTitle(note: string | null | undefined): string {
  const name = (note ?? "").trim();
  return name || "Flag walk";
}

export function isFlagWalkLog(log: { pest?: string; pestOther?: string; note?: string | null; cells?: readonly unknown[] | null }): boolean {
  return (
    log.pestOther === "flag_walk" ||
    log.pest === "flag_walk" ||
    (log.note === "Sway test check" && Array.isArray(log.cells) && log.cells.length > 0)
  );
}

export const NUTRIENT_TAG_KEYS = ["N", "P", "K", "Mg", "B", "Zn", "Fe", "?"] as const;
export type NutrientTag = (typeof NUTRIENT_TAG_KEYS)[number];

/** Keep only the eight allowed keys, unique, in canonical order. Return undefined when empty so the field can be omitted. */
export function normalizeNutrientTags(raw: readonly string[] | null | undefined): string[] | undefined {
  if (!raw || raw.length === 0) return undefined;
  const set = new Set(raw);
  const kept = NUTRIENT_TAG_KEYS.filter((k) => set.has(k));
  return kept.length > 0 ? kept : undefined;
}

export type SavedFlagReport = {
  id: string;
  name: string;
  count: number;
  date: string;
  tags?: string[];
};

/** Newest saved flag walk first. Date stays the stored day. */
export function savedFlagReports(scouts: readonly {
  id: string;
  note?: string | null;
  date: string;
  cells?: readonly unknown[] | null;
  pest?: string;
  pestOther?: string;
  archived?: boolean;
  nutrientTags?: readonly string[] | null;
}[]): SavedFlagReport[] {
  return scouts
    .map((log, index) => ({ log, index }))
    .filter((row) => isFlagWalkLog(row.log) && row.log.archived !== true)
    .sort((a, b) => (a.log.date < b.log.date ? 1 : a.log.date > b.log.date ? -1 : b.index - a.index))
    .map(({ log }) => {
      const tags = normalizeNutrientTags(log.nutrientTags);
      return {
        id: log.id,
        name: flagWalkTitle(log.note),
        count: Array.isArray(log.cells) ? log.cells.length : 0,
        date: log.date.slice(0, 10),
        ...(tags ? { tags } : {}),
      };
    });
}

/** "Pierces · 2 flagged · Nov 12 · 2027". Stored season wins over the calendar year. */
export function flagReportLine(
  log: { note?: string | null; cells?: readonly unknown[] | null; date: string; season?: number | null },
  lat: number | null | undefined,
): string {
  const name = flagWalkTitle(log.note);
  const n = Array.isArray(log.cells) ? log.cells.length : 0;
  const stored = log.season;
  const season = typeof stored === "number" && Number.isInteger(stored) && stored >= 1900 && stored <= 2200
    ? stored
    : seasonOf(log.date, lat);
  return `${name} · ${n} flagged · ${formatDay(log.date)} · ${season}`;
}

/** The flag-walk delete used by Data › Field and View › Report. One op, not a second store. */
export function deleteFlagWalkOp(fieldId: string, version: number, logId: string, opId: string): Extract<Op, { type: "scout.delete" }> {
  return { id: opId, fieldId, type: "scout.delete", baseVersion: version, logId };
}

export function archiveFlagWalkOp(fieldId: string, version: number, log: ScoutLog, opId: string): Extract<Op, { type: "scout.upsert" }> {
  return { id: opId, fieldId, type: "scout.upsert", baseVersion: version, log: { ...log, archived: true } };
}

export function restoreFlagWalkOp(fieldId: string, version: number, log: ScoutLog, opId: string): Extract<Op, { type: "scout.upsert" }> {
  const next: ScoutLog = { ...log, cells: log.cells.map((cell) => ({ r: cell.r, v: cell.v })), photos: [...log.photos] };
  delete next.archived;
  return { id: opId, fieldId, type: "scout.upsert", baseVersion: version, log: next };
}
