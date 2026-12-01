import type { LaborEntry } from "./types";
export function weekHours(entries: LaborEntry[], weekStart: string, weekEnd: string): number {
  return entries
    .filter((e) => !e.deletedAt && e.date >= weekStart && e.date <= weekEnd)
    .reduce((sum, e) => sum + e.hours, 0);
}
