import { inHarvestWindow, sprayPhiEnd } from "./agenda.ts";
import type { FieldDoc, Spray, Varietal } from "./types.ts";
import { formatDay } from "./units.ts";
import { addDays } from "./water.ts";

const DRIFT_WIND_MPH = 10;

export function sprayMentions24d(spray: Pick<Spray, "product" | "target" | "nearby24d">): boolean {
  if (spray.nearby24d) return true;
  return /2[,.]?\s*4[-\s]?d/i.test(`${spray.product} ${spray.target}`);
}

export function isSulfur(spray: Pick<Spray, "product">): boolean {
  return /sulfur|sulphur/i.test(spray.product);
}

/** Wind at or above 10 mph, or 2,4-D on the label or nearby. */
export function driftWarning(spray: Spray): string | null {
  const wind = typeof spray.windMph === "number" && Number.isFinite(spray.windMph) && spray.windMph > 10;
  const herbicide = sprayMentions24d(spray);
  if (!wind && !herbicide) return null;
  const parts: string[] = [];
  if (wind) parts.push(`Wind ${spray.windMph} mph`);
  if (herbicide) parts.push("2,4-D nearby");
  return `Drift risk · ${parts.join(" · ")}`;
}

/** Sulfur and a forecast high above 90 °F in the next 3 days. */
export function sulfurHeatWarning(spray: Spray, days: readonly { date: string; tmaxF: number | null }[]): string | null {
  if (!isSulfur(spray)) return null;
  const end = addDays(spray.date, 3);
  let hottest: { date: string; tmaxF: number } | null = null;
  for (const day of days) {
    if (day.date < spray.date || day.date > end || day.tmaxF == null || day.tmaxF <= 90) continue;
    if (!hottest || day.tmaxF > hottest.tmaxF) hottest = { date: day.date, tmaxF: day.tmaxF };
  }
  if (!hottest) return null;
  return `Sulfur · high ${Math.round(hottest.tmaxF)} °F on ${formatDay(hottest.date)}, above 90 °F in the next 3 days.`;
}

function sprayTargets(doc: FieldDoc, spray: Spray): Varietal[] {
  const live = doc.varietals.filter((item) => !item.deletedAt);
  if (!spray.varietalId) return live;
  return live.filter((item) => item.id === spray.varietalId);
}

/** Warn when the pre-harvest wait still covers a day inside a harvest window. */
export function phiHarvestWarning(doc: FieldDoc, spray: Spray): string | null {
  const end = sprayPhiEnd(spray);
  for (const varietal of sprayTargets(doc, spray)) {
    let cursor = spray.date;
    let steps = 0;
    while (cursor <= end && steps <= 120) {
      if (inHarvestWindow(varietal, cursor)) {
        return `${varietal.name} is inside its harvest window before the pre-harvest wait ends ${formatDay(end)}.`;
      }
      cursor = addDays(cursor, 1);
      steps += 1;
    }
  }
  return null;
}
