import type { BookSettings, LengthUnit } from "./types.ts";

export const M_PER_FT = 0.3048;
export const HA_PER_ACRE = 0.40468564224;
export const L_PER_GAL = 3.785411784;

export function ftToLength(ft: number, unit: LengthUnit): number {
  return unit === "ft" ? ft : ft * M_PER_FT;
}

export function lengthToFt(value: number, unit: LengthUnit): number {
  return unit === "ft" ? value : value / M_PER_FT;
}

export function acresToArea(acres: number, unit: BookSettings["areaUnit"]): number {
  return unit === "acres" ? acres : acres * HA_PER_ACRE;
}

export function areaToAcres(value: number, unit: BookSettings["areaUnit"]): number {
  return unit === "acres" ? value : value / HA_PER_ACRE;
}

export function galToVolume(gal: number, unit: BookSettings["volumeUnit"]): number {
  return unit === "gal" ? gal : gal * L_PER_GAL;
}

export function fToTemp(f: number, unit: BookSettings["tempUnit"]): number {
  return unit === "F" ? f : ((f - 32) * 5) / 9;
}

export function tempToF(value: number, unit: BookSettings["tempUnit"]): number {
  return unit === "F" ? value : (value * 9) / 5 + 32;
}

export function areaSuffix(unit: BookSettings["areaUnit"]): string {
  return unit === "acres" ? "ac" : "ha";
}

export function volumeSuffix(unit: BookSettings["volumeUnit"]): string {
  return unit === "gal" ? "gal" : "L";
}

/** "Set 1" and "nominal" read as "Valve 1 - normal flow". Other names stay as typed. */
export function displayValveName(name: string, index = 0): string {
  const raw = name.trim();
  const set = /^set\s+(\d+)$/i.exec(raw);
  if (set) return `Valve ${set[1]} - normal flow`;
  if (!raw || /^nominal$/i.test(raw)) return `Valve ${index + 1} - normal flow`;
  return raw;
}

/** Whole gallons, except values under 10 gal, which keep one decimal so a small set does not read as 0. */
export function formatVolume(gal: number, unit: BookSettings["volumeUnit"]): string {
  const value = galToVolume(gal, unit);
  const suffix = volumeSuffix(unit);
  if (!Number.isFinite(value)) return `– ${suffix}`;
  if (unit === "gal" && value > 0 && value < 10) return `${value.toFixed(1)} ${suffix}`;
  return `${Math.round(value)} ${suffix}`;
}

export function fieldZone(doc: { timezone?: string } | null | undefined, settings: BookSettings): string {
  const zone = doc?.timezone?.trim();
  return zone ? zone : settings.timezone;
}

export function lengthSuffix(unit: LengthUnit): string {
  return unit;
}

/** Vine spacing is stored in feet, 1–30 inclusive, half-foot steps. */
export function validVineFt(vineFt: number): boolean {
  if (!Number.isFinite(vineFt) || vineFt < 1 || vineFt > 30) return false;
  const doubled = vineFt * 2;
  return Math.abs(doubled - Math.round(doubled)) < 1e-6;
}

export function validRowFt(rowFt: number): boolean {
  return Number.isFinite(rowFt) && rowFt >= 1 && rowFt <= 30;
}

export function validHeadlandFt(ft: number): boolean {
  return Number.isFinite(ft) && ft >= 0 && ft <= 500;
}

/** Hours typed in the box: 0.25–24, "." or "," as the decimal mark. "1." is not committed. */
export function parseHoursText(raw: string): number | null {
  let text = raw.trim().toLowerCase().replace(/h/g, "").trim();
  if (!text) return null;
  text = text.replace(",", ".");
  if (!/^\d{1,2}(\.\d{1,2})?$/.test(text)) return null;
  const value = Number(text);
  if (!Number.isFinite(value) || value < 0.25 || value > 24) return null;
  return Math.round(value * 100) / 100;
}

/** Hours above 0 through 24, kept to the hundredth. 2.4 stays 2.4. */
export function parseHours(value: number): number | null {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0 || value > 24) return null;
  const hundredths = Math.round(value * 100);
  if (Math.abs(value * 100 - hundredths) > 1e-6) return null;
  return hundredths / 100;
}

export function todayInZone(timeZone: string, now = new Date()): string {
  try {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(now);
  } catch {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: "America/Phoenix",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(now);
  }
}

export function hourInZone(timeZone: string, now = new Date()): number {
  try {
    const parts = new Intl.DateTimeFormat("en-GB", {
      timeZone,
      hour: "2-digit",
      hourCycle: "h23",
    }).formatToParts(now);
    const hour = Number(parts.find((part) => part.type === "hour")?.value);
    if (!Number.isInteger(hour)) return 12;
    return hour === 24 ? 0 : hour;
  } catch {
    return 12;
  }
}

export function timeInZone(timeZone: string, now = new Date()): string {
  try {
    const parts = new Intl.DateTimeFormat("en-GB", {
      timeZone,
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).formatToParts(now);
    const hour = parts.find((p) => p.type === "hour")?.value ?? "00";
    const minute = parts.find((p) => p.type === "minute")?.value ?? "00";
    return `${hour}:${minute}`;
  } catch {
    return "12:00";
  }
}

export function formatDay(iso: string, nowYear = new Date().getFullYear()): string {
  const dateOnly = iso.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateOnly)) return iso;
  const [y, m, d] = dateOnly.split("-").map(Number);
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  if (!months[m - 1] || d < 1 || d > 31) return iso;
  const label = `${months[m - 1]} ${d}`;
  return y === nowYear ? label : `${label}, ${y}`;
}

/** Month-day stored as MM-DD, shown without a year ("Jan 1"). */
export function formatMonthDay(monthDay: string): string {
  const parts = monthDay.split("-");
  const month = parts.length >= 2 ? parts[parts.length - 2] : "";
  const day = parts.length >= 2 ? parts[parts.length - 1] : "";
  if (!month || !day) return monthDay;
  return formatDay(`${new Date().getFullYear()}-${month}-${day}`);
}

export function formatDayRange(from: string, to: string): string {
  return `${formatDay(from)} to ${formatDay(to)}`;
}

/** Calendar month title: "Oct 2026". */
export function formatMonth(iso: string): string {
  const dateOnly = iso.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateOnly)) return iso;
  const [y, m] = dateOnly.split("-").map(Number);
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  if (!months[m - 1]) return iso;
  return `${months[m - 1]} ${y}`;
}

/** One clock style: "5:30 AM". Accepts "05:30", ISO, or a database timestamp. */
export function formatClock(value: string, timeZone?: string): string {
  const instant = parseInstant(value);
  if (instant) {
    try {
      return new Intl.DateTimeFormat("en-US", {
        timeZone: timeZone || "UTC",
        hour: "numeric",
        minute: "2-digit",
      }).format(instant);
    } catch {
      /* fall through */
    }
  }
  const match = /^(\d{1,2}):(\d{2})/.exec(value);
  if (!match) return value;
  let hour = Number(match[1]);
  const minute = match[2];
  const suffix = hour >= 12 ? "PM" : "AM";
  hour %= 12;
  if (hour === 0) hour = 12;
  return `${hour}:${minute} ${suffix}`;
}

function parseInstant(value: string): Date | null {
  const trimmed = value.trim();
  if (!/\d{4}-\d{2}-\d{2}/.test(trimmed)) return null;
  let normalized = trimmed.includes("T") ? trimmed : trimmed.replace(" ", "T");
  normalized = normalized.replace(/([+-]\d{2})(\d{2})$/, "$1:$2").replace(/([+-]\d{2})$/, "$1:00");
  const date = new Date(normalized);
  if (!Number.isNaN(date.getTime())) return date;
  const raw = new Date(trimmed);
  return Number.isNaN(raw.getTime()) ? null : raw;
}

export function formatWhen(iso: string, timeZone: string): string {
  const date = parseInstant(iso) ?? new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  try {
    const day = new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(date);
    const clock = new Intl.DateTimeFormat("en-US", {
      timeZone,
      hour: "numeric",
      minute: "2-digit",
    }).format(date);
    return `${formatDay(day)}, ${clock}`;
  } catch {
    return formatDay(iso.slice(0, 10));
  }
}

export function isDateOnly(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split("-").map(Number);
  const utc = new Date(Date.UTC(y, m - 1, d));
  return utc.getUTCFullYear() === y && utc.getUTCMonth() === m - 1 && utc.getUTCDate() === d;
}

export function isMonthDay(value: string): boolean {
  return isDateOnly(`2024-${value}`);
}

export function isTimeHM(value: string): boolean {
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
}
