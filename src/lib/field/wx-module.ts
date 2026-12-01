/**
 * Weather module local store: alert thresholds and logged rain (RESTORE-LIVE-PARITY).
 * Reconstructed from the published lasa22 bundle (minified `Wy`..`tb`). Thresholds default to unset;
 * nothing is filled in. Only gauge/station rain counts as trusted rain.
 */
import { planWater, runHoursLine } from "./plan-budget.ts";

export type WxThresholds = {
  windMinMph: number | null;
  windMaxMph: number | null;
  sulfurMaxF: number | null;
  heatWatchF: number | null;
  heatSevereF: number | null;
  frostWatchF: number | null;
  freezeF: number | null;
  tissueF: number | null;
};
export type RainLog = { inches: number; at: string; scope: string; unit: "in"; source: "gauge" | "station" };
export type WxModule = { thresholds: WxThresholds; rains: RainLog[] };

export const WX_MODULE_KEY = "fv.wx.module.v1";

/** One rain log keeps this id on every phone, so two logs merge instead of one replacing the other. */
export function rainRecordId(rain: { at: string; scope: string }): string {
  return `${rain.scope.trim()}|${rain.at.trim()}`;
}
const UNSET: WxThresholds = { windMinMph: null, windMaxMph: null, sulfurMaxF: null, heatWatchF: null, heatSevereF: null, frostWatchF: null, freezeF: null, tissueF: null };

export function emptyWxModule(): WxModule {
  return { thresholds: { ...UNSET }, rains: [] };
}

function finite(value: unknown): number | null {
  return typeof value !== "number" || !Number.isFinite(value) ? null : value;
}

export function normalizeWxModule(raw: unknown): WxModule {
  const src = (raw ?? {}) as { thresholds?: Record<string, unknown>; rains?: unknown[] };
  const t = src.thresholds ?? {};
  const thresholds: WxThresholds = {
    windMinMph: finite(t.windMinMph),
    windMaxMph: finite(t.windMaxMph),
    sulfurMaxF: finite(t.sulfurMaxF),
    heatWatchF: finite(t.heatWatchF),
    heatSevereF: finite(t.heatSevereF),
    frostWatchF: finite(t.frostWatchF),
    freezeF: finite(t.freezeF),
    tissueF: finite(t.tissueF),
  };
  const rains: RainLog[] = [];
  for (const item of src.rains ?? []) {
    const result = checkRain(item as Partial<RainLog>);
    if (result.ok) rains.push(result.rain);
  }
  return { thresholds, rains };
}

export function readWxModule(): WxModule {
  if (typeof localStorage === "undefined") return emptyWxModule();
  try {
    return normalizeWxModule(JSON.parse(localStorage.getItem(WX_MODULE_KEY) || "null"));
  } catch {
    return emptyWxModule();
  }
}

export function writeWxModule(next: WxModule) {
  if (typeof localStorage === "undefined") return;
  localStorage.setItem(WX_MODULE_KEY, JSON.stringify(normalizeWxModule(next)));
  window.dispatchEvent(new Event("fv-wx"));
}

export function checkRain(entry: Partial<RainLog> | null | undefined): { ok: true; rain: RainLog } | { ok: false; reason: string } {
  if (!entry) return { ok: false, reason: "Need a rain reading." };
  if (entry.source !== "gauge" && entry.source !== "station") return { ok: false, reason: "Only a gauge or a station reading counts." };
  if (entry.unit !== "in") return { ok: false, reason: "Use inches." };
  if (typeof entry.at !== "string" || entry.at.trim().length < 8) return { ok: false, reason: "Need a date and time." };
  if (typeof entry.scope !== "string" || !entry.scope.trim()) return { ok: false, reason: "Need the field." };
  if (typeof entry.inches !== "number" || !Number.isFinite(entry.inches) || entry.inches < 0 || entry.inches > 20) return { ok: false, reason: "Rain must be from 0 to 20 inches." };
  return { ok: true, rain: { inches: entry.inches, at: entry.at.trim(), scope: entry.scope.trim(), unit: "in", source: entry.source } };
}

/** Trusted rain for one field: gauge readings win over station readings; null when none logged. */
export function trustedRain(rains: readonly Partial<RainLog>[], scope: string): number | null {
  const ok: RainLog[] = [];
  for (const item of rains) {
    if (item.scope !== scope) continue;
    const result = checkRain(item);
    if (result.ok) ok.push(result.rain);
  }
  if (!ok.length) return null;
  const gauges = ok.filter((item) => item.source === "gauge");
  const total = (gauges.length ? gauges : ok).reduce((sum, item) => sum + item.inches, 0);
  return Math.round(total * 1000) / 1000;
}

/** The Plan water line: names the first missing input, else the run hours. */
export function waterRunLine(input: {
  shadePct: number | null;
  etoWeekIn: number | null;
  etoRank: "measured" | "public" | "none";
  emittersPerAc: number | null;
  gph: number | null;
  rdiPct: number | null;
  mad: number | null;
  texture: string | null;
  rootFt: number | null;
  trustedRainIn: number | null;
}): { hours: number | null; line: string } {
  if (!(input.emittersPerAc != null && input.emittersPerAc > 0 && input.gph != null && input.gph > 0)) return { hours: null, line: "Add emitter flow + spacing" };
  if (input.shadePct == null) return { hours: null, line: "Add midday shade" };
  const eto = input.etoRank === "measured" || input.etoRank === "public" ? input.etoWeekIn : null;
  if (eto == null) return { hours: null, line: "Add measured evaporation" };
  if (input.rdiPct == null || input.mad == null) return { hours: null, line: "Add your watering settings" };
  const water = planWater({ texture: input.texture, rdiPct: input.rdiPct, mad: input.mad, shadePct: input.shadePct, etoWeekIn: eto, rootFt: input.rootFt, emittersPerAc: input.emittersPerAc, gph: input.gph, rainIn: input.trustedRainIn ?? 0 });
  if (water.hours == null || !Number.isFinite(water.hours)) return { hours: null, line: "Add your watering settings" };
  return { hours: water.hours, line: runHoursLine(water.hours) ?? "Add your watering settings" };
}
