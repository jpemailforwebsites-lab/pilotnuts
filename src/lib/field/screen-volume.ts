import type { BookSettings } from "./types.ts";
import { galToVolume, volumeSuffix } from "./units.ts";

/** One decimal under the cutoff, a whole number at or above it. A trailing .0 is dropped. */
function scaled(abs: number, wholeAt: number): string {
  const rounded = abs >= wholeAt ? Math.round(abs) : Math.round(abs * 10) / 10;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
}

/**
 * On-screen gallons and liters.
 * Under 10,000 stays in full digits. 10,000–999,999 uses k. 1,000,000 and up uses M.
 * CSV exports do not use this.
 */
export function screenVolume(gal: number, unit: BookSettings["volumeUnit"]): string {
  const suffix = volumeSuffix(unit);
  if (!Number.isFinite(gal)) return `0 ${suffix}`;
  const value = galToVolume(gal, unit);
  if (!Number.isFinite(value)) return `0 ${suffix}`;
  const sign = value < 0 ? "-" : "";
  const abs = Math.abs(value);
  if (abs >= 1_000_000) return `${sign}${scaled(abs / 1_000_000, 10)}M ${suffix}`;
  if (abs >= 10_000) return `${sign}${scaled(abs / 1_000, 100)}k ${suffix}`;
  return `${sign}${Math.round(abs).toLocaleString("en-US")} ${suffix}`;
}
