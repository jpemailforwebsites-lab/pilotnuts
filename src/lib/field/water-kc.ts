import { seasonOf } from "./budget.ts";
import { varietalTrellis } from "./doc.ts";
import type { FieldDoc, KcKey, PhenoEntry, TrellisKind, WeatherPoint } from "./types.ts";
import { formatDay } from "./units.ts";
import { varietalYoung, waterSharePctFor, youngCells } from "./vine-age.ts";
import { dailyGdd, shiftDate } from "./weather.ts";
import { assembleWeek, SOURCE_SHADE, SOURCE_WILLIAMS, SOURCE_YOUNG, type FieldWeek, type WeekHooks, type WeekObs } from "./water.ts";

/**
 * Williams curves. One table, one version key, so the 2022 paper can replace it here.
 * Spacing match within 0.25 ft is a lookup tolerance, not an agronomic number.
 */
export const WILLIAMS_VERSION = "williams2019";

export const HEAT_SOURCE = "Williams: degree-days base 10 °C from budbreak. Fahrenheit numbers do not work in these equations.";
export const CURVE_SOURCE = "Williams 2019, UC Davis irrigation short course (2022 paper pending)";
export const SHADE_SOURCE = "Williams and Ayars 2005: crop share from % ground shaded at solar noon.";
export const POST_SOURCE = "Williams: crop share does not drop after harvest when vines are fully watered.";
export const YOUNG_SOURCE = "Pereira et al. 2024, Irrig Sci, young wine vineyards < 5 years";
export const YOURS_SOURCE = "Your value";
/** Shown on tap when the curve was scaled to a shade reading. A design choice, not a Williams equation. */
export const MATCHED_SOURCE = "Matched to your shade reading";

/** A reading this recent replaces the curve. Follows Williams' weekly routine and WSU's weekly readings. */
export const SHADE_FRESH_DAYS = 7;

type CurveRow = {
  kind: TrellisKind;
  name: string;
  x0: number;
  b: number;
  A: Readonly<Record<number, number>>;
};

export const WILLIAMS_CURVES: readonly CurveRow[] = [
  { kind: "vsp", name: "VSP", x0: 525, b: 301, A: { 6: 0.87, 7: 0.74, 8: 0.65, 9: 0.58, 10: 0.52 } },
  { kind: "sprawl", name: "Sprawl", x0: 325, b: 105, A: { 10: 0.84, 11: 0.76, 12: 0.7 } },
  { kind: "quad", name: "Quad", x0: 300, b: 175, A: { 11: 0.93, 12: 0.85 } },
  { kind: "lyre", name: "Lyre", x0: 300, b: 150, A: { 9: 0.93, 10: 0.84, 11: 0.76, 12: 0.7 } },
];

/** Display name to the stored crop-share key. Set uses the Bloom / set band. Lag has no key. */
const STAGE_KEY: Record<string, KcKey> = {
  Dormant: "dormant",
  Budbreak: "bud",
  Shoot: "shoot",
  Bloom: "bloom",
  Set: "bloom",
  Veraison: "veraison",
  Harvest: "ripening",
  Post: "post",
};

export type KcDay = {
  date: string;
  tmaxF: number | null;
  tminF: number | null;
  /** Station (azmet / asos) or the area grid. Absent follows the field's weather point. */
  source?: "azmet" | "asos" | "open-meteo" | "station" | "area";
};

export type CropShare = {
  kc: number | null;
  state: "ok" | "dormant" | "logBudbreak" | "measureShade" | "noWeather";
  basis: "curve" | "shade" | "matched" | "young" | "yours";
  label: string;
  /** Degree-days °C, base 10 °C, from budbreak through yesterday. Null when there is no budbreak. */
  x: number | null;
  areaDays: number;
  shadeDate: string | null;
  trellisName: string | null;
  spacingFt: number | null;
  /** Key a "Use heat curve" tap clears. Null when this stage has no stored key. */
  stageKey: KcKey | null;
};

const EMPTY: CropShare = {
  kc: null,
  state: "ok",
  basis: "curve",
  label: "",
  x: null,
  areaDays: 0,
  shadeDate: null,
  trellisName: null,
  spacingFt: null,
  stageKey: null,
};

/** Every vine uses the grape curve. An old stored crop id is not a water class. */
export function grapeWater(_varietal: { cropId?: string } | null | undefined): boolean {
  return true;
}

/** Pereira standard values. Dormant is not a young rate. */
export function youngStandardKc(stageName: string): number | null {
  if (stageName === "Budbreak" || stageName === "Shoot") return 0.3;
  if (stageName === "Bloom" || stageName === "Set" || stageName === "Lag" || stageName === "Veraison") return 0.35;
  if (stageName === "Harvest" || stageName === "Post") return 0.3;
  return null;
}

/**
 * A young replant cell on a mature varietal. Same Pereira values, never the mature curve.
 * A shade percent, when the caller has one for that cell, replaces the standard value.
 */
export function youngCellShare(stageName: string, shadePct: number | null): { kc: number | null; basis: "shade" | "young"; label: string } {
  if (shadePct != null && Number.isFinite(shadePct)) {
    return { kc: shadeKc(shadePct), basis: "shade", label: SHADE_SOURCE };
  }
  const kc = youngStandardKc(stageName);
  return { kc, basis: "young", label: kc == null ? "" : YOUNG_SOURCE };
}

export function shadeKc(pct: number): number {
  return -0.007 + 0.017 * pct;
}

function logistic(A: number, x0: number, b: number, x: number): number {
  return A / (1 + Math.exp(-((x - x0) / b)));
}

function curveFor(kind: TrellisKind, rowFt: number): { row: CurveRow; spacingFt: number; A: number } | null {
  const row = WILLIAMS_CURVES.find((item) => item.kind === kind);
  if (!row) return null;
  const listed = Object.keys(row.A).map(Number);
  let best: number | null = null;
  let bestDist = Infinity;
  for (const ft of listed) {
    const dist = Math.abs(rowFt - ft);
    if (dist < bestDist) {
      bestDist = dist;
      best = ft;
    }
  }
  if (best == null || bestDist > 0.25) return null;
  const A = row.A[best];
  if (A == null) return null;
  return { row, spacingFt: best, A };
}

function stageNameOf(varietal: { stage?: { name?: string } | null }): string {
  const name = varietal.stage?.name?.trim() ?? "";
  return name || "Dormant";
}

function latestPheno(entries: readonly PhenoEntry[], varietalId: string, kind: PhenoEntry["kind"], season: number, through: string, lat: number | null): string | null {
  let date: string | null = null;
  for (const entry of entries) {
    if (entry.varietalId !== varietalId || entry.kind !== kind) continue;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(entry.date) || entry.date > through) continue;
    if (seasonOf(entry.date, lat) !== season) continue;
    if (date == null || entry.date > date) date = entry.date;
  }
  return date;
}

function latestShade(readings: readonly { date: string; pct: number }[] | undefined, through: string): { date: string; pct: number } | null {
  let best: { date: string; pct: number } | null = null;
  for (const row of readings ?? []) {
    if (!row || !/^\d{4}-\d{2}-\d{2}$/.test(row.date) || row.date > through) continue;
    if (!Number.isFinite(row.pct)) continue;
    if (!best || row.date > best.date) best = row;
  }
  return best;
}

function isStationDay(day: KcDay, point: WeatherPoint | null | undefined): boolean {
  if (day.source === "azmet" || day.source === "asos" || day.source === "station") return true;
  if (day.source === "open-meteo" || day.source === "area") return false;
  return point?.kind === "azmet" || point?.kind === "asos";
}

/** Sum of dailyGdd(°F, base 50, unmodified) × 5/9 from budbreak through yesterday. */
function heatClock(
  bud: string,
  date: string,
  days: readonly KcDay[],
  point: WeatherPoint | null | undefined,
): { x: number; areaDays: number; stationDays: number; missing: boolean } {
  const end = shiftDate(date, -1);
  if (end < bud) return { x: 0, areaDays: 0, stationDays: 0, missing: false };
  const byDate = new Map(days.map((day) => [day.date.slice(0, 10), day]));
  let x = 0;
  let areaDays = 0;
  let stationDays = 0;
  let any = false;
  let cursor = bud;
  let guard = 0;
  while (cursor <= end && guard < 400) {
    const day = byDate.get(cursor);
    if (day && day.tmaxF != null && day.tminF != null && Number.isFinite(day.tmaxF) && Number.isFinite(day.tminF)) {
      any = true;
      x += dailyGdd(day.tmaxF, day.tminF, false) * (5 / 9);
      if (isStationDay(day, point)) stationDays += 1;
      else areaDays += 1;
    }
    cursor = shiftDate(cursor, 1);
    guard += 1;
  }
  return { x, areaDays, stationDays, missing: !any };
}

function daysBetween(from: string, to: string): number {
  const [y, m, d] = from.split("-").map(Number);
  const [y2, m2, d2] = to.split("-").map(Number);
  return Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y, m - 1, d)) / 86400000);
}

type Grown = Pick<CropShare, "kc" | "state" | "basis" | "label" | "shadeDate" | "trellisName" | "spacingFt">;

function grow(
  doc: FieldDoc,
  varietal: FieldDoc["varietals"][number],
  date: string,
  days: readonly KcDay[],
  bud: string,
): Grown {
  const kind = varietalTrellis(varietal, doc);
  const fitted = curveFor(kind, doc.rowFt);
  const reading = latestShade(varietal.shadeReadings, date);
  const fresh = reading != null && daysBetween(reading.date, date) <= SHADE_FRESH_DAYS;
  const trellisName = fitted?.row.name ?? null;
  const spacingFt = fitted?.spacingFt ?? null;
  if (reading && (!fitted || fresh || kind === "other")) {
    return {
      kc: shadeKc(reading.pct),
      state: "ok",
      basis: "shade",
      label: SHADE_SOURCE,
      shadeDate: reading.date,
      trellisName,
      spacingFt,
    };
  }
  if (!fitted) {
    return { kc: null, state: "measureShade", basis: "curve", label: "", shadeDate: null, trellisName: null, spacingFt: null };
  }
  const now = heatClock(bud, date, days, doc.weatherPoint);
  const areaOnly = now.stationDays === 0 && now.areaDays > 0;
  const weatherState = areaOnly ? "noWeather" : "ok";
  if (reading && !fresh) {
    const atReading = heatClock(bud, reading.date, days, doc.weatherPoint);
    if (now.missing || atReading.missing) {
      return { kc: null, state: "noWeather", basis: "matched", label: MATCHED_SOURCE, shadeDate: reading.date, trellisName, spacingFt };
    }
    // Design choice: scale A so the curve passes through the reading. Not a published Williams step.
    const kcRead = shadeKc(reading.pct);
    const scaled = kcRead * (1 + Math.exp(-((atReading.x - fitted.row.x0) / fitted.row.b)));
    return {
      kc: logistic(scaled, fitted.row.x0, fitted.row.b, now.x),
      state: weatherState,
      basis: "matched",
      label: MATCHED_SOURCE,
      shadeDate: reading.date,
      trellisName,
      spacingFt,
    };
  }
  if (now.missing) {
    return { kc: null, state: "noWeather", basis: "curve", label: CURVE_SOURCE, shadeDate: null, trellisName, spacingFt };
  }
  return {
    kc: logistic(fitted.A, fitted.row.x0, fitted.row.b, now.x),
    state: weatherState,
    basis: "curve",
    label: CURVE_SOURCE,
    shadeDate: null,
    trellisName,
    spacingFt,
  };
}

/**
 * Grape crop share for one varietal on one date.
 * Days are the observed archive (station first). The field doc does not store them.
 * x never writes a stage.
 */
export function cropShare(doc: FieldDoc, varietalId: string, date: string, days: readonly KcDay[] = []): CropShare {
  const varietal = doc.varietals.find((item) => item.id === varietalId && !item.deletedAt);
  if (!varietal || !grapeWater(varietal)) return { ...EMPTY };
  const stageName = stageNameOf(varietal);
  const stageKey = STAGE_KEY[stageName] ?? null;
  const season = seasonOf(date, doc.lat);
  const bud = latestPheno(doc.phenology, varietalId, "budbreak", season, date, doc.lat);
  const clock = bud ? heatClock(bud, date, days, doc.weatherPoint) : null;
  const base: CropShare = {
    ...EMPTY,
    x: clock ? clock.x : null,
    areaDays: clock ? clock.areaDays : 0,
    stageKey,
  };
  if (stageName === "Dormant") return { ...base, state: "dormant" };
  const typed = stageKey ? varietal.kc?.[stageKey] : undefined;
  if (typeof typed === "number" && Number.isFinite(typed)) {
    return { ...base, kc: typed, state: "ok", basis: "yours", label: YOURS_SOURCE };
  }
  if (varietalYoung(doc, varietalId, season)) {
    const reading = latestShade(varietal.shadeReadings, date);
    if (reading) {
      return { ...base, kc: shadeKc(reading.pct), state: "ok", basis: "shade", label: SHADE_SOURCE, shadeDate: reading.date };
    }
    const kc = youngStandardKc(stageName);
    if (kc == null) return { ...base, state: "dormant" };
    return { ...base, kc, state: "ok", basis: "young", label: YOUNG_SOURCE };
  }
  if (!bud) return { ...base, state: "logBudbreak", label: HEAT_SOURCE };
  if (stageName === "Post") {
    const harvest = latestPheno(doc.phenology, varietalId, "harvest", season, date, doc.lat);
    const grown = grow(doc, varietal, harvest ?? date, days, bud);
    return { ...base, ...grown, label: harvest ? POST_SOURCE : grown.label };
  }
  return { ...base, ...grow(doc, varietal, date, days, bud) };
}

/** The varietal row. Two decimals. States use the names from the order. */
export function cropShareFace(share: CropShare): string {
  if (share.state === "dormant") return "Dormant";
  if (share.state === "logBudbreak") return "Log budbreak";
  if (share.state === "measureShade") return "Measure shade";
  if (share.kc == null) return "—";
  const n = share.kc.toFixed(2);
  if (share.basis === "young") return `${n} · young vines`;
  if (share.basis === "yours") return `${n} · your value`;
  if (share.basis === "shade" && share.shadeDate) {
    return `${n} · shade ${formatDay(share.shadeDate, Number(share.shadeDate.slice(0, 4)))}`;
  }
  if (share.trellisName && share.spacingFt != null) return `${n} · ${share.trellisName} · ${share.spacingFt} ft rows`;
  return n;
}

/** Right-hand tag on the weekly basis. */
export function cropShareTag(share: CropShare): string {
  if (share.basis === "shade") return "Shade reading";
  if (share.basis === "matched") return "Matched";
  if (share.basis === "young") return "Young vines";
  if (share.basis === "yours") return "Your value";
  if (share.trellisName) return `${share.trellisName} · heat`;
  return "heat";
}

/** Short source shown when a basis line is tapped. */
export function cropShareSource(share: CropShare): string {
  if (share.basis === "shade") return SOURCE_SHADE;
  if (share.basis === "young") return SOURCE_YOUNG;
  if (share.basis === "yours") return "Your value";
  if (share.basis === "matched") return "Matched to your shade reading";
  return SOURCE_WILLIAMS;
}

export type WeekDay = WeekObs & {
  tmaxF?: number | null;
  tminF?: number | null;
};

function weekHooks(doc: FieldDoc, days: readonly WeekDay[], on: string): { season: number; hooks: WeekHooks } {
  const season = seasonOf(on, doc.lat);
  const kcDays: KcDay[] = days.map((day) => {
    const source = day.source;
    const known = source === "azmet" || source === "asos" || source === "open-meteo" || source === "station" || source === "area" ? source : undefined;
    return { date: day.date.slice(0, 10), tmaxF: day.tmaxF ?? null, tminF: day.tminF ?? null, source: known };
  });
  return {
    season,
    hooks: {
      varietal(varietalId) {
        const varietal = doc.varietals.find((item) => item.id === varietalId && !item.deletedAt);
        const share = cropShare(doc, varietalId, on, kcDays);
        const pct = waterSharePctFor(varietal?.waterSharePct, varietalYoung(doc, varietalId, season));
        return {
          kc: share.kc,
          state: share.state,
          label: share.label,
          share: pct == null ? 1 : pct / 100,
          stageName: varietal?.stage?.name?.trim() || "Dormant",
          tag: cropShareTag(share),
          source: cropShareSource(share),
        };
      },
      youngCells(year) {
        return youngCells(doc, year);
      },
      youngKc(stageName) {
        const cell = youngCellShare(stageName, null);
        return {
          kc: cell.kc,
          label: cell.label,
          tag: cell.basis === "shade" ? "Shade reading" : "Young vines",
          source: cell.basis === "shade" ? SOURCE_SHADE : SOURCE_YOUNG,
        };
      },
    },
  };
}

/** One weekly need for every screen. Crop share, young cells, and gallons stay in the shared engines. */
export function fieldWeek(doc: FieldDoc, days: readonly WeekDay[], today: string, nowTime: string): FieldWeek {
  const built = weekHooks(doc, days, today);
  return assembleWeek(doc, days, today, nowTime, built.season, built.hooks);
}

/**
 * The same weekly need, over the seven days ending on `weekEnd`.
 * `clockToday` is the real day, so a finished Sunday is not treated as a forecast.
 */
export function fieldWeekEnding(doc: FieldDoc, days: readonly WeekDay[], weekEnd: string, clockToday: string, nowTime: string): FieldWeek {
  const built = weekHooks(doc, days, weekEnd);
  return assembleWeek(doc, days, weekEnd, nowTime, built.season, built.hooks, clockToday);
}
