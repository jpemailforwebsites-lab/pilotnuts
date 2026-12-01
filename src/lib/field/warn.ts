import { climateFromPlace } from "./climate.ts";
import type { BookSettings, FieldDoc } from "./types.ts";
import { fToTemp, hourInZone, todayInZone } from "./units.ts";
import { shiftDate } from "./weather.ts";

export type WarnLevel = "fewer" | "normal" | "more";
export type WarnHazard = "frost" | "heat" | "wind" | "storms" | "rain" | "smoke";
export type WarnAdjust = { frostWatchF?: number; freezeF?: number; leadH?: number; heatF?: number; gustMph?: number };
export type WeatherWarn = { v: 1; level: WarnLevel; hazards: Record<WarnHazard, boolean>; adjust: WarnAdjust };

export const WARN_HAZARDS: { id: WarnHazard; label: string }[] = [
  { id: "frost", label: "Frost & freeze" },
  { id: "heat", label: "Heat" },
  { id: "wind", label: "Wind" },
  { id: "storms", label: "Storms & hail" },
  { id: "rain", label: "Rain & flood" },
  { id: "smoke", label: "Smoke" },
];

export const WARN_LIMITS = { frostWatchF: [20, 60], freezeF: [10, 60], leadH: [12, 168], heatF: [80, 125], gustMph: [15, 80] } as const;

const LEVELS: WarnLevel[] = ["fewer", "normal", "more"];
const ADJUST_KEYS = ["frostWatchF", "freezeF", "leadH", "heatF", "gustMph"] as const;

export function cleanWeatherWarn(raw: unknown): WeatherWarn {
  const src = raw && typeof raw === "object" && !Array.isArray(raw) ? raw as Record<string, unknown> : {};
  const level: WarnLevel = LEVELS.includes(src.level as WarnLevel) ? src.level as WarnLevel : "normal";
  const hazardsRaw = src.hazards && typeof src.hazards === "object" && !Array.isArray(src.hazards) ? src.hazards as Record<string, unknown> : {};
  const hazards = {} as Record<WarnHazard, boolean>;
  for (const item of WARN_HAZARDS) hazards[item.id] = hazardsRaw[item.id] !== false;
  const adjustRaw = src.adjust && typeof src.adjust === "object" && !Array.isArray(src.adjust) ? src.adjust as Record<string, unknown> : {};
  const adjust: WarnAdjust = {};
  for (const key of ADJUST_KEYS) {
    const n = adjustRaw[key];
    if (typeof n !== "number" || !Number.isFinite(n)) continue;
    const rounded = Math.round(n);
    const [lo, hi] = WARN_LIMITS[key];
    if (rounded < lo || rounded > hi) continue;
    adjust[key] = rounded;
  }
  return { v: 1, level, hazards, adjust };
}

type WarnDoc = Pick<FieldDoc, "lat" | "elevationFt" | "weatherWarn">;

export function warnDefaults(doc: WarnDoc): Required<WarnAdjust> {
  const thresholds = climateFromPlace(doc.lat, doc.elevationFt).thresholds;
  return {
    frostWatchF: thresholds.frostWarnF,
    freezeF: thresholds.frostBudF,
    heatF: thresholds.heatShutdownF,
    leadH: 72,
    gustMph: 40,
  };
}

export function readWarnPrefs(doc: WarnDoc): { level: WarnLevel; hazards: Record<WarnHazard, boolean>; limits: Required<WarnAdjust>; custom: boolean } {
  const cleaned = cleanWeatherWarn(doc.weatherWarn);
  return {
    level: cleaned.level,
    hazards: cleaned.hazards,
    limits: { ...warnDefaults(doc), ...cleaned.adjust },
    custom: Object.keys(cleaned.adjust).length > 0,
  };
}

export type WarnHour = { t: string; f: number | null; gust: number | null; pop: number | null; pin: number | null };
export type WarnDay = { date: string; maxF: number | null; minF: number | null; precipIn: number | null; gustMph: number | null; pop: number | null };
export type WarnNws = { headline: string; description: string; instruction: string; ends: string | null; sender?: string };
export type WarnAlert = {
  id: string;
  event: string;
  headline: string;
  onset: string | null;
  ends: string | null;
  description: string;
  instruction: string;
  sender: string;
};
export type WarnBundle = {
  ok: true;
  fetchedAt: string;
  lat: number;
  lon: number;
  timezone: string;
  forecastOk: boolean;
  alertsOk: boolean;
  hourly: WarnHour[];
  daily: WarnDay[];
  alerts: WarnAlert[];
};

export type Severity = 1 | 2 | 3;
export type Finding = {
  key: string;
  rule: "frost" | "freeze" | "heat" | "wind" | "rain" | "nws";
  hazard: WarnHazard | "other";
  severity: Severity;
  eventDate: string;
  startsAt: number;
  title: string;
  when: string;
  value: string;
  detail: string;
  limit?: number;
  action: string;
  hours?: { t: string; f: number }[];
  lowAt?: string;
  nws?: WarnNws;
  metric?: number;
};

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function md(date: string): string {
  return date.slice(5, 10);
}

function inRange(date: string, start: string, end: string): boolean {
  const key = md(date);
  return key >= start && key <= end;
}

function stampMs(stamp: string): number {
  const ms = Date.parse(`${stamp}:00Z`);
  return Number.isFinite(ms) ? ms : 0;
}

function hoursBetween(fromStamp: string, toStamp: string): number {
  return (stampMs(toStamp) - stampMs(fromStamp)) / 3_600_000;
}

function localStamp(zone: string, ms: number): string {
  const date = todayInZone(zone, new Date(ms));
  try {
    const parts = new Intl.DateTimeFormat("en-GB", { timeZone: zone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(new Date(ms));
    let hour = parts.find((part) => part.type === "hour")?.value ?? "00";
    const minute = parts.find((part) => part.type === "minute")?.value ?? "00";
    if (hour === "24") hour = "00";
    return `${date}T${hour}:${minute}`;
  } catch {
    return `${date}T12:00`;
  }
}

function tempText(f: number, unit: BookSettings["tempUnit"]): string {
  const n = Math.round(fToTemp(f, unit));
  return `${n} °${unit}`;
}

function weekday(date: string): string {
  const [y, m, d] = date.split("-").map(Number);
  const index = new Date(Date.UTC(y, (m ?? 1) - 1, d ?? 1)).getUTCDay();
  return WEEKDAYS[index] ?? "";
}

function whenLabel(kind: "night" | "day", eventDate: string, today: string, zone: string, nowMs: number): string {
  const hour = hourInZone(zone, new Date(nowMs));
  const yesterday = shiftDate(today, -1);
  const tomorrow = shiftDate(today, 1);
  const tonight = eventDate === today || (eventDate === yesterday && hour < 9);
  if (tonight) return kind === "night" ? "Tonight" : "Today";
  if (eventDate === tomorrow) return kind === "night" ? "Tomorrow night" : "Tomorrow";
  return kind === "night" ? `${weekday(eventDate)} night` : weekday(eventDate);
}

function nightHours(hourly: WarnHour[], date: string): WarnHour[] {
  const next = shiftDate(date, 1);
  return hourly.filter((hour) => {
    const day = hour.t.slice(0, 10);
    const hh = hour.t.slice(11, 13);
    if (day === date && hh >= "18") return true;
    if (day === next && hh <= "09") return true;
    return false;
  });
}

function hazardOf(event: string): WarnHazard | "other" {
  const text = event.toLowerCase();
  if (/frost|freeze/.test(text)) return "frost";
  if (text.includes("heat")) return "heat";
  if (/wind|dust/.test(text)) return "wind";
  if (/thunderstorm|tornado|hail/.test(text)) return "storms";
  if (/flood|rain/.test(text)) return "rain";
  if (/smoke|air quality|fire|red flag/.test(text)) return "smoke";
  return "other";
}

function sentence(event: string): string {
  const lower = event.trim().toLowerCase();
  if (!lower) return "NWS statement";
  return lower.charAt(0).toUpperCase() + lower.slice(1);
}

function nwsSeverity(event: string): Severity {
  const text = event.toLowerCase();
  if (text.endsWith("warning")) return 3;
  if (text.endsWith("watch")) return 2;
  return 1;
}

export function evaluateWarnings(
  bundle: WarnBundle | null,
  prefs: ReturnType<typeof readWarnPrefs>,
  fieldId: string,
  nowMs: number,
  today: string,
  zone: string,
  unit: BookSettings["tempUnit"] = "F",
  sunburnF = 95,
): Finding[] {
  if (!bundle) return [];
  const L = prefs.limits;
  const nowStamp = localStamp(zone, nowMs);
  const hourNow = hourInZone(zone, new Date(nowMs));
  const out: Finding[] = [];
  const push = (row: Omit<Finding, "key"> & { ruleId: string; eventDate: string }) => {
    out.push({ ...row, key: `${fieldId}|${row.ruleId}|${row.eventDate}` });
  };

  const startDate = hourNow < 9 ? shiftDate(today, -1) : today;
  for (let i = 0; i <= 8; i++) {
    const date = shiftDate(startDate, i);
    if (date > shiftDate(today, 7)) break;
    const window = nightHours(bundle.hourly, date);
    if (window.length === 0) continue;
    const endStamp = `${shiftDate(date, 1)}T09:00`;
    if (nowStamp > endStamp) continue;
    const ahead = window.filter((hour) => hour.t >= nowStamp.slice(0, 13) + ":00" && hour.f != null);
    if (ahead.length === 0) continue;
    let low = ahead[0].f as number;
    let lowAt = ahead[0].t;
    for (const hour of ahead) {
      if (hour.f != null && hour.f < low) {
        low = hour.f;
        lowAt = hour.t;
      }
    }
    const startStamp = `${date}T18:00`;
    const hoursAway = Math.max(0, hoursBetween(nowStamp.slice(0, 16), startStamp));
    const hours = window.flatMap((hour) => (hour.f == null ? [] : [{ t: hour.t, f: hour.f }]));
    const night = md(date) >= "03-01" && md(date) <= "05-31";
    const freezeWindow = night || (md(date) >= "10-01" && md(date) <= "12-15");
    const detail = `low ${tempText(low, unit)} at ${clockLabel(lowAt)}`;
    if (freezeWindow && low <= L.freezeF) {
      const severity: Severity = hoursAway <= 48 ? 3 : hoursAway <= L.leadH ? 2 : 1;
      const title = severity === 3 ? "Freeze warning" : severity === 2 ? "Freeze watch" : "Freeze outlook";
      push({
        ruleId: "freeze",
        rule: "freeze",
        hazard: "frost",
        severity,
        eventDate: date,
        startsAt: stampMs(startStamp),
        title,
        when: whenLabel("night", date, today, zone, nowMs),
        value: tempText(low, unit),
        detail,
        limit: L.freezeF,
        action: "Start frost protection.",
        hours,
        lowAt,
        metric: Math.round(low),
      });
    } else if (night && low > L.freezeF && low <= L.frostWatchF) {
      const severity: Severity = hoursAway <= L.leadH ? 2 : 1;
      push({
        ruleId: "frost",
        rule: "frost",
        hazard: "frost",
        severity,
        eventDate: date,
        startsAt: stampMs(startStamp),
        title: severity === 2 ? "Frost watch" : "Frost outlook",
        when: whenLabel("night", date, today, zone, nowMs),
        value: tempText(low, unit),
        detail,
        limit: L.frostWatchF,
        action: "Check the frost plan. Watch the evening forecast.",
        hours,
        lowAt,
        metric: Math.round(low),
      });
    }
  }

  const days = bundle.daily.filter((day) => day.date >= today && day.date <= shiftDate(today, 6));
  const heatDays = days.filter((day) => inRange(day.date, "06-01", "09-30") && day.maxF != null);
  let index = 0;
  while (index < heatDays.length) {
    const hot = (heatDays[index].maxF ?? 0) >= L.heatF + 2;
    if (!hot) {
      index += 1;
      continue;
    }
    let end = index;
    while (end + 1 < heatDays.length && heatDays[end + 1].date === shiftDate(heatDays[end].date, 1) && (heatDays[end + 1].maxF ?? 0) >= L.heatF + 2) end += 1;
    if (end - index + 1 >= 3) {
      const first = heatDays[index];
      const away = Math.max(0, hoursBetween(`${today}T00:00`, `${first.date}T00:00`));
      if (away <= 48 && first.maxF != null) {
        push({
          ruleId: "heat",
          rule: "heat",
          hazard: "heat",
          severity: 3,
          eventDate: first.date,
          startsAt: stampMs(`${first.date}T12:00`),
          title: "Heat warning",
          when: whenLabel("day", first.date, today, zone, nowMs),
          value: `high ${tempText(first.maxF, unit)}`,
          detail: `high ${tempText(first.maxF, unit)}`,
          limit: L.heatF,
          action: "Irrigate 1–3 days ahead. Skip west-side leaf pulling.",
          metric: Math.round(first.maxF),
        });
      }
    }
    index = end + 1;
  }
  for (const day of days) {
    const away = Math.max(0, hoursBetween(`${today}T00:00`, `${day.date}T00:00`));
    if (inRange(day.date, "06-01", "09-30") && day.maxF != null) {
      if (day.maxF >= L.heatF && away <= 72) {
        push({
          ruleId: "heat",
          rule: "heat",
          hazard: "heat",
          severity: 2,
          eventDate: day.date,
          startsAt: stampMs(`${day.date}T12:00`),
          title: "Heat watch",
          when: whenLabel("day", day.date, today, zone, nowMs),
          value: `high ${tempText(day.maxF, unit)}`,
          detail: `high ${tempText(day.maxF, unit)}`,
          limit: L.heatF,
          action: "Irrigate 1–3 days ahead. Skip west-side leaf pulling.",
          metric: Math.round(day.maxF),
        });
      } else if (day.maxF >= L.heatF || day.maxF >= sunburnF) {
        push({
          ruleId: "heat",
          rule: "heat",
          hazard: "heat",
          severity: 1,
          eventDate: day.date,
          startsAt: stampMs(`${day.date}T12:00`),
          title: "Heat outlook",
          when: whenLabel("day", day.date, today, zone, nowMs),
          value: `high ${tempText(day.maxF, unit)}`,
          detail: `high ${tempText(day.maxF, unit)}`,
          limit: L.heatF,
          action: "Irrigate 1–3 days ahead. Skip west-side leaf pulling.",
          metric: Math.round(day.maxF),
        });
      }
    }
    if (inRange(day.date, "04-01", "06-15") && day.gustMph != null && day.gustMph >= L.gustMph) {
      const peak = bundle.hourly.filter((hour) => hour.t.startsWith(day.date) && hour.gust != null).sort((a, b) => (b.gust ?? 0) - (a.gust ?? 0))[0];
      const severity: Severity = day.gustMph >= 58 && away <= 48 ? 3 : away <= 72 ? 2 : 1;
      const gust = Math.round(day.gustMph);
      push({
        ruleId: "wind",
        rule: "wind",
        hazard: "wind",
        severity,
        eventDate: day.date,
        startsAt: stampMs(`${day.date}T12:00`),
        title: severity === 3 ? "Wind warning" : severity === 2 ? "Wind watch" : "Wind outlook",
        when: whenLabel("day", day.date, today, zone, nowMs),
        value: `gusts ${gust} mph`,
        detail: peak ? `peak ${clockLabel(peak.t)}` : "",
        action: "Tie shoots. Move sprays to a calm window.",
        metric: gust,
      });
    } else if (inRange(day.date, "04-01", "06-15") && day.gustMph != null && day.gustMph >= 58 && away <= 48) {
      const gust = Math.round(day.gustMph);
      push({
        ruleId: "wind",
        rule: "wind",
        hazard: "wind",
        severity: 3,
        eventDate: day.date,
        startsAt: stampMs(`${day.date}T12:00`),
        title: "Wind warning",
        when: whenLabel("day", day.date, today, zone, nowMs),
        value: `gusts ${gust} mph`,
        detail: "",
        action: "Tie shoots. Move sprays to a calm window.",
        metric: gust,
      });
    }
    if (day.precipIn != null && day.precipIn >= 1) {
      const severity: Severity = away <= 72 ? 2 : 1;
      push({
        ruleId: "rain",
        rule: "rain",
        hazard: "rain",
        severity,
        eventDate: day.date,
        startsAt: stampMs(`${day.date}T12:00`),
        title: severity === 2 ? "Rain watch" : "Rain outlook",
        when: whenLabel("day", day.date, today, zone, nowMs),
        value: `${day.precipIn.toFixed(1)} in`,
        detail: `${day.precipIn.toFixed(1)} in`,
        action: "Check drainage. Plan scouting after the rain.",
        metric: Math.round(day.precipIn * 10) / 10,
      });
    }
  }

  for (const alert of bundle.alerts) {
    const onsetMs = alert.onset ? Date.parse(alert.onset) : NaN;
    const passed = !Number.isFinite(onsetMs) || onsetMs <= nowMs;
    let eventDate = today;
    if (!passed && Number.isFinite(onsetMs)) {
      const date = todayInZone(zone, new Date(onsetMs));
      const hour = hourInZone(zone, new Date(onsetMs));
      eventDate = hour < 9 ? shiftDate(date, -1) : date;
    } else {
      eventDate = hourNow < 9 ? shiftDate(today, -1) : today;
    }
    const hazard = hazardOf(alert.event);
    push({
      ruleId: `nws:${alert.id}`,
      rule: "nws",
      hazard,
      severity: nwsSeverity(alert.event),
      eventDate,
      startsAt: Number.isFinite(onsetMs) ? onsetMs : nowMs,
      title: sentence(alert.event),
      when: whenLabel(hazard === "frost" ? "night" : "day", eventDate, today, zone, nowMs),
      value: "",
      detail: alert.headline,
      action: alert.instruction.trim() || "Read the NWS statement.",
      nws: { headline: alert.headline, description: alert.description, instruction: alert.instruction, ends: alert.ends },
    });
  }
  return out;
}

export function clockLabel(t: string): string {
  const hm = t.includes("T") ? t.slice(11, 16) : t.slice(0, 5);
  const [hStr, mStr] = hm.split(":");
  const h = Number(hStr) || 0;
  const m = Number(mStr) || 0;
  const period = h >= 12 ? "PM" : "AM";
  const h12 = h % 12 || 12;
  return m === 0 ? `${h12} ${period}` : `${h12}:${String(m).padStart(2, "0")} ${period}`;
}

export function visibleWarnings(findings: Finding[], prefs: { level: WarnLevel; hazards: Record<WarnHazard, boolean> }): Finding[] {
  const switched = findings.filter((row) => row.hazard === "other" || prefs.hazards[row.hazard] !== false);
  const leveled = switched.filter((row) => (prefs.level === "fewer" ? row.severity === 3 : prefs.level === "normal" ? row.severity >= 2 : row.severity >= 1));
  const best = new Map<string, Finding>();
  for (const row of leveled) {
    const id = `${row.eventDate}|${row.hazard}`;
    const have = best.get(id);
    if (!have) {
      best.set(id, row);
      continue;
    }
    if (row.severity > have.severity) best.set(id, row);
    else if (row.severity === have.severity && row.rule === "nws" && have.rule !== "nws") best.set(id, row);
  }
  return [...best.values()].sort((a, b) => b.severity - a.severity || a.startsAt - b.startsAt);
}

