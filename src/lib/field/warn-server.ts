import { createServerFn } from "@tanstack/react-start";
import { authMiddleware } from "@/lib/auth/middleware";
import { lookupZip } from "./geo.ts";
import type { WarnAlert, WarnBundle, WarnDay, WarnHour } from "./warn.ts";
import { fetchJson, openMeteoUrl } from "./weather-server.ts";

const WARN_UA = "FieldView (jdp1133.grok.me, jpemailforwebsites@gmail.com)";
const FORECAST_MS = 30 * 60 * 1000;
const ALERT_MS = 10 * 60 * 1000;

type WarnInput = { fieldId: string; lat: number | null; lon: number | null; zip: string | null; timezone: string };
type ForecastPayload = { hourly: WarnHour[]; daily: WarnDay[] };

const forecastCache = new Map<string, { at: number; value: ForecastPayload }>();
const alertCache = new Map<string, { at: number; value: WarnAlert[] }>();

function num(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "") {
    const n = Number(value);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

function hourStamp(raw: string): string {
  const text = raw.slice(0, 16);
  return text.length >= 13 ? `${text.slice(0, 13)}:00` : text;
}

function parseForecast(raw: unknown): ForecastPayload {
  const body = raw && typeof raw === "object" ? raw as { hourly?: Record<string, unknown>; daily?: Record<string, unknown> } : {};
  const hourly = body.hourly ?? {};
  const times = Array.isArray(hourly.time) ? hourly.time : [];
  const temps = Array.isArray(hourly.temperature_2m) ? hourly.temperature_2m : [];
  const gusts = Array.isArray(hourly.wind_gusts_10m) ? hourly.wind_gusts_10m : [];
  const pops = Array.isArray(hourly.precipitation_probability) ? hourly.precipitation_probability : [];
  const pins = Array.isArray(hourly.precipitation) ? hourly.precipitation : [];
  const hours: WarnHour[] = [];
  times.forEach((time, index) => {
    if (typeof time !== "string") return;
    hours.push({ t: hourStamp(time), f: num(temps[index]), gust: num(gusts[index]), pop: num(pops[index]), pin: num(pins[index]) });
  });
  const daily = body.daily ?? {};
  const dates = Array.isArray(daily.time) ? daily.time : [];
  const maxF = Array.isArray(daily.temperature_2m_max) ? daily.temperature_2m_max : [];
  const minF = Array.isArray(daily.temperature_2m_min) ? daily.temperature_2m_min : [];
  const precip = Array.isArray(daily.precipitation_sum) ? daily.precipitation_sum : [];
  const gust = Array.isArray(daily.wind_gusts_10m_max) ? daily.wind_gusts_10m_max : [];
  const pop = Array.isArray(daily.precipitation_probability_max) ? daily.precipitation_probability_max : [];
  const days: WarnDay[] = [];
  dates.forEach((date, index) => {
    if (typeof date !== "string") return;
    days.push({ date: date.slice(0, 10), maxF: num(maxF[index]), minF: num(minF[index]), precipIn: num(precip[index]), gustMph: num(gust[index]), pop: num(pop[index]) });
  });
  return { hourly: hours, daily: days };
}

function clip(value: unknown, max: number): string {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

function parseAlerts(raw: unknown): WarnAlert[] {
  const features = raw && typeof raw === "object" && Array.isArray((raw as { features?: unknown }).features) ? (raw as { features: unknown[] }).features : [];
  const alerts: WarnAlert[] = [];
  for (const feature of features) {
    if (!feature || typeof feature !== "object") continue;
    const props = (feature as { properties?: unknown }).properties;
    if (!props || typeof props !== "object") continue;
    const row = props as Record<string, unknown>;
    if (row.status !== "Actual" || row.messageType === "Cancel") continue;
    const id = typeof row.id === "string" && row.id ? row.id : typeof (feature as { id?: unknown }).id === "string" ? String((feature as { id: string }).id) : "";
    if (!id) continue;
    alerts.push({
      id: id.slice(0, 120),
      event: clip(row.event, 80) || "Weather alert",
      headline: clip(row.headline, 180),
      onset: typeof (row.onset ?? row.effective) === "string" ? String(row.onset ?? row.effective) : null,
      ends: typeof (row.ends ?? row.expires) === "string" ? String(row.ends ?? row.expires) : null,
      description: clip(row.description, 600),
      instruction: clip(row.instruction, 400),
      sender: clip(row.senderName, 80),
    });
  }
  return alerts;
}

async function loadForecast(lat: number, lon: number, tz: string): Promise<ForecastPayload | null> {
  const key = `${lat.toFixed(3)},${lon.toFixed(3)},${tz}`;
  const hit = forecastCache.get(key);
  if (hit && Date.now() - hit.at < FORECAST_MS) return hit.value;
  try {
    const raw = await fetchJson(openMeteoUrl("forecast", lat, lon, tz, {
      hourly: "temperature_2m,wind_gusts_10m,precipitation,precipitation_probability",
      daily: "temperature_2m_max,temperature_2m_min,precipitation_sum,wind_gusts_10m_max,precipitation_probability_max",
      forecast_days: "8",
      past_days: "1",
    }), 15000);
    const value = parseForecast(raw);
    forecastCache.set(key, { at: Date.now(), value });
    return value;
  } catch {
    return null;
  }
}

async function loadAlerts(lat: number, lon: number, tz: string): Promise<WarnAlert[] | null> {
  const key = `${lat.toFixed(3)},${lon.toFixed(3)},${tz}`;
  const hit = alertCache.get(key);
  if (hit && Date.now() - hit.at < ALERT_MS) return hit.value;
  try {
    const raw = await fetchJson(`https://api.weather.gov/alerts/active?point=${lat.toFixed(4)},${lon.toFixed(4)}`, 10000, {
      Accept: "application/geo+json",
      "User-Agent": WARN_UA,
    });
    const value = parseAlerts(raw);
    alertCache.set(key, { at: Date.now(), value });
    return value;
  } catch {
    return null;
  }
}

export const warnForecast = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: WarnInput) => input)
  .handler(async ({ data }): Promise<WarnBundle | { ok: false; reason: string }> => {
    const timezone = typeof data?.timezone === "string" && data.timezone.length < 64 ? data.timezone : "America/Phoenix";
    let lat = typeof data?.lat === "number" && data.lat >= -90 && data.lat <= 90 ? data.lat : null;
    let lon = typeof data?.lon === "number" && data.lon >= -180 && data.lon <= 180 ? data.lon : null;
    if ((lat == null || lon == null) && data?.zip && /^\d{5}$/.test(data.zip)) {
      const looked = await lookupZip(data.zip);
      if (looked) {
        lat = looked.lat;
        lon = looked.lon;
      }
    }
    if (lat == null || lon == null) return { ok: false, reason: "Set a field location or ZIP to get weather warnings." };
    const [forecast, alerts] = await Promise.all([loadForecast(lat, lon, timezone), loadAlerts(lat, lon, timezone)]);
    return {
      ok: true,
      fetchedAt: new Date().toISOString(),
      lat,
      lon,
      timezone,
      forecastOk: forecast != null,
      alertsOk: alerts != null,
      hourly: forecast?.hourly ?? [],
      daily: forecast?.daily ?? [],
      alerts: alerts ?? [],
    };
  });
