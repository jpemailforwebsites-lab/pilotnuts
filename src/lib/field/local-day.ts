/**
 * Device-local calendar day for display.
 * Pure: no React, no app imports. Never throws.
 * offsetMinutes has the same sign as Date#getTimezoneOffset (Phoenix = 420).
 */
export function localDayOf(at: string | null | undefined, offsetMinutes?: number): string {
  const text = (at ?? "").trim();
  if (!text) return "";
  // Zone-stamped ISO timestamp: YYYY-MM-DDTHH:MM[:SS[.fff]] then Z or ±HH:MM / ±HHMM
  const stamped = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})$/.test(text);
  if (stamped) {
    const ms = Date.parse(text);
    if (Number.isFinite(ms)) {
      const offset = offsetMinutes ?? new Date(ms).getTimezoneOffset();
      return new Date(ms - offset * 60000).toISOString().slice(0, 10);
    }
  }
  // Date-only, unzoned, or unparseable: never Date.parse a date-only string.
  return text.slice(0, 10);
}

/** Shown day for a movement: local day of updatedAt only when it is a zone-stamped
 *  ISO whose first 10 characters equal the stored date; otherwise the stored date. */
export function movementDay(
  m: { date: string; updatedAt?: string | null },
  offsetMinutes?: number,
): string {
  const stored = (m.date ?? "").slice(0, 10);
  const at = m.updatedAt;
  if (typeof at !== "string") return stored;
  const trimmed = at.trim();
  if (!/^\d{4}-\d{2}-\d{2}T/.test(trimmed)) return stored;
  if (trimmed.slice(0, 10) !== stored) return stored;
  const local = localDayOf(trimmed, offsetMinutes);
  return local || stored;
}

/** New array, newest shown day first; stable for ties. Does not mutate rows or objects. */
export function sortByMovementDay<T extends { date: string; updatedAt?: string | null }>(
  rows: readonly T[],
  offsetMinutes?: number,
): T[] {
  return rows.slice().sort((a, b) => {
    const da = movementDay(a, offsetMinutes);
    const db = movementDay(b, offsetMinutes);
    if (da !== db) return da < db ? 1 : -1;
    return 0;
  });
}
