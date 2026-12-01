/**
 * QF-49 helpers for Insight unlock persistence and Field-tab nav highlight.
 * Extracted so the race and the highlight can be unit-tested without the component.
 */

export type InsightInputs = {
  userId: string | undefined | null;
  paidFlag: boolean | undefined | null;
  loading: boolean;
  stored: boolean;
};

/**
 * Decide the next Insight-unlocked flag.
 * While loading (no user id yet, role not ready, paid flag still undefined) keep the stored choice.
 * Once settled: paid farm always unlocks; otherwise honor the stored tick.
 */
export function nextInsightUnlocked(input: InsightInputs): boolean {
  if (input.loading) return input.stored;
  if (input.paidFlag === true) return true;
  if (input.stored) return true;
  return false;
}

export type OpenSheet = "valve" | "varietal" | "thresholds" | string | null | undefined;

/**
 * Which bottom-nav tab should be lit.
 * Valve / Varietal / Thresholds sheets that were opened from the Field tab keep Field highlighted
 * even though their content lives in the Data pane. Sheets opened from the Data tab stay on Data.
 */
export function activeNavTab(input: {
  tab: string;
  openSheet: OpenSheet;
  fromField: boolean;
}): string {
  const sheet = input.openSheet;
  if (
    input.fromField &&
    (sheet === "valve" || sheet === "varietal" || sheet === "thresholds")
  ) {
    return "field";
  }
  return input.tab;
}
