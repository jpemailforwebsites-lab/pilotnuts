import { azmetById } from "./azmet.ts";
import type {
  AlertThresholds,
  BookSettings,
  FrostNote,
  GddMode,
  ManualWeather,
  WeatherBook,
  WeatherPoint,
  WeatherStage,
} from "./types.ts";
import { DEFAULT_THRESHOLDS, DEFAULT_WEATHER_BOOK } from "./types.ts";
import { fToTemp, formatDay, isDateOnly } from "./units.ts";
import { MM_PER_IN } from "./water.ts";

export type GridSource = "open-meteo" | "azmet";

/** Stored grid day. Temperatures are Fahrenheit, rain is inches, ET0 is millimeters. */
export type GridDay = {
  date: string;
  tmaxF: number | null;
  tminF: number | null;
  precipIn: number | null;
  et0Mm: number | null;
  humidityPct: number | null;
  rainChancePct: number | null;
  windMph: number | null;
  source: GridSource;
};

export type ResolvedDay = GridDay & {
  hail: boolean;
  note: string;
  rainManual: boolean;
  lowManual: boolean;
  windManual: boolean;
};

export type StationHit = {
  kind: "azmet" | "asos";
  id: string;
  name: string;
  lat: number;
  lon: number;
  miles: number;
  /** True when miles > STATION_CAP_MI. Optional so older stored snapshots still parse. */
  far?: boolean;
  /** True for the current non-grid pick when it was forced into the list. Optional. */
  pinned?: boolean;
};

export type WxSnapshot = {
  fieldId: string;
  pointKey: string;
  fetchedAt: string;
  currentF: number | null;
  days: GridDay[];
  stations: StationHit[];
  label: string;
};

const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export function shiftDate(iso: string, days: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  const utc = new Date(Date.UTC(y, m - 1, d + days));
  const month = String(utc.getUTCMonth() + 1).padStart(2, "0");
  const day = String(utc.getUTCDate()).padStart(2, "0");
  return `${utc.getUTCFullYear()}-${month}-${day}`;
}

export function shiftYear(iso: string, delta: number): string {
  const year = Number(iso.slice(0, 4)) + delta;
  const candidate = `${year}${iso.slice(4)}`;
  if (isDateOnly(candidate)) return candidate;
  return `${year}-02-28`;
}

function finite(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "") {
    const n = Number(value);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

/** Rain is non-negative and at most the manual clamp. Sentinels (-999, 9999, …) are missing. */
function validPrecip(value: number | null): number | null {
  if (value == null || !Number.isFinite(value) || value < 0 || value > 20) return null;
  return value;
}

/** Temperatures outside the manual range are missing. Covers -999 and 9999 sentinels. */
function validTemp(value: number | null): number | null {
  if (value == null || !Number.isFinite(value) || value < -80 || value > 130) return null;
  return value;
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

function clamp(value: number, lo: number, hi: number, fallback: number): number {
  if (!Number.isFinite(value)) return fallback;
  if (value < lo) return lo;
  if (value > hi) return hi;
  return value;
}

export function pointKey(point: WeatherPoint, lat: number | null, lon: number | null): string {
  if (point.kind === "azmet") return `azmet:${point.id}`;
  if (point.kind === "asos") return `asos:${point.id}`;
  if (lat == null || lon == null) return "grid:none";
  return `grid:${lat.toFixed(3)},${lon.toFixed(3)}`;
}

export function normalizeWeatherPoint(raw: unknown): WeatherPoint {
  if (!raw || typeof raw !== "object") return { kind: "grid" };
  const point = raw as WeatherPoint;
  if (point.kind === "azmet" && typeof point.id === "string" && azmetById(point.id)) {
    return { kind: "azmet", id: point.id };
  }
  if (
    point.kind === "asos" &&
    typeof point.id === "string" &&
    /^[A-Z0-9]{3,6}$/.test(point.id) &&
    Number.isFinite(point.lat) &&
    point.lat >= -90 &&
    point.lat <= 90 &&
    Number.isFinite(point.lon) &&
    point.lon >= -180 &&
    point.lon <= 180
  ) {
    const name = typeof point.name === "string" && point.name.trim() ? point.name.trim().slice(0, 80) : point.id;
    return { kind: "asos", id: point.id, name, lat: point.lat, lon: point.lon };
  }
  return { kind: "grid" };
}

export function normalizeThresholds(raw: Partial<AlertThresholds> | null | undefined): AlertThresholds {
  const base = DEFAULT_THRESHOLDS;
  const next: AlertThresholds = {
    frostWarnF: clamp(raw?.frostWarnF ?? base.frostWarnF, -40, 60, base.frostWarnF),
    frostShootF: clamp(raw?.frostShootF ?? base.frostShootF, -40, 60, base.frostShootF),
    frostBudF: clamp(raw?.frostBudF ?? base.frostBudF, -40, 60, base.frostBudF),
    fallEndF: clamp(raw?.fallEndF ?? base.fallEndF, -40, 60, base.fallEndF),
    hardFreezeF: clamp(raw?.hardFreezeF ?? base.hardFreezeF, -40, 60, base.hardFreezeF),
    winterHighF: clamp(raw?.winterHighF ?? base.winterHighF, -40, 40, base.winterHighF),
    winterLowF: clamp(raw?.winterLowF ?? base.winterLowF, -60, 40, base.winterLowF),
    heatSunburnF: clamp(raw?.heatSunburnF ?? base.heatSunburnF, 70, 140, base.heatSunburnF),
    heatShutdownF: clamp(raw?.heatShutdownF ?? base.heatShutdownF, 70, 140, base.heatShutdownF),
    rainIn: clamp(raw?.rainIn ?? base.rainIn, 0, 5, base.rainIn),
    rainChancePct: clamp(raw?.rainChancePct ?? base.rainChancePct, 0, 100, base.rainChancePct),
    monsoonRhPct: clamp(raw?.monsoonRhPct ?? base.monsoonRhPct, 0, 100, base.monsoonRhPct),
  };
  if (next.heatShutdownF < next.heatSunburnF) next.heatShutdownF = next.heatSunburnF;
  if (next.winterLowF > next.winterHighF) next.winterLowF = next.winterHighF;
  return next;
}

function normalizeManual(raw: Partial<ManualWeather> | null | undefined): ManualWeather | null {
  if (!raw || typeof raw.date !== "string" || !isDateOnly(raw.date)) return null;
  const rain = finite(raw.rainIn);
  const low = finite(raw.lowF);
  const wind = finite(raw.windMph);
  return {
    date: raw.date,
    rainIn: rain == null ? null : clamp(rain, 0, 20, 0),
    lowF: low == null ? null : clamp(low, -80, 130, low),
    hail: raw.hail === true,
    windMph: wind == null ? null : clamp(wind, 0, 200, 0),
    note: typeof raw.note === "string" ? raw.note.trim().slice(0, 200) : "",
  };
}

export function manualError(entry: ManualWeather): string | null {
  if (!isDateOnly(entry.date)) return "Pick a real date.";
  if (entry.rainIn != null && (!Number.isFinite(entry.rainIn) || entry.rainIn < 0 || entry.rainIn > 20)) {
    return "Rain must be from 0 to 20 inches.";
  }
  if (entry.lowF != null && (!Number.isFinite(entry.lowF) || entry.lowF < -80 || entry.lowF > 130)) {
    return "That low temperature is out of range.";
  }
  if (entry.windMph != null && (!Number.isFinite(entry.windMph) || entry.windMph < 0 || entry.windMph > 200)) {
    return "Wind must be from 0 to 200 mph.";
  }
  if ((entry.note ?? "").length > 200) return "Keep the note under 200 characters.";
  return null;
}

export function normalizeWeatherBook(raw: Partial<WeatherBook> | null | undefined): WeatherBook {
  const mode: GddMode = raw?.gddMode === "jan1" || raw?.gddMode === "biofix" ? raw.gddMode : "apr1";
  const stage = raw?.stageMode;
  const stageMode =
    stage === "bud" || stage === "shoot" || stage === "season" || stage === "fall" || stage === "winter" || stage === "auto"
      ? stage
      : "auto";
  const bud = typeof raw?.budBreak === "string" && isDateOnly(raw.budBreak) ? raw.budBreak : null;
  const manuals = new Map<string, ManualWeather>();
  for (const item of raw?.manuals ?? []) {
    const next = normalizeManual(item);
    if (next) manuals.set(next.date, next);
  }
  const notes: FrostNote[] = [];
  const seen = new Set<string>();
  for (const item of raw?.frostNotes ?? []) {
    if (!item || typeof item.id !== "string" || !item.id || typeof item.date !== "string" || !isDateOnly(item.date)) continue;
    if (seen.has(item.date)) continue;
    seen.add(item.date);
    notes.push({ id: item.id.slice(0, 80), date: item.date, note: typeof item.note === "string" ? item.note.trim().slice(0, 200) : "" });
  }
  const base = DEFAULT_WEATHER_BOOK;
  const sprayWindMin = round1(clamp(finite(raw?.sprayWindMin) ?? base.sprayWindMin, 0, 40, base.sprayWindMin));
  const sprayWindMax = round1(clamp(finite(raw?.sprayWindMax) ?? base.sprayWindMax, 0, 40, base.sprayWindMax));
  const sprayDeltaTMinF = round1(clamp(finite(raw?.sprayDeltaTMinF) ?? base.sprayDeltaTMinF, 0, 40, base.sprayDeltaTMinF));
  const sprayDeltaTMaxF = round1(clamp(finite(raw?.sprayDeltaTMaxF) ?? base.sprayDeltaTMaxF, 0, 40, base.sprayDeltaTMaxF));
  const lights = raw?.lightAlerts;
  return {
    gddMode: mode,
    gddModified: raw?.gddModified === true,
    budBreak: bud,
    stageMode,
    thresholds: normalizeThresholds(raw?.thresholds),
    manuals: [...manuals.values()].sort((a, b) => (a.date < b.date ? -1 : 1)),
    frostNotes: notes,
    winklerContext: typeof raw?.winklerContext === "string" ? raw.winklerContext.trim().slice(0, 180) : "",
    sprayWindMin: sprayWindMin <= sprayWindMax ? sprayWindMin : base.sprayWindMin,
    sprayWindMax: sprayWindMin <= sprayWindMax ? sprayWindMax : base.sprayWindMax,
    sprayDeltaTMinF: sprayDeltaTMinF <= sprayDeltaTMaxF ? sprayDeltaTMinF : base.sprayDeltaTMinF,
    sprayDeltaTMaxF: sprayDeltaTMinF <= sprayDeltaTMaxF ? sprayDeltaTMaxF : base.sprayDeltaTMaxF,
    sulfurHeatF: round1(clamp(finite(raw?.sulfurHeatF) ?? base.sulfurHeatF, 70, 140, base.sulfurHeatF)),
    calmWarn: raw?.calmWarn === false ? false : true,
    lightAlerts: {
      mildew: lights?.mildew === true,
      botrytis: lights?.botrytis === true,
    },
  };
}

export function emptyWeatherBook(): WeatherBook {
  return normalizeWeatherBook(DEFAULT_WEATHER_BOOK);
}

function list(raw: unknown): unknown[] {
  return Array.isArray(raw) ? raw : [];
}

/** Open-Meteo daily payload. ET0 follows the precipitation unit (inch or mm). */
export function parseOpenMeteo(raw: unknown): { days: GridDay[]; currentF: number | null } {
  if (!raw || typeof raw !== "object") return { days: [], currentF: null };
  const body = raw as {
    current?: { temperature_2m?: unknown };
    daily_units?: { et0_fao_evapotranspiration?: unknown; wind_speed_10m_max?: unknown };
    daily?: Record<string, unknown>;
  };
  const currentF = finite(body.current?.temperature_2m);
  const daily = body.daily;
  if (!daily || !Array.isArray(daily.time)) return { days: [], currentF };
  const etUnit = typeof body.daily_units?.et0_fao_evapotranspiration === "string" ? body.daily_units.et0_fao_evapotranspiration : "mm";
  const windUnit = typeof body.daily_units?.wind_speed_10m_max === "string" ? body.daily_units.wind_speed_10m_max : "mp/h";
  const max = list(daily.temperature_2m_max);
  const min = list(daily.temperature_2m_min);
  const rain = list(daily.precipitation_sum);
  const et0 = list(daily.et0_fao_evapotranspiration);
  const rh = list(daily.relative_humidity_2m_mean);
  const chance = list(daily.precipitation_probability_max);
  const wind = list(daily.wind_speed_10m_max);
  const days: GridDay[] = [];
  daily.time.forEach((date, index) => {
    if (typeof date !== "string" || !isDateOnly(date)) return;
    const et = finite(et0[index]);
    const gust = finite(wind[index]);
    days.push({
      date,
      tmaxF: finite(max[index]),
      tminF: finite(min[index]),
      precipIn: finite(rain[index]),
      et0Mm: et == null ? null : etUnit === "inch" ? et * 25.4 : et,
      humidityPct: finite(rh[index]),
      rainChancePct: finite(chance[index]),
      windMph: gust == null ? null : windUnit === "km/h" ? gust / 1.609344 : gust,
      source: "open-meteo",
    });
  });
  return { days, currentF };
}

/** AZMet daily API. Penman-Monteith ET0 is millimeters in `eto_pen_mon`. */
export function parseAzmet(raw: unknown): GridDay[] {
  if (!raw || typeof raw !== "object") return [];
  const rows = (raw as { data?: unknown }).data;
  if (!Array.isArray(rows)) return [];
  const days: GridDay[] = [];
  for (const row of rows) {
    if (!row || typeof row !== "object") continue;
    const item = row as Record<string, unknown>;
    const date = typeof item.datetime === "string" ? item.datetime.slice(0, 10) : "";
    if (!isDateOnly(date)) continue;
    days.push({
      date,
      tmaxF: finite(item.temp_air_maxF),
      tminF: finite(item.temp_air_minF),
      precipIn: finite(item.precip_total_in),
      et0Mm: finite(item.eto_pen_mon),
      humidityPct: finite(item.relative_humidity_mean),
      rainChancePct: null,
      windMph: finite(item.wind_spd_max_mph),
      source: "azmet",
    });
  }
  return days;
}

export function mergeDays(parts: readonly (readonly GridDay[])[]): GridDay[] {
  const byDate = new Map<string, GridDay>();
  for (const part of parts) {
    for (const day of part) {
      const prev = byDate.get(day.date);
      if (!prev) {
        byDate.set(day.date, { ...day });
        continue;
      }
      byDate.set(day.date, {
        date: day.date,
        tmaxF: day.tmaxF ?? prev.tmaxF,
        tminF: day.tminF ?? prev.tminF,
        precipIn: day.precipIn ?? prev.precipIn,
        et0Mm: day.et0Mm ?? prev.et0Mm,
        humidityPct: day.humidityPct ?? prev.humidityPct,
        rainChancePct: day.rainChancePct ?? prev.rainChancePct,
        windMph: day.windMph ?? prev.windMph,
        source: day.source === "azmet" ? "azmet" : day.tmaxF != null ? day.source : prev.source,
      });
    }
  }
  return [...byDate.values()].sort((a, b) => (a.date < b.date ? -1 : 1));
}

/** Rows to upsert. Past dates keep stored values when the new row has no temperatures. Forecast dates are today and later. Days absent from `incoming` are not deleted. */
export function daysToStore(stored: readonly GridDay[], incoming: readonly GridDay[], today: string): GridDay[] {
  const have = new Map(stored.map((day) => [day.date.slice(0, 10), day]));
  const out: GridDay[] = [];
  for (const day of incoming) {
    const date = day.date.slice(0, 10);
    const prev = have.get(date);
    if (!prev) {
      out.push({ ...day, date, rainChancePct: date < today ? null : day.rainChancePct });
      continue;
    }
    if (date >= today) {
      out.push({ ...day, date });
      continue;
    }
    if (day.tmaxF == null && day.tminF == null && prev.tmaxF != null && prev.tminF != null) continue;
    out.push({
      date,
      tmaxF: day.tmaxF ?? prev.tmaxF,
      tminF: day.tminF ?? prev.tminF,
      precipIn: day.precipIn ?? prev.precipIn,
      et0Mm: day.et0Mm ?? prev.et0Mm,
      humidityPct: day.humidityPct ?? prev.humidityPct,
      rainChancePct: null,
      windMph: day.windMph ?? prev.windMph,
      source: day.tmaxF != null ? day.source : prev.source,
    });
  }
  return out;
}

/** Archive backfill. AZMET station days and the daily record for yesterday stay. Today is never written from the archive. */
export function archiveDaysToStore(stored: readonly GridDay[], incoming: readonly GridDay[], today: string): GridDay[] {
  const have = new Map(stored.map((day) => [day.date.slice(0, 10), day]));
  const yesterday = shiftDate(today, -1);
  const out: GridDay[] = [];
  for (const day of incoming) {
    const date = day.date.slice(0, 10);
    if (!isDateOnly(date) || date >= today) continue;
    const prev = have.get(date);
    if (prev?.source === "azmet") continue;
    if (date === yesterday && prev && (prev.tmaxF != null || prev.tminF != null || prev.precipIn != null)) continue;
    if (prev && day.tmaxF == null && day.tminF == null && (prev.tmaxF != null || prev.tminF != null)) continue;
    out.push({
      date,
      tmaxF: day.tmaxF ?? prev?.tmaxF ?? null,
      tminF: day.tminF ?? prev?.tminF ?? null,
      precipIn: day.precipIn ?? prev?.precipIn ?? null,
      et0Mm: day.et0Mm ?? prev?.et0Mm ?? null,
      humidityPct: day.humidityPct ?? prev?.humidityPct ?? null,
      rainChancePct: prev?.rainChancePct ?? null,
      windMph: day.windMph ?? prev?.windMph ?? null,
      source: "open-meteo",
    });
  }
  return out;
}

function correctPair(tmax: number | null, tmin: number | null): { tmaxF: number | null; tminF: number | null } {
  let max = tmax;
  let min = tmin;
  if (max != null && min != null && min > max) {
    const swap = max;
    max = min;
    min = swap;
  }
  if (max != null && min != null && max >= 50 && min <= 20 && max - min >= 40) {
    const asF = min * 9 / 5 + 32;
    if (asF < max - 5 && asF >= 25 && asF <= 80) min = Math.round(asF * 10) / 10;
  }
  return { tmaxF: max, tminF: min };
}

export function resolveDays(grid: readonly GridDay[], manuals: readonly ManualWeather[]): ResolvedDay[] {
  const byDate = new Map(grid.map((day) => [day.date, day]));
  for (const manual of manuals) byDate.set(manual.date, byDate.get(manual.date) ?? blankGrid(manual.date));
  const manualByDate = new Map(manuals.map((manual) => [manual.date, manual]));
  return [...byDate.values()]
    .sort((a, b) => (a.date < b.date ? -1 : 1))
    .map((day) => {
      const manual = manualByDate.get(day.date);
      const temps = correctPair(day.tmaxF, manual?.lowF != null ? manual.lowF : day.tminF);
      return {
        ...day,
        tmaxF: temps.tmaxF,
        tminF: temps.tminF,
        precipIn: manual?.rainIn != null ? manual.rainIn : day.precipIn,
        windMph: manual?.windMph != null ? manual.windMph : day.windMph,
        hail: manual?.hail === true,
        note: manual?.note ?? "",
        rainManual: manual?.rainIn != null,
        lowManual: manual?.lowF != null,
        windManual: manual?.windMph != null,
      };
    });
}

function blankGrid(date: string): GridDay {
  return {
    date,
    tmaxF: null,
    tminF: null,
    precipIn: null,
    et0Mm: null,
    humidityPct: null,
    rainChancePct: null,
    windMph: null,
    source: "open-meteo",
  };
}

/** Hide chances under 30%. Otherwise round to the nearest 5. */
export function rainChanceLabel(pct: number | null): number | null {
  if (pct == null || !Number.isFinite(pct) || pct < 30) return null;
  return Math.round(pct / 5) * 5;
}

export function weekdayLabel(date: string, today: string): string {
  if (date === today) return "Today";
  const [y, m, d] = date.split("-").map(Number);
  const utc = new Date(Date.UTC(y, m - 1, d));
  return WEEKDAYS[utc.getUTCDay()] ?? "";
}

export function forecastStrip(days: readonly ResolvedDay[], today: string): ResolvedDay[] {
  const byDate = new Map(days.map((day) => [day.date, day]));
  const strip: ResolvedDay[] = [];
  for (let i = 0; i < 7; i += 1) {
    const date = shiftDate(today, i);
    const found = byDate.get(date);
    strip.push(found ?? { ...blankGrid(date), hail: false, note: "", rainManual: false, lowManual: false, windManual: false });
  }
  return strip;
}

/** Label and data for a calendar day: recorded for past, forecast for today/future. */
export function dayWeatherForCalendar(
  date: string,
  today: string,
  stored: ResolvedDay | undefined,
): { label: "Recorded" | "Forecast" | "No weather recorded"; temps: { tmaxF: number | null; tminF: number | null }; precipIn: number | null } {
  if (date < today) {
    if (!stored || (stored.tmaxF == null && stored.tminF == null && (stored.precipIn == null || stored.precipIn === 0))) {
      return { label: "No weather recorded", temps: { tmaxF: null, tminF: null }, precipIn: null };
    }
    return { label: "Recorded", temps: { tmaxF: stored.tmaxF, tminF: stored.tminF }, precipIn: stored.precipIn };
  }
  return { label: "Forecast", temps: { tmaxF: stored?.tmaxF ?? null, tminF: stored?.tminF ?? null }, precipIn: stored?.precipIn ?? null };
}

/** The figures the Home weather card shows. Sample highs and lows stay inside weekStrip. */
export function homeForecastView(input: {
  doc: { property?: string } | null | undefined;
  days: readonly ResolvedDay[];
  today: string;
  hour: number;
  currentF: number | null;
}): { shownF: number | null; high: number | null; low: number | null; strip: WeekDay[]; sample: boolean } {
  const strip = weekStrip(input.doc, input.days, input.today);
  const todayDay = strip[0];
  const sampleDay = input.doc?.property === "Sample data" && todayDay?.sample === true;
  const pair = !!todayDay && todayDay.tmaxF != null && todayDay.tminF != null && (sampleDay || todayDay.sample !== true);
  const shownF = input.currentF ?? (pair && todayDay ? feltTempF(todayDay.tminF!, todayDay.tmaxF!, input.hour) : null);
  return {
    shownF,
    high: todayDay?.tmaxF ?? null,
    low: todayDay?.tminF ?? null,
    strip,
    sample: strip.some((day) => day.sample),
  };
}

export function observedThrough(today: string, hour: number): string {
  return hour >= 18 ? today : shiftDate(today, -1);
}

export function stageOn(date: string, book: WeatherBook): WeatherStage {
  if (book.stageMode !== "auto") return book.stageMode;
  if (book.budBreak && isDateOnly(book.budBreak) && date >= book.budBreak && date < shiftDate(book.budBreak, 21)) return "bud";
  const month = Number(date.slice(5, 7));
  if (month === 12 || month === 1 || month === 2) return "winter";
  if (month === 3) return "bud";
  if (month === 4 || month === 5) return "shoot";
  if (month === 9 || month === 10 || month === 11) return "fall";
  return "season";
}

/** Base 50 °F. Modified form caps the high at 86 and floors the low at 50. Daily value is rounded to 0.1. */
export function dailyGdd(tmaxF: number, tminF: number, modified: boolean): number {
  let max = tmaxF;
  let min = tminF;
  if (modified) {
    max = Math.min(max, 86);
    min = Math.max(min, 50);
  }
  const raw = Math.max(0, (max + min) / 2 - 50);
  return round1(raw);
}

export function gddStart(year: number, book: WeatherBook): string | null {
  if (book.gddMode === "jan1") return `${year}-01-01`;
  if (book.gddMode === "apr1") return `${year}-04-01`;
  if (!book.budBreak || !isDateOnly(book.budBreak)) return null;
  const monthDay = book.budBreak.slice(5);
  const date = `${year}-${monthDay}`;
  return isDateOnly(date) ? date : `${year}-02-28`;
}

export type GddReport = {
  mode: GddMode;
  modified: boolean;
  start: string | null;
  through: string;
  total: number | null;
  plain: number | null;
  vineUsable: number | null;
  lastYear: number | null;
  lastYearPlain: number | null;
  lastYearVine: number | null;
  winkler: number | null;
  winklerThrough: string | null;
  winklerFinal: boolean;
  lastYearWinkler: number | null;
  region: "I" | "II" | "III" | "IV" | "V" | null;
  lastRegion: "I" | "II" | "III" | "IV" | "V" | null;
};

export function winklerRegion(total: number): "I" | "II" | "III" | "IV" | "V" {
  const n = Math.round(total);
  if (n <= 2500) return "I";
  if (n <= 3000) return "II";
  if (n <= 3500) return "III";
  if (n <= 4000) return "IV";
  return "V";
}

export function regionText(region: "I" | "II" | "III" | "IV" | "V"): string {
  if (region === "I") return "I · up to 2,500";
  if (region === "II") return "II · 2,501–3,000";
  if (region === "III") return "III · 3,001–3,500";
  if (region === "IV") return "IV · 3,501–4,000";
  return "V · over 4,000";
}

function sumGdd(days: readonly ResolvedDay[], start: string, end: string, modified: boolean): number | null {
  if (!isDateOnly(start) || !isDateOnly(end) || start > end) return null;
  let total = 0;
  let any = false;
  for (const day of days) {
    if (day.date < start || day.date > end) continue;
    const high = validTemp(day.tmaxF);
    const low = validTemp(day.tminF);
    if (high == null || low == null) continue;
    total += dailyGdd(high, low, modified);
    any = true;
  }
  return any ? total : null;
}

export function gddReport(days: readonly ResolvedDay[], book: WeatherBook, today: string, hour: number): GddReport {
  const through = observedThrough(today, hour);
  const year = Number(today.slice(0, 4));
  const start = gddStart(year, book);
  const lastStart = start ? shiftYear(start, -1) : null;
  const lastThrough = shiftYear(through, -1);
  const winklerStart = `${year}-04-01`;
  const winklerEnd = through < `${year}-10-31` ? through : `${year}-10-31`;
  const winklerFinal = through >= `${year}-10-31`;
  const lastWinklerStart = `${year - 1}-04-01`;
  const lastWinklerEnd = `${year - 1}-10-31`;
  const total = start ? sumGdd(days, start, through, book.gddModified) : null;
  const plain = start ? sumGdd(days, start, through, false) : null;
  const vineUsable = start ? sumGdd(days, start, through, true) : null;
  const lastYear = lastStart ? sumGdd(days, lastStart, lastThrough, book.gddModified) : null;
  const lastYearPlain = lastStart ? sumGdd(days, lastStart, lastThrough, false) : null;
  const lastYearVine = lastStart ? sumGdd(days, lastStart, lastThrough, true) : null;
  const winkler = through >= winklerStart ? sumGdd(days, winklerStart, winklerEnd, true) : null;
  const lastWinklerSame = shiftYear(winklerEnd, -1);
  const lastYearWinkler = sumGdd(days, lastWinklerStart, lastWinklerSame < lastWinklerStart ? lastWinklerStart : lastWinklerSame, true);
  return {
    mode: book.gddMode,
    modified: book.gddModified,
    start,
    through,
    total,
    plain,
    vineUsable,
    lastYear,
    lastYearPlain,
    lastYearVine,
    winkler,
    winklerThrough: through >= winklerStart ? winklerEnd : null,
    winklerFinal,
    lastYearWinkler,
    region: winkler == null ? null : winklerRegion(winkler),
    lastRegion: lastYearWinkler == null ? null : winklerRegion(lastYearWinkler),
  };
}

export function wholeGdd(total: number | null): string {
  if (total == null) return "–";
  return Math.round(total).toLocaleString("en-US");
}

export type AlertLevel = "critical" | "warn" | "info";
export type AlertKind =
  | "shutdown"
  | "frost-critical"
  | "bud-injury"
  | "hard-freeze"
  | "season-end"
  | "sunburn"
  | "frost-warn"
  | "monsoon"
  | "rain";

export type WeatherAlert = {
  id: string;
  kind: AlertKind;
  level: AlertLevel;
  date: string;
  title: string;
  detail: string;
};

const ALERT_RANK: Record<AlertKind, number> = {
  shutdown: 0,
  "frost-critical": 1,
  "bud-injury": 2,
  "hard-freeze": 3,
  "season-end": 4,
  sunburn: 5,
  "frost-warn": 6,
  monsoon: 7,
  rain: 8,
};

function tempPhrase(f: number, settings?: BookSettings): string {
  if (!settings || settings.tempUnit === "F") return `${Math.round(f)}°F`;
  return `${Math.round(fToTemp(f, "C"))}°C`;
}

export function buildAlerts(
  days: readonly ResolvedDay[],
  book: WeatherBook,
  today: string,
  hour: number,
  settings?: BookSettings,
): WeatherAlert[] {
  const start = shiftDate(today, -1);
  const end = shiftDate(today, 6);
  const alerts: WeatherAlert[] = [];
  const t = book.thresholds;
  for (const day of days) {
    if (day.date < start || day.date > end) continue;
    const stage = stageOn(day.date, book);
    const recorded = day.date < today || (day.date === today && hour >= 18);
    const when = recorded ? "recorded" : "forecast";
    if (day.tminF != null) {
      const low = day.tminF;
      if (stage === "winter" && low <= t.winterHighF) {
        const below = low < t.winterLowF;
        alerts.push({
          id: `bud-injury:${day.date}`,
          kind: "bud-injury",
          level: "critical",
          date: day.date,
          title: "Bud injury risk",
          detail: `${when} low ${tempPhrase(low, settings)} is ${below ? "below" : "in"} the winter band (${Math.round(t.winterLowF)}–${Math.round(t.winterHighF)} °F).`,
        });
      } else if (stage === "fall" && low <= t.hardFreezeF) {
        alerts.push({
          id: `hard-freeze:${day.date}`,
          kind: "hard-freeze",
          level: "critical",
          date: day.date,
          title: "Hard freeze",
          detail: `${when} low ${tempPhrase(low, settings)}. At or under ${Math.round(t.hardFreezeF)} °F.`,
        });
      } else if (stage === "fall" && low <= t.fallEndF) {
        alerts.push({
          id: `season-end:${day.date}`,
          kind: "season-end",
          level: "warn",
          date: day.date,
          title: "Season-ending freeze",
          detail: `${when} low ${tempPhrase(low, settings)}. ${Math.round(t.fallEndF)} °F ends the season.`,
        });
      } else if ((stage === "bud" && low <= t.frostBudF) || (stage === "shoot" && low <= t.frostShootF)) {
        alerts.push({
          id: `frost-critical:${day.date}`,
          kind: "frost-critical",
          level: "critical",
          date: day.date,
          title: stage === "bud" ? "Critical frost at bud break" : "Critical frost at shoots",
          detail: `${when} low ${tempPhrase(low, settings)}.`,
        });
      } else if (stage !== "winter" && low <= t.frostWarnF) {
        alerts.push({
          id: `frost-warn:${day.date}`,
          kind: "frost-warn",
          level: "warn",
          date: day.date,
          title: "Frost warning",
          detail: `${when} low ${tempPhrase(low, settings)}. Warns at ${Math.round(t.frostWarnF)} °F.`,
        });
      }
    }
    if (day.tmaxF != null && day.tmaxF >= t.heatShutdownF) {
      alerts.push({
        id: `shutdown:${day.date}`,
        kind: "shutdown",
        level: "critical",
        date: day.date,
        title: "Heat shutdown",
        detail: `${when} high ${tempPhrase(day.tmaxF, settings)}. At or over ${Math.round(t.heatShutdownF)} °F.`,
      });
    } else if (day.tmaxF != null && day.tmaxF >= t.heatSunburnF) {
      alerts.push({
        id: `sunburn:${day.date}`,
        kind: "sunburn",
        level: "warn",
        date: day.date,
        title: "Sunburn heat",
        detail: `${when} high ${tempPhrase(day.tmaxF, settings)}. At or over ${Math.round(t.heatSunburnF)} °F.`,
      });
    }
    const month = Number(day.date.slice(5, 7));
    const wet = (day.precipIn != null && day.precipIn >= 0.01) || (rainChanceLabel(day.rainChancePct) != null);
    if (month >= 7 && month <= 9 && day.humidityPct != null && day.humidityPct >= t.monsoonRhPct && wet) {
      alerts.push({
        id: `monsoon:${day.date}`,
        kind: "monsoon",
        level: "warn",
        date: day.date,
        title: "Monsoon day",
        detail: `Humidity ${Math.round(day.humidityPct)}% with rain. Mildew and rot risk.`,
      });
    }
    const chance = rainChanceLabel(day.rainChancePct);
    const heavy = day.precipIn != null && day.precipIn >= t.rainIn;
    if (heavy || (chance != null && chance >= t.rainChancePct)) {
      const amount = heavy ? `${day.precipIn!.toFixed(2)} in ${when}` : `${chance}% chance`;
      alerts.push({
        id: `rain:${day.date}`,
        kind: "rain",
        level: "info",
        date: day.date,
        title: "Rain",
        detail: amount,
      });
    }
  }
  const best = new Map<AlertKind, WeatherAlert>();
  for (const alert of alerts) {
    const prev = best.get(alert.kind);
    if (!prev || alert.date < prev.date) best.set(alert.kind, alert);
  }
  return [...best.values()].sort((a, b) => ALERT_RANK[a.kind] - ALERT_RANK[b.kind] || (a.date < b.date ? -1 : 1));
}

/** Humidity-with-rain line for the Weather page. Off unless a light alert is on. Never for Home. */
export function lightRiskLine(days: readonly ResolvedDay[], book: WeatherBook, today: string, hour: number): string | null {
  if (book.lightAlerts?.mildew !== true && book.lightAlerts?.botrytis !== true) return null;
  const hit = buildAlerts(days, book, today, hour).find((alert) => alert.kind === "monsoon");
  return hit ? hit.detail : null;
}

export type FrostEvent = {
  date: string;
  lowF: number;
  kind: AlertKind;
  title: string;
  note: string;
};

export function frostEvents(days: readonly ResolvedDay[], book: WeatherBook, today: string, hour: number): FrostEvent[] {
  const through = observedThrough(today, hour);
  const events: FrostEvent[] = [];
  const notes = new Map(book.frostNotes.map((note) => [note.date, note.note]));
  for (const day of days) {
    if (day.date > through || day.tminF == null) continue;
    const stage = stageOn(day.date, book);
    const low = day.tminF;
    const t = book.thresholds;
    let kind: AlertKind | null = null;
    let title = "";
    if (stage === "winter" && low <= t.winterHighF) {
      kind = "bud-injury";
      title = "Bud injury";
    } else if (stage === "fall" && low <= t.hardFreezeF) {
      kind = "hard-freeze";
      title = "Hard freeze";
    } else if (stage === "fall" && low <= t.fallEndF) {
      kind = "season-end";
      title = "Season-ending freeze";
    } else if (stage === "bud" && low <= t.frostBudF) {
      kind = "frost-critical";
      title = "Critical at bud break";
    } else if (stage === "shoot" && low <= t.frostShootF) {
      kind = "frost-critical";
      title = "Critical at shoots";
    } else if (stage !== "winter" && low <= t.frostWarnF) {
      kind = "frost-warn";
      title = "Frost";
    }
    if (!kind) continue;
    events.push({ date: day.date, lowF: low, kind, title, note: notes.get(day.date) ?? "" });
  }
  return events.sort((a, b) => (a.date < b.date ? 1 : -1));
}

export type DiseaseLevel = "low" | "moderate" | "high" | "unknown";

export type DiseaseReport = {
  powdery: DiseaseLevel;
  powderyDetail: string;
  downy: DiseaseLevel;
  downyDetail: string;
};

/** Daily stand-in when hourly temperatures are not stored. Capped at moderate. */
export function diseasePressure(days: readonly ResolvedDay[], today: string, hour: number): DiseaseReport {
  const through = observedThrough(today, hour);
  const start = shiftDate(through, -6);
  const window = days.filter((day) => day.date >= start && day.date <= through);
  if (window.length === 0) {
    return {
      powdery: "unknown",
      powderyDetail: "No stored days yet.",
      downy: "unknown",
      downyDetail: "No stored days yet.",
    };
  }
  let mild = 0;
  let scored = 0;
  let hot = false;
  let missing = false;
  for (const day of window) {
    if (day.tmaxF == null || day.tminF == null) {
      missing = true;
      continue;
    }
    scored += 1;
    if (day.tmaxF >= 95) {
      hot = true;
      continue;
    }
    const mean = (day.tmaxF + day.tminF) / 2;
    if (mean >= 70 && mean <= 85) mild += 1;
  }
  let powdery: DiseaseLevel = scored === 0 ? "unknown" : mild >= 3 && !hot ? "moderate" : mild >= 1 && !hot ? "low" : "low";
  if (hot) powdery = "low";
  const powderyDetail = scored === 0
    ? "High and low were missing, so powdery was not scored."
    : hot
      ? "Low confidence. A high near or above 95 °F suppresses powdery mildew. Daily data only, not hours at 70–85 °F."
      : `Low confidence. ${mild} of ${scored} days averaged 70–85 °F. Capped at moderate without hourly counts.`;

  let downy: DiseaseLevel = "low";
  let wetDay: ResolvedDay | null = null;
  let sawRain = false;
  for (const day of window) {
    if (day.precipIn == null) {
      missing = true;
      continue;
    }
    if (day.precipIn >= 0.05) sawRain = true;
    const warm = day.tminF != null && day.tminF >= 50;
    if (day.precipIn >= 0.05 && warm) wetDay = day;
  }
  if (wetDay) downy = "moderate";
  const downyDetail = wetDay
    ? `Low confidence. ${formatDay(wetDay.date)} had ${wetDay.precipIn?.toFixed(2)} in. Downy needs rain or leaf wetness. Capped at moderate without hourly wetness.`
    : sawRain
      ? "Rain fell, but the nights were cool. Low confidence without leaf-wetness hours."
      : missing
        ? "Low confidence. Rain was missing on some days, so downy stays low."
        : "No rain in the last 7 days. Downy needs rain or leaf wetness.";
  return { powdery, powderyDetail, downy, downyDetail };
}

export type DayExtreme = { date: string; f: number };

export type MonthStats = {
  month: number;
  label: string;
  days: ResolvedDay[];
  hottest: DayExtreme | null;
  coldest: DayExtreme | null;
  rainIn: number;
  wetDays: number;
};

export type YearStats = {
  year: number;
  months: MonthStats[];
  hottest: DayExtreme | null;
  coldest: DayExtreme | null;
  rainIn: number;
  wetDays: number;
  axisMin: number;
  axisMax: number;
  hiddenToday: boolean;
};

export function bookDays(days: readonly ResolvedDay[], year: number, today: string, hour: number): { included: ResolvedDay[]; hiddenToday: boolean } {
  const hiddenToday = hour < 18 && today.startsWith(String(year));
  const included = days.filter((day) => {
    if (!day.date.startsWith(`${year}-`)) return false;
    if (day.date > today) return false;
    if (hiddenToday && day.date === today) return false;
    return true;
  });
  return { included, hiddenToday };
}

function extreme(days: readonly ResolvedDay[], pick: "hot" | "cold"): DayExtreme | null {
  let best: DayExtreme | null = null;
  for (const day of days) {
    const f = validTemp(pick === "hot" ? day.tmaxF : day.tminF);
    if (f == null) continue;
    if (!best || (pick === "hot" ? f > best.f : f < best.f) || (f === best.f && day.date < best.date)) {
      best = { date: day.date, f };
    }
  }
  return best;
}

export function yearStats(days: readonly ResolvedDay[], year: number, today: string, hour: number): YearStats {
  const { included, hiddenToday } = bookDays(days, year, today, hour);
  const months: MonthStats[] = [];
  for (let month = 1; month <= 12; month += 1) {
    const key = `${year}-${String(month).padStart(2, "0")}`;
    const rows = included.filter((day) => day.date.startsWith(key));
    if (rows.length === 0) continue;
    let rainIn = 0;
    let wetDays = 0;
    for (const day of rows) {
      const precip = validPrecip(day.precipIn);
      if (precip == null) continue;
      rainIn += precip;
      if (precip >= 0.01) wetDays += 1;
    }
    months.push({
      month,
      label: MONTHS[month - 1],
      days: rows,
      hottest: extreme(rows, "hot"),
      coldest: extreme(rows, "cold"),
      rainIn,
      wetDays,
    });
  }
  let rainIn = 0;
  let wetDays = 0;
  for (const day of included) {
    const precip = validPrecip(day.precipIn);
    if (precip == null) continue;
    rainIn += precip;
    if (precip >= 0.01) wetDays += 1;
  }
  let axisMin = 15;
  let axisMax = 115;
  for (const day of included) {
    const low = validTemp(day.tminF);
    const high = validTemp(day.tmaxF);
    if (low != null) axisMin = Math.min(axisMin, Math.floor(low));
    if (high != null) axisMax = Math.max(axisMax, Math.ceil(high));
  }
  return {
    year,
    months,
    hottest: extreme(included, "hot"),
    coldest: extreme(included, "cold"),
    rainIn,
    wetDays,
    axisMin,
    axisMax,
    hiddenToday,
  };
}

export function toWaterDays(days: readonly ResolvedDay[]): { date: string; et0Mm: number | null; precipMm: number | null }[] {
  return days.map((day) => ({
    date: day.date,
    et0Mm: day.et0Mm,
    precipMm: day.precipIn == null ? null : day.precipIn * 25.4,
  }));
}

export function showTemp(f: number | null, unit: BookSettings["tempUnit"], digits = 0): string {
  if (f == null || !Number.isFinite(f)) return "–";
  const shown = fToTemp(f, unit);
  const factor = 10 ** digits;
  const rounded = Math.round(shown * factor) / factor;
  return `${rounded.toFixed(digits)}°`;
}

/** Quiet Arizona stand-in when the archive has no day. Not written over a stored row. */
export function sampleArizonaDay(iso: string): { tminF: number; tmaxF: number; precipIn: number } {
  const month = Number(iso.slice(5, 7));
  const day = Number(iso.slice(8, 10));
  const year = Number(iso.slice(0, 4));
  const doy = Math.max(0, Math.round((Date.UTC(year, month - 1, day) - Date.UTC(year, 0, 1)) / 86_400_000));
  const wave = Math.sin(((doy - 109) / 365) * Math.PI * 2);
  const wobble = ((day * 3 + month * 5 + (year % 7)) % 7) - 3;
  const high = Math.round(78 + wave * 16 + wobble);
  const low = Math.round(high - 30 + ((day + month) % 5) - 2);
  const monsoon = month >= 7 && month <= 9 && [3, 7, 12, 16, 21, 28].includes(day);
  const winter = (month === 12 || month <= 2) && day % 11 === 0;
  let precip = 0;
  if (monsoon) precip = Math.round((0.18 + (day % 5) * 0.1) * 100) / 100;
  else if (winter) precip = 0.08;
  return { tminF: low, tmaxF: high, precipIn: precip };
}

export type WeekDay = ResolvedDay & { sample: boolean };

/** The next 7 days. Synthetic highs and lows exist only on a Sample data field. */
export function weekStrip(
  doc: { property?: string } | null | undefined,
  days: readonly ResolvedDay[],
  today: string,
): WeekDay[] {
  const sampleField = doc?.property === "Sample data";
  return forecastStrip(days, today).map((day) => {
    if (day.tmaxF != null && day.tminF != null) return { ...day, sample: false };
    if (sampleField && day.tmaxF == null && day.tminF == null) {
      const sample = sampleArizonaDay(day.date);
      return {
        ...day,
        tmaxF: sample.tmaxF,
        tminF: sample.tminF,
        precipIn: day.precipIn ?? sample.precipIn,
        rainChancePct: day.rainChancePct ?? (sample.precipIn >= 0.05 ? 60 : 0),
        sample: true,
      };
    }
    return { ...day, sample: false };
  });
}

/** One line under Today when a real field has no stored highs or lows. Null when the strip has numbers. */
export function weatherEmptyLine(
  doc: {
    property?: string;
    lat?: number | null;
    lon?: number | null;
    weatherZip?: string | null;
    weatherPoint?: { kind: string } | null;
  } | null,
  days: readonly { tmaxF: number | null; tminF: number | null }[],
  note: string,
  signedIn: boolean,
): string | null {
  if (!doc || doc.property === "Sample data") return null;
  if (days.some((day) => day.tmaxF != null || day.tminF != null)) return null;
  if (!signedIn) return "Sign in to load weather.";
  const zip = (doc.weatherZip ?? "").trim();
  const stationed = !!doc.weatherPoint && doc.weatherPoint.kind !== "grid";
  if (doc.lat == null && doc.lon == null && !zip && !stationed) return "Add a ZIP or station in Edit field.";
  const text = note.trim();
  return text || null;
}

export function feltTempF(low: number, high: number, hour: number): number {
  const lift = hour < 6 || hour >= 21 ? 0.15 : hour < 10 ? 0.4 : hour < 16 ? 0.85 : 0.45;
  return Math.round(low + (high - low) * lift);
}

/** Calendar year, or Jul–Jun named by the start year south of the equator. Same cut as seasonOf. */
function seasonYear(date: string, lat: number | null | undefined): number {
  const year = Number(date.slice(0, 4));
  if (typeof lat === "number" && lat < 0) return Number(date.slice(5, 7)) >= 7 ? year : year - 1;
  return year;
}

function daysBetween(from: string, to: string): number {
  const [y, m, d] = from.split("-").map(Number);
  const [y2, m2, d2] = to.split("-").map(Number);
  return Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y, m - 1, d)) / 86400000);
}

/** Northern spring ends at Jul 1. South of the equator the season is mirrored, so the cut is Jan 1. */
function seasonWindow(season: number, lat: number | null | undefined): { start: string; end: string; cut: string } {
  if (typeof lat === "number" && lat < 0) {
    return { start: `${season}-07-01`, end: `${season + 1}-06-30`, cut: `${season + 1}-01-01` };
  }
  return { start: `${season}-01-01`, end: `${season}-12-31`, cut: `${season}-07-01` };
}

const SHORT_MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export type CatchTag = "Freeze" | "Frost" | "Hot" | "Wet";

/** One tag. Freeze, then Frost, then Hot, then Wet. No wind tag. */
export function catchTag(
  day: { tminF: number | null; tmaxF: number | null; precipIn: number | null },
  thresholds: AlertThresholds,
): CatchTag | null {
  if (day.tminF != null && day.tminF <= thresholds.hardFreezeF) return "Freeze";
  if (day.tminF != null && day.tminF <= thresholds.frostWarnF) return "Frost";
  if (day.tmaxF != null && day.tmaxF >= thresholds.heatSunburnF) return "Hot";
  if (day.precipIn != null && day.precipIn >= thresholds.rainIn) return "Wet";
  return null;
}

export function catchDayName(date: string): string {
  const [y, m, d] = date.split("-").map(Number);
  const utc = new Date(Date.UTC(y, m - 1, d));
  return `${WEEKDAYS[utc.getUTCDay()] ?? ""} ${d}`;
}

export type LookRow = {
  date: string;
  missing: boolean;
  tminF: number | null;
  tmaxF: number | null;
  precipIn: number | null;
  tag: CatchTag | null;
};

export type LookWindow = {
  span: 7 | 14;
  rainIn: number | null;
  rainFrom: "gauge" | "area";
  waterIn: number | null;
  waterFrom: "station" | "area";
  coldest: { date: string; f: number } | null;
  scaleMin: number | null;
  scaleMax: number | null;
  rows: LookRow[];
};

/** Last N archived days, newest first. A day the archive does not have stays missing. No sample fill. */
export function lookWindow(
  days: readonly ResolvedDay[],
  today: string,
  span: 7 | 14,
  thresholds: AlertThresholds,
  point: WeatherPoint | null | undefined,
): LookWindow {
  const byDate = new Map(days.map((day) => [day.date.slice(0, 10), day]));
  const rows: LookRow[] = [];
  let rain = 0;
  let rainAny = false;
  let gauge = false;
  let et0 = 0;
  let etAny = false;
  let coldest: { date: string; f: number } | null = null;
  let scaleMin: number | null = null;
  let scaleMax: number | null = null;
  for (let i = 0; i < span; i += 1) {
    const date = shiftDate(today, -i);
    const found = byDate.get(date);
    if (!found) {
      rows.push({ date, missing: true, tminF: null, tmaxF: null, precipIn: null, tag: null });
      continue;
    }
    if (found.rainManual) gauge = true;
    const precip = validPrecip(found.precipIn);
    if (precip != null) {
      rain += precip;
      rainAny = true;
    }
    if (found.et0Mm != null) {
      et0 += found.et0Mm;
      etAny = true;
    }
    if (found.tminF != null && (coldest == null || found.tminF < coldest.f)) coldest = { date, f: found.tminF };
    if (found.tminF != null && found.tmaxF != null) {
      scaleMin = scaleMin == null ? found.tminF : Math.min(scaleMin, found.tminF);
      scaleMax = scaleMax == null ? found.tmaxF : Math.max(scaleMax, found.tmaxF);
    }
    rows.push({
      date,
      missing: false,
      tminF: found.tminF,
      tmaxF: found.tmaxF,
      precipIn: found.precipIn,
      tag: catchTag(found, thresholds),
    });
  }
  const stationed = point?.kind === "azmet" || point?.kind === "asos";
  return {
    span,
    rainIn: rainAny ? rain : null,
    rainFrom: gauge ? "gauge" : "area",
    waterIn: etAny ? et0 / MM_PER_IN : null,
    waterFrom: stationed ? "station" : "area",
    coldest,
    scaleMin,
    scaleMax,
    rows,
  };
}

export function weatherSourceChip(point: WeatherPoint | null | undefined): { station: boolean; name: string } {
  if (point?.kind === "azmet") return { station: true, name: azmetById(point.id)?.name || "Station" };
  if (point?.kind === "asos") return { station: true, name: point.name || "Station" };
  return { station: false, name: "Area" };
}

export type SeasonMark = {
  season: number;
  springFreeze: string | null;
  budbreak: string | null;
  hotDays: number | null;
  heat: number | null;
  rainIn: number | null;
  fallFreeze: string | null;
};

export type GddChartPoint = { index: number; total: number };

export type SeasonCatchup = {
  hotLabel: string;
  heatLabel: string;
  since: string;
  ahead: number | null;
  budbreakDelta: number | null;
  note: string | null;
  thisSeason: SeasonMark;
  lastSeason: SeasonMark;
  span: number;
  ticks: { index: number; label: string }[];
  thisLine: GddChartPoint[];
  lastLine: GddChartPoint[];
  thisYear: number;
  lastYear: number;
};

function monthDayLabel(date: string): string {
  const month = Number(date.slice(5, 7));
  const day = Number(date.slice(8, 10));
  return `${SHORT_MONTHS[month - 1] ?? ""} ${day}`;
}

function markSeason(
  days: readonly ResolvedDay[],
  phenology: readonly { kind: string; date: string }[],
  thresholds: AlertThresholds,
  season: number,
  through: string,
  lat: number | null | undefined,
): Omit<SeasonMark, "heat"> {
  const bounds = seasonWindow(season, lat);
  const end = through < bounds.end ? through : bounds.end;
  let springFreeze: string | null = null;
  let fallFreeze: string | null = null;
  let hotDays: number | null = null;
  let rainIn: number | null = null;
  let rain = 0;
  for (const day of days) {
    const date = day.date.slice(0, 10);
    if (date < bounds.start || date > end) continue;
    const low = validTemp(day.tminF);
    const high = validTemp(day.tmaxF);
    if (low != null && low <= thresholds.hardFreezeF && date < bounds.cut) {
      if (springFreeze == null || date > springFreeze) springFreeze = date;
    }
    if (low != null && low <= thresholds.fallEndF && date >= bounds.cut) {
      if (fallFreeze == null || date < fallFreeze) fallFreeze = date;
    }
    if (high != null) hotDays = (hotDays ?? 0) + (high >= thresholds.heatSunburnF ? 1 : 0);
    const precip = validPrecip(day.precipIn);
    if (precip != null) {
      rain += precip;
      rainIn = rain;
    }
  }
  let budbreak: string | null = null;
  for (const entry of phenology) {
    if (entry.kind !== "budbreak" || !isDateOnly(entry.date)) continue;
    if (seasonYear(entry.date, lat) !== season) continue;
    if (entry.date > through) continue;
    if (budbreak == null || entry.date < budbreak) budbreak = entry.date;
  }
  return { season, springFreeze, budbreak, hotDays, rainIn, fallFreeze };
}

function cumulativeLine(days: readonly ResolvedDay[], start: string, end: string, modified: boolean): GddChartPoint[] {
  if (!isDateOnly(start) || !isDateOnly(end) || start > end) return [];
  const byDate = new Map(days.map((day) => [day.date.slice(0, 10), day]));
  const line: GddChartPoint[] = [];
  let total = 0;
  let any = false;
  let date = start;
  let guard = 0;
  while (date <= end && guard < 400) {
    const day = byDate.get(date);
    const high = validTemp(day?.tmaxF ?? null);
    const low = validTemp(day?.tminF ?? null);
    if (high != null && low != null) {
      total += dailyGdd(high, low, modified);
      any = true;
    }
    if (any) line.push({ index: daysBetween(start, date), total });
    date = shiftDate(date, 1);
    guard += 1;
  }
  return line;
}

function monthTicks(start: string, end: string): { index: number; label: string }[] {
  const ticks: { index: number; label: string }[] = [];
  let date = start;
  let guard = 0;
  while (date <= end && guard < 400) {
    if (date === start || date.slice(8, 10) === "01") {
      const month = Number(date.slice(5, 7));
      ticks.push({ index: daysBetween(start, date), label: SHORT_MONTHS[month - 1] ?? "" });
    }
    date = shiftDate(date, 1);
    guard += 1;
  }
  return ticks;
}

function catchupNote(ahead: number | null, budbreakDelta: number | null): string | null {
  const parts: string[] = [];
  if (ahead != null && ahead !== 0) {
    const n = Math.abs(ahead).toLocaleString("en-US");
    parts.push(`${n} ${ahead > 0 ? "ahead of" : "behind"} last year.`);
  }
  if (budbreakDelta != null && budbreakDelta !== 0) {
    const n = Math.abs(budbreakDelta);
    parts.push(`Budbreak came ${n} ${n === 1 ? "day" : "days"} ${budbreakDelta < 0 ? "earlier" : "later"}.`);
  }
  return parts.length ? parts.join(" ") : null;
}

/** This season against last. Heat units are gddReport. Freezes use the Jul 1 cut (Jan 1 south). */
export function seasonCatchup(
  days: readonly ResolvedDay[],
  book: WeatherBook,
  phenology: readonly { kind: string; date: string }[],
  today: string,
  hour: number,
  lat: number | null | undefined,
): SeasonCatchup {
  const through = observedThrough(today, hour);
  const season = seasonYear(today, lat);
  const lastThrough = shiftYear(through, -1);
  const report = gddReport(days, book, today, hour);
  const hotAt = Math.round(book.thresholds.heatSunburnF);
  const since = report.start ? monthDayLabel(report.start) : "";
  const current = markSeason(days, phenology, book.thresholds, season, through, lat);
  const previous = markSeason(days, phenology, book.thresholds, season - 1, lastThrough, lat);
  const roundedNow = report.total == null ? null : Math.round(report.total);
  const roundedThen = report.lastYear == null ? null : Math.round(report.lastYear);
  const ahead = roundedNow == null || roundedThen == null ? null : roundedNow - roundedThen;
  const budbreakDelta = current.budbreak && previous.budbreak
    ? daysBetween(shiftYear(previous.budbreak, 1), current.budbreak)
    : null;
  const thisYear = Number(today.slice(0, 4));
  const start = report.start;
  const lastStart = start ? shiftYear(start, -1) : null;
  return {
    hotLabel: `Days ${hotAt}° or more`,
    heatLabel: since ? `Heat units since ${since}` : "Heat units",
    since,
    ahead,
    budbreakDelta,
    note: catchupNote(ahead, budbreakDelta),
    thisSeason: { ...current, heat: report.total },
    lastSeason: { ...previous, heat: report.lastYear },
    span: start && start <= through ? daysBetween(start, through) : 0,
    ticks: start && start <= through ? monthTicks(start, through) : [],
    thisLine: start ? cumulativeLine(days, start, through, book.gddModified) : [],
    lastLine: lastStart ? cumulativeLine(days, lastStart, lastThrough, book.gddModified) : [],
    thisYear,
    lastYear: thisYear - 1,
  };
}

export type RecordLinks = {
  since: string | null;
  days: number;
  frostHeat: number;
};

/** Counts for the archive rows. Frost nights plus days at or over the heat threshold, one count per date. */
export function recordLinks(days: readonly ResolvedDay[], book: WeatherBook, today: string, hour: number): RecordLinks {
  const through = observedThrough(today, hour);
  let since: string | null = null;
  let count = 0;
  const dates = new Set<string>();
  for (const day of days) {
    const date = day.date.slice(0, 10);
    if (date > today) continue;
    count += 1;
    if (since == null || date < since) since = date;
    if (date <= through && day.tmaxF != null && day.tmaxF >= book.thresholds.heatSunburnF) dates.add(date);
  }
  for (const event of frostEvents(days, book, today, hour)) dates.add(event.date);
  return { since, days: count, frostHeat: dates.size };
}

/** Same empty states as weatherEmptyLine, except Field setup is where a ZIP or station is added. */
export function weatherPageLine(
  doc: {
    property?: string;
    lat?: number | null;
    lon?: number | null;
    weatherZip?: string | null;
    weatherPoint?: { kind: string } | null;
  } | null,
  days: readonly { tmaxF: number | null; tminF: number | null }[],
  note: string,
  signedIn: boolean,
): string | null {
  const line = weatherEmptyLine(doc, days, note, signedIn);
  if (line === "Add a ZIP or station in Edit field.") return "Add a ZIP or station in Field setup.";
  return line;
}

/** True when a weather fetch should proceed. Session is irrelevant. */
export function weatherFetchAllowed(args: {
  property?: string | null;
  online: boolean;
  hasLocation: boolean;
}): boolean {
  if (args.property === "Sample data") return false;
  if (!args.online) return false;
  if (!args.hasLocation) return false;
  return true;
}
