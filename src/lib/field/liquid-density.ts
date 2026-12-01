/** 1 kg/L expressed as lb/gal. Density is stored as lb/gal and never guessed. */
export const LB_PER_GAL_PER_KG_PER_L = 8.345404452;

export function enteredDensityToLbPerGal(text: string, metric: boolean): number | null {
  const trimmed = text.trim();
  if (!trimmed) return null;
  const n = Number(trimmed);
  if (!Number.isFinite(n) || !(n > 0)) return null;
  const lb = metric ? n * LB_PER_GAL_PER_KG_PER_L : n;
  return lb > 0 ? Math.round(lb * 1e6) / 1e6 : null;
}

export function lbPerGalToEntry(lb: number | null | undefined, metric: boolean): string {
  if (lb == null || !(lb > 0)) return "";
  const shown = metric ? lb / LB_PER_GAL_PER_KG_PER_L : lb;
  const rounded = Math.round(shown * 1000) / 1000;
  return String(rounded);
}

export function weightUnitLabel(metric: boolean): string {
  return metric ? "kg/L" : "lb/gal";
}
