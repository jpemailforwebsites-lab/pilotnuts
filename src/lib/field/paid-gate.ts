export const PAID_LOCK_LINE = "Apply and Plan open once your farm is upgraded.";

const APPLY_PLAN_WRITES = new Set(["fert.upsert", "fert.delete", "spray.upsert", "spray.delete"]);

export function tabLocked(tab: string, paid: boolean | null | undefined): boolean {
  return paid === false && (tab === "apply" || tab === "soil");
}

/** Server check. Null when the write may proceed. Apply and Plan ops only. */
export function unpaidApplyPlanReason(paid: boolean | null | undefined, opType: string): string | null {
  if (paid !== false) return null;
  return APPLY_PLAN_WRITES.has(opType) ? PAID_LOCK_LINE : null;
}

