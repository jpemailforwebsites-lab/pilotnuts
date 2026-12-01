/**
 * Open-Meteo forecast client + in-memory status (RESTORE-LIVE-PARITY).
 * Reconstructed from the published lasa22 bundle (minified `vu`..`Nu`). Forecast is a heads-up only;
 * nothing here feeds run hours or season totals.
 */
export const OPEN_METEO_HOST = "api.open-meteo.com";
export const WX_PAGES = ["hub", "frost", "spray", "rain", "et", "gdd", "wet", "source"] as const;
export type WxPage = (typeof WX_PAGES)[number];

export function wxHash(page: WxPage): string {
  return page === "hub" ? "#wx" : `#wx-${page}`;
}

export function wxPageFromHash(hash: string): WxPage | null {
  if (hash === "#wx") return "hub";
  if (!hash.startsWith("#wx-")) return null;
  const page = hash.slice(4);
  return (WX_PAGES as readonly string[]).includes(page) ? (page as WxPage) : null;
}

export type WxDay = { date: string; tmaxF: number | null; tminF: number | null; precipIn: number | null; et0Mm: number | null; windMph: number | null; pop: number | null; sunrise: string | null; sunset: string | null };
export type WxHour = { t: string; f: number | null; gust: number | null; pop: number | null; pin: number | null; wetBulbF: number | null; gustMph: number | null };
export type WxForecast = {
  status: "need-location" | "loading" | "ok" | "stale" | "error";
  provider: "Open-Meteo";
  host: string;
  kind: "forecast";
  retrievedAt: string | null;
  lat: number | null;
  lon: number | null;
  timezone: string;
  currentF: number | null;
  days: WxDay[];
  hours: WxHour[];
  error: string | null;
};

export function needLocation(timezone = ""): WxForecast {
  return {
    status: "need-location",
    provider: "Open-Meteo",
    host: OPEN_METEO_HOST,
    kind: "forecast",
    retrievedAt: null,
    lat: null,
    lon: null,
    timezone,
    currentF: null,
    days: [],
    hours: [],
    error: "Add a field location",
  };
}

export function forecastUrl(lat: number, lon: number, timezone: string): string {
  const url = new URL(`https://${OPEN_METEO_HOST}/v1/forecast`);
  url.searchParams.set("latitude", String(lat));
  url.searchParams.set("longitude", String(lon));
  url.searchParams.set("temperature_unit", "fahrenheit");
  url.searchParams.set("precipitation_unit", "inch");
  url.searchParams.set("wind_speed_unit", "mph");
  url.searchParams.set("timezone", timezone || "UTC");
  url.searchParams.set("forecast_days", "7");
  url.searchParams.set("current", "temperature_2m");
  url.searchParams.set("daily", "temperature_2m_max,temperature_2m_min,precipitation_sum,precipitation_probability_max,wind_speed_10m_max,et0_fao_evapotranspiration,sunrise,sunset");
  url.searchParams.set("hourly", "temperature_2m,wind_speed_10m,wind_gusts_10m,precipitation,precipitation_probability,wet_bulb_temperature_2m");
  return url.toString();
}

function num(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "") {
    const n = Number(value);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

function textAt(bag: Obj, key: string, index: number): string | null {
  const list = bag[key];
  if (!Array.isArray(list)) return null;
  const value = list[index];
  return typeof value === "string" && value ? value : null;
}

type Obj = Record<string, unknown>;

export function parseForecast(raw: unknown, lat: number, lon: number, timezone: string, retrievedAt: string): WxForecast {
  const body = (raw && typeof raw === "object" ? raw : {}) as Obj;
  const current = (body.current && typeof body.current === "object" ? body.current : {}) as Obj;
  const daily = (body.daily && typeof body.daily === "object" ? body.daily : {}) as Obj;
  const hourly = (body.hourly && typeof body.hourly === "object" ? body.hourly : {}) as Obj;
  const days: WxDay[] = [];
  (Array.isArray(daily.time) ? daily.time : []).forEach((time: unknown, i: number) => {
    if (typeof time !== "string") return;
    const at = (key: string) => (Array.isArray(daily[key]) ? num((daily[key] as unknown[])[i]) : null);
    days.push({ date: time.slice(0, 10), tmaxF: at("temperature_2m_max"), tminF: at("temperature_2m_min"), precipIn: at("precipitation_sum"), et0Mm: at("et0_fao_evapotranspiration"), windMph: at("wind_speed_10m_max"), pop: at("precipitation_probability_max"), sunrise: textAt(daily, "sunrise", i), sunset: textAt(daily, "sunset", i) });
  });
  const hours: WxHour[] = [];
  (Array.isArray(hourly.time) ? hourly.time : []).forEach((time: unknown, i: number) => {
    if (typeof time !== "string") return;
    const at = (key: string) => (Array.isArray(hourly[key]) ? num((hourly[key] as unknown[])[i]) : null);
    hours.push({ t: time.slice(0, 16), f: at("temperature_2m"), gust: at("wind_speed_10m"), pop: at("precipitation_probability"), pin: at("precipitation"), wetBulbF: at("wet_bulb_temperature_2m"), gustMph: at("wind_gusts_10m") });
  });
  if (!days.length) return { ...needLocation(timezone), status: "error", lat, lon, error: "Open-Meteo returned no days" };
  return { status: "ok", provider: "Open-Meteo", host: OPEN_METEO_HOST, kind: "forecast", retrievedAt, lat, lon, timezone, currentF: num(current.temperature_2m), days, hours, error: null };
}

export function isStale(retrievedAt: string | null, now = Date.now(), maxMs = 3 * 60 * 60 * 1000): boolean {
  if (!retrievedAt) return false;
  const t = Date.parse(retrievedAt);
  return Number.isFinite(t) && now - t > maxMs;
}

export function locationLabel(lat: number | null, lon: number | null): string {
  return lat == null || lon == null ? "No field location" : `${lat.toFixed(3)}, ${lon.toFixed(3)}`;
}

let current: WxForecast = needLocation();
const listeners = new Set<() => void>();

export function publishForecast(next: WxForecast) {
  current = next;
  listeners.forEach((fn) => fn());
}

export function currentForecast(): WxForecast {
  return current;
}

export function listenForecast(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

export async function fetchForecast(lat: number, lon: number, timezone: string, fetcher: typeof fetch = fetch): Promise<WxForecast> {
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || lat < -90 || lat > 90 || lon < -180 || lon > 180) return needLocation(timezone);
  const url = forecastUrl(lat, lon, timezone);
  try {
    const res = await fetcher(url);
    if (!res.ok) return { ...needLocation(timezone), status: "error", lat, lon, error: `Open-Meteo ${res.status}` };
    const parsed = parseForecast(await res.json(), lat, lon, timezone, new Date().toISOString());
    return isStale(parsed.retrievedAt) ? { ...parsed, status: "stale" } : parsed;
  } catch (err) {
    const message = err instanceof Error ? err.message : "Open-Meteo did not answer";
    return { ...needLocation(timezone), status: "error", lat, lon, error: message };
  }
}
