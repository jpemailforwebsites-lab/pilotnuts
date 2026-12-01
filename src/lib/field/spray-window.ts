import type { WeatherBook } from "./types.ts";

/** How many OK hours a window needs before it is shown. A UI minimum, not an agronomic number. */
export const SPRAY_WINDOW_HOURS = 2;

export type SprayHour = {
  at: string;
  tempF: number | null;
  windMph: number | null;
  wetBulbF: number | null;
  rainChancePct: number | null;
  rainIn: number | null;
  gustMph?: number | null;
};

export type SprayLimits = {
  windMinMph: number;
  windMaxMph: number;
  deltaMinF: number;
  deltaMaxF: number;
  sulfurHeatF: number;
  calmWarn: boolean;
  rainChancePct: number;
};

export type HourMark = "ok" | "caution" | "no";

export type SprayChip = {
  date: string;
  title: string;
  line: string;
  open: boolean;
};

export type SprayWindow = {
  gap: string | null;
  headline: string;
  side: string;
  subline: string;
  sulfur: string | null;
  notes: string[];
  rainLine: string | null;
  dryAirNote: string | null;
  strip: { at: string; tone: HourMark }[];
  marks: { at: string; tone: HourMark }[];
  chips: SprayChip[];
  start: string | null;
  end: string | null;
};

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export function sprayLimits(book: Pick<WeatherBook, "sprayWindMin" | "sprayWindMax" | "sprayDeltaTMinF" | "sprayDeltaTMaxF" | "sulfurHeatF" | "calmWarn" | "thresholds">): SprayLimits {
  return {
    windMinMph: book.sprayWindMin,
    windMaxMph: book.sprayWindMax,
    deltaMinF: book.sprayDeltaTMinF,
    deltaMaxF: book.sprayDeltaTMaxF,
    sulfurHeatF: book.sulfurHeatF,
    calmWarn: book.calmWarn,
    rainChancePct: book.thresholds.rainChancePct,
  };
}

export function minutesInDay(stamp: string): number | null {
  const time = stamp.includes("T") ? stamp.split("T")[1] ?? "" : stamp;
  const [h, m] = time.split(":");
  const hh = Number(h);
  const mm = Number(m ?? 0);
  if (!Number.isInteger(hh) || !Number.isInteger(mm)) return null;
  if (hh < 0 || hh > 23 || mm < 0 || mm > 59) return null;
  return hh * 60 + mm;
}

function absMin(stamp: string): number {
  const [date, time] = stamp.split("T");
  const [y, m, d] = date.split("-").map(Number);
  const [hh, mm] = (time ?? "00:00").split(":").map(Number);
  return Date.UTC(y, (m || 1) - 1, d || 1, hh || 0, mm || 0) / 60000;
}

function floorHour(stamp: string): string {
  return `${stamp.slice(0, 13)}:00`;
}

function addDays(ymd: string, n: number): string {
  const [y, m, d] = ymd.split("-").map(Number);
  return new Date(Date.UTC(y, (m || 1) - 1, (d || 1) + n)).toISOString().slice(0, 10);
}

function dow(stamp: string): string {
  const [y, m, d] = stamp.slice(0, 10).split("-").map(Number);
  return DAYS[new Date(Date.UTC(y, (m || 1) - 1, d || 1)).getUTCDay()] ?? "";
}

export function formatWindowTime(stamp: string): string {
  const min = minutesInDay(stamp) ?? 0;
  const hour = Math.floor(min / 60);
  const minute = min % 60;
  if (hour === 12 && minute === 0) return "noon";
  if (hour === 0 && minute === 0) return "midnight";
  const period = hour >= 12 ? "pm" : "am";
  const h12 = hour % 12 || 12;
  if (minute === 0) return `${h12} ${period}`;
  return `${h12}:${String(minute).padStart(2, "0")} ${period}`;
}

function rainAmount(n: number): string {
  return String(Math.round(n * 100) / 100);
}

function hoursWord(n: number): string {
  return Number.isInteger(n) ? String(n) : String(Math.round(n * 10) / 10);
}

type Sun = { sunriseMin: number; sunsetMin: number };

function classify(hour: SprayHour, limits: SprayLimits, sun: Sun): HourMark {
  const min = minutesInDay(hour.at);
  if (min == null) return "no";
  const daylight = min >= sun.sunriseMin && min < sun.sunsetMin;
  const wind = hour.windMph;
  const temp = hour.tempF;
  const pop = hour.rainChancePct;
  const rain = hour.rainIn;
  if (wind == null || temp == null || pop == null || rain == null) return "no";
  let deltaOk = true;
  if (hour.wetBulbF != null) {
    const delta = temp - hour.wetBulbF;
    deltaOk = delta >= limits.deltaMinF && delta <= limits.deltaMaxF;
  }
  const windOk = wind >= limits.windMinMph && wind <= limits.windMaxMph;
  const rainOk = pop < limits.rainChancePct && !(rain > 0);
  if (daylight && windOk && deltaOk && rainOk) return "ok";
  const calmWindow = (min >= sun.sunriseMin && min < sun.sunriseMin + 180) || (min >= sun.sunsetMin - 300 && min < sun.sunsetMin);
  const onlyLowWind = daylight && deltaOk && rainOk && wind < limits.windMinMph;
  if (limits.calmWarn && onlyLowWind && calmWindow) return "caution";
  return "no";
}

function firstRun(marks: { at: string; tone: HourMark }[], from: string | null): string[] | null {
  let run: string[] = [];
  let chosen: string[] | null = null;
  for (const mark of marks) {
    if (from && mark.at < from) continue;
    const prev = run[run.length - 1];
    const extendsRun = mark.tone === "ok" && (run.length === 0 || absMin(mark.at) - absMin(prev) === 60);
    if (mark.tone === "ok" && extendsRun) run.push(mark.at);
    else if (mark.tone === "ok") run = [mark.at];
    else run = [];
    if (run.length >= SPRAY_WINDOW_HOURS) chosen = run.slice();
    else if (chosen) break;
  }
  return chosen;
}

function dayWindow(hours: SprayHour[], limits: SprayLimits, sun: Sun): string[] | null {
  const marks = hours
    .map((hour) => ({ at: floorHour(hour.at), tone: classify(hour, limits, sun) }))
    .sort((a, b) => (a.at < b.at ? -1 : 1));
  return firstRun(marks, null);
}

export function sprayWindow(input: {
  hours: readonly SprayHour[];
  now: string;
  sunriseMin: number | null;
  sunsetMin: number | null;
  limits: SprayLimits;
  suns?: Readonly<Record<string, Sun>>;
}): SprayWindow {
  const empty: SprayWindow = {
    gap: null,
    headline: "",
    side: "",
    subline: "",
    sulfur: null,
    notes: [],
    rainLine: null,
    dryAirNote: null,
    strip: [],
    marks: [],
    chips: [],
    start: null,
    end: null,
  };
  if (input.hours.length === 0) return { ...empty, gap: "Forecast not in yet", headline: "Forecast not in yet" };
  if (input.sunriseMin == null || input.sunsetMin == null || input.sunsetMin <= input.sunriseMin) {
    return { ...empty, gap: "Sunrise not in yet", headline: "Sunrise not in yet" };
  }
  const sun: Sun = { sunriseMin: input.sunriseMin, sunsetMin: input.sunsetMin };
  const byHour = new Map<string, SprayHour>();
  for (const hour of input.hours) byHour.set(floorHour(hour.at), { ...hour, at: floorHour(hour.at) });
  const ordered = [...byHour.values()].sort((a, b) => (a.at < b.at ? -1 : 1));
  const marks = ordered.map((hour) => ({ at: hour.at, tone: classify(hour, input.limits, sun) }));
  const today = input.now.slice(0, 10);
  const from = floorHour(input.now);
  const run = firstRun(marks, from);
  const strip = [];
  for (let hour = 6; hour <= 17; hour += 1) {
    const at = `${today}T${String(hour).padStart(2, "0")}:00`;
    strip.push({ at, tone: marks.find((mark) => mark.at === at)?.tone ?? "no" });
  }
  const chips: SprayChip[] = [];
  for (let i = 1; i <= 4; i += 1) {
    const date = addDays(today, i);
    const daySun = input.suns?.[date] ?? sun;
    const dayHours = ordered.filter((hour) => hour.at.slice(0, 10) === date);
    const found = daySun.sunsetMin > daySun.sunriseMin ? dayWindow(dayHours, input.limits, daySun) : null;
    let line = "No window";
    let open = false;
    if (found) {
      const endStamp = localFromUtc(found[found.length - 1], 60);
      line = `${formatWindowTime(found[0])} – ${formatWindowTime(endStamp)}`;
      open = true;
    } else {
      const rain = dayHours.reduce((sum, hour) => sum + (hour.rainIn != null && hour.rainIn > 0 ? hour.rainIn : 0), 0);
      const wet = rain > 0 || dayHours.some((hour) => (hour.rainChancePct != null && hour.rainChancePct >= input.limits.rainChancePct) || (hour.rainIn != null && hour.rainIn > 0));
      const daylight = dayHours.filter((hour) => {
        const min = minutesInDay(hour.at);
        return min != null && min >= daySun.sunriseMin && min < daySun.sunsetMin && hour.windMph != null;
      });
      const gusty = daylight.length >= 3 && daylight.every((hour) => (hour.windMph ?? 0) > input.limits.windMaxMph);
      if (wet && rain > 0) line = `Rain ${rainAmount(rain)} in`;
      else if (wet) line = "Rain";
      else if (gusty) line = "Gusty all day";
    }
    chips.push({ date, title: dow(date), line, open });
  }
  if (!run) {
    return { ...empty, headline: "No window", side: "Today", strip, marks, chips };
  }
  const start = run[0];
  const end = localFromUtc(run[run.length - 1], 60);
  const windowHours = run.map((at) => byHour.get(at)).filter((hour): hour is SprayHour => !!hour);
  const dryMiss = windowHours.some((hour) => hour.wetBulbF == null);
  const winds = windowHours.map((hour) => hour.windMph).filter((n): n is number => n != null);
  const temps = windowHours.map((hour) => hour.tempF).filter((n): n is number => n != null);
  const wLo = Math.round(Math.min(...winds));
  const wHi = Math.round(Math.max(...winds));
  const tLo = Math.round(Math.min(...temps));
  const tHi = Math.round(Math.max(...temps));
  const wind = wLo === wHi ? `Wind ${wLo} mph` : `Wind ${wLo}–${wHi} mph`;
  const temp = tLo === tHi ? `${tLo}°` : `${tLo}–${tHi}°`;
  const dryAirNote = dryMiss ? "Dry air not checked" : null;
  const subline = `${wind} · ${temp} · ${dryAirNote ?? "dry air in range"}`;
  const hot = windowHours.some((hour) => hour.tempF != null && hour.tempF >= input.limits.sulfurHeatF);
  const sulfur = hot ? `Over ${Math.round(input.limits.sulfurHeatF)}° in the window. No sulfur.` : null;
  const notes: string[] = [];
  if (marks.some((mark) => mark.at.slice(0, 10) === start.slice(0, 10) && mark.at < start && mark.tone === "caution")) {
    notes.push(`Calm until ${formatWindowTime(start)}, so drift can hang low.`);
  }
  const laterGusts = ordered.filter((hour) => hour.at >= end && hour.gustMph != null).map((hour) => hour.gustMph as number);
  if (laterGusts.length) {
    const peak = Math.max(...laterGusts);
    if (peak > input.limits.windMaxMph) notes.push(`Gusts to ${Math.round(peak)} mph after ${formatWindowTime(end)}.`);
  }
  const rainHit = ordered.find((hour) => hour.at >= end && ((hour.rainChancePct != null && hour.rainChancePct >= input.limits.rainChancePct) || (hour.rainIn != null && hour.rainIn > 0)));
  const rainLine = rainHit ? `Rain ${dow(rainHit.at)} ${formatWindowTime(rainHit.at)} · ${Math.round((absMin(rainHit.at) - absMin(end)) / 60)} h after the window` : null;
  const sameDay = start.slice(0, 10) === today;
  const startHour = start === from;
  const headline = startHour ? `Now – ${formatWindowTime(end)}` : sameDay ? `${formatWindowTime(start)} – ${formatWindowTime(end)}` : `${dow(start)} ${formatWindowTime(start)} – ${formatWindowTime(end)}`;
  const side = sameDay ? "Today" : dow(start);
  return {
    gap: null,
    headline,
    side,
    subline,
    sulfur,
    notes: notes.slice(0, 2),
    rainLine,
    dryAirNote,
    strip,
    marks,
    chips,
    start,
    end,
  };
}

function localFromUtc(stamp: string, addMinutes: number): string {
  const at = absMin(stamp) + addMinutes;
  const date = new Date(at * 60000);
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, "0");
  const d = String(date.getUTCDate()).padStart(2, "0");
  const hh = String(date.getUTCHours()).padStart(2, "0");
  const mm = String(date.getUTCMinutes()).padStart(2, "0");
  return `${y}-${m}-${d}T${hh}:${mm}`;
}

/** First forecast rain inside the rain-free hours after the planned time. Null when none. */
export function rainFreeWarning(
  hours: readonly { at: string; rainIn: number | null }[],
  plannedAt: string,
  rainFreeHours: number,
): string | null {
  if (!Number.isFinite(rainFreeHours) || rainFreeHours < 0) return null;
  const start = absMin(plannedAt);
  const end = start + rainFreeHours * 60;
  const wet = [...hours].filter((hour) => hour.rainIn != null && hour.rainIn > 0).sort((a, b) => (a.at < b.at ? -1 : 1));
  for (const hour of wet) {
    const at = absMin(floorHour(hour.at));
    if (at + 60 <= start) continue;
    if (at > end) break;
    return `Rain ${dow(hour.at)} ${formatWindowTime(floorHour(hour.at))} · inside ${hoursWord(rainFreeHours)} h rain-free time`;
  }
  return null;
}

/** Astronomy only. Local sunrise and sunset in minutes from midnight. Null near the poles. */
export function sunMinutes(lat: number, lon: number, ymd: string, tzOffsetMin: number): { sunriseMin: number; sunsetMin: number } | null {
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 66) return null;
  const [y, m, d] = ymd.split("-").map(Number);
  const day = Math.floor((Date.UTC(y, (m || 1) - 1, d || 1) - Date.UTC(y, 0, 1)) / 86400000) + 1;
  const one = (rising: boolean): number | null => {
    const zenith = 90.833 * Math.PI / 180;
    const lngHour = lon / 15;
    const t = day + ((rising ? 6 : 18) - lngHour) / 24;
    const M = 0.9856 * t - 3.289;
    let L = M + 1.916 * Math.sin(M * Math.PI / 180) + 0.02 * Math.sin(2 * M * Math.PI / 180) + 282.634;
    L = (L + 360) % 360;
    let RA = Math.atan(0.91764 * Math.tan(L * Math.PI / 180)) * 180 / Math.PI;
    RA = (RA + 360) % 360;
    const Lq = Math.floor(L / 90) * 90;
    const Rq = Math.floor(RA / 90) * 90;
    RA = (RA + (Lq - Rq)) / 15;
    const sinDec = 0.39782 * Math.sin(L * Math.PI / 180);
    const cosDec = Math.cos(Math.asin(sinDec));
    const cosH = (Math.cos(zenith) - sinDec * Math.sin(lat * Math.PI / 180)) / (cosDec * Math.cos(lat * Math.PI / 180));
    if (cosH > 1 || cosH < -1) return null;
    const H = (rising ? 360 - Math.acos(cosH) * 180 / Math.PI : Math.acos(cosH) * 180 / Math.PI) / 15;
    let UT = (H + RA - 0.06571 * t - 6.622) - lngHour;
    UT = ((UT % 24) + 24) % 24;
    const local = ((UT + tzOffsetMin / 60) % 24 + 24) % 24;
    return Math.round(local * 60) % 1440;
  };
  const sunriseMin = one(true);
  const sunsetMin = one(false);
  if (sunriseMin == null || sunsetMin == null || sunsetMin <= sunriseMin) return null;
  return { sunriseMin, sunsetMin };
}
