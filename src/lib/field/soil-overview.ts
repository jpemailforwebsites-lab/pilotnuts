/**
 * View-only. No thresholds, no math changes.
 */
import { ELEMENT_NAME, targetBand, type ElementView } from "./soil-status.ts";

export function sourceTag(view: { method: string | null; age: string; freshness: string }): string {
  if (!view.method || view.method === "Theory") return "Theory";
  const age = view.age && view.age !== "—" ? ` · ${view.age}` : "";
  return `${view.method}${age}${view.freshness === "stale" ? " · old" : ""}`;
}

export function overviewFlag(view: ElementView): "Low" | "Deficient" | "High" | null {
  return view.shown == null || view.method === "Theory" || !view.category || view.category === "Medium"
    ? null
    : view.category === "Very Low"
      ? "Deficient"
      : view.category === "Low"
        ? "Low"
        : view.category === "High" || view.category === "Very High"
          ? "High"
          : null;
}

export function overviewRow(view: ElementView) {
  const nowPct = view.shown;
  const target = targetBand();
  const flag = overviewFlag(view);
  const below = flag === "Low" || flag === "Deficient";
  return {
    element: view.element,
    name: ELEMENT_NAME[view.element],
    number: view.shown == null ? "—" : String(Math.round(view.shown)),
    nowPct,
    target,
    flag,
    below,
    theory: !view.method || view.method === "Theory",
    method: (view.method ?? "Theory").toLowerCase(),
    tag: sourceTag(view),
    gap: below && nowPct != null ? { left: nowPct, width: Math.max(0, target.from - nowPct) } : null,
    excess: flag === "High" && nowPct != null ? { left: target.to, width: Math.max(0, nowPct - target.to) } : null,
  };
}
