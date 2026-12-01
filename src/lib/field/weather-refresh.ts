import { azmetById, arrangeStations, milesBetween, nearestAzmet, resolveFieldPoint, stationsAtField } from "./azmet.ts";
import { todayInZone } from "./units.ts";
import type { WeatherPoint } from "./types.ts";
import {
  mergeDays,
  parseAzmet,
  parseOpenMeteo,
  pointKey,
  shiftDate,
  type GridDay,
  type StationHit,
  type WxSnapshot,
} from "./weather.ts";

const UA = "FieldView vineyard field book";
const DAILY = "temperature_2m_max,temperature_2m_min,precipitation_sum,et0_fao_evapotranspiration,relative_humidity_2m_mean,wind_speed_10m_max";
const OVERALL_MS = 8000;
const CALL_MS = 4000;

export type WeatherResult = { ok: true; snapshot: WxSnapshot; warning: string | null } | { ok: false; reason: string; snapshot: WxSnapshot | null };

export type RefreshCoreInput = {
  fieldId: string;
  lat: number | null;
  lon: number | null;
  timezone: string;
  point: WeatherPoint;
  zip?: string | null;
  force?: boolean;
};

export async function fetchJson(url: string, ms: number, headers?: Record<string, string>, signal?: AbortSignal): Promise<unknown> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ms);
  const onAbort = () => ctrl.abort();
  if (signal) {
    if (signal.aborted) ctrl.abort();
    else signal.addEventListener("abort", onAbort, { once: true });
  }
  try {
    const response = await fetch(url, { signal: ctrl.signal, headers });
    if (!response.ok) throw new Error(String(response.status));
    return await response.json();
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", onAbort);
  }
}

export function openMeteoUrl(kind: "forecast" | "archive", lat: number, lon: number, timezone: string, extra: Record<string, string>): string {
  const url = new URL(kind === "forecast" ? "https://api.open-meteo.com/v1/forecast" : "https://archive-api.open-meteo.com/v1/archive");
  url.searchParams.set("latitude", String(lat));
  url.searchParams.set("longitude", String(lon));
  url.searchParams.set("temperature_unit", "fahrenheit");
  url.searchParams.set("precipitation_unit", "inch");
  url.searchParams.set("wind_speed_unit", "mph");
  url.searchParams.set("timezone", timezone);
  for (const [key, value] of Object.entries(extra)) url.searchParams.set(key, value);
  return url.toString();
}

export async function nearestAsos(lat: number, lon: number, limit = 3, signal?: AbortSignal): Promise<{ hits: StationHit[]; state: string | null }> {
  const headers = { Accept: "application/geo+json", "User-Agent": UA };
  const points = (await fetchJson(
    `https://api.weather.gov/points/${lat.toFixed(4)},${lon.toFixed(4)}`,
    8000,
    headers,
    signal,
  )) as { properties?: { observationStations?: string; relativeLocation?: { properties?: { state?: string } } } };
  const state = points.properties?.relativeLocation?.properties?.state ?? null;
  const listUrl = points.properties?.observationStations;
  if (!listUrl || !listUrl.startsWith("https://api.weather.gov/")) return { hits: [], state };
  const geo = (await fetchJson(listUrl, 8000, headers, signal)) as {
    features?: { geometry?: { coordinates?: number[] }; properties?: { stationIdentifier?: string; name?: string } }[];
  };
  const hits: StationHit[] = [];
  for (const feature of geo.features ?? []) {
    const coords = feature.geometry?.coordinates;
    const id = feature.properties?.stationIdentifier;
    if (!id || !/^[A-Z0-9]{3,6}$/.test(id) || !coords || coords.length < 2) continue;
    const lonS = coords[0];
    const latS = coords[1];
    if (!Number.isFinite(latS) || !Number.isFinite(lonS)) continue;
    hits.push({
      kind: "asos",
      id,
      name: (feature.properties?.name || id).slice(0, 80),
      lat: latS,
      lon: lonS,
      miles: milesBetween(lat, lon, latS, lonS),
    });
    if (hits.length >= limit) break;
  }
  return { hits, state };
}

export async function stationListFor(
  lat: number | null,
  lon: number | null,
  zip: string | null | undefined,
  point: WeatherPoint,
  signal?: AbortSignal,
): Promise<StationHit[]> {
  const fieldPoint = await resolveFieldPoint(lat, lon, zip);
  if (!fieldPoint) return [];
  const { hits, state } = await nearestAsos(fieldPoint.lat, fieldPoint.lon, 4, signal);
  return arrangeStations(nearestAzmet(fieldPoint.lat, fieldPoint.lon, 4), hits, fieldPoint.lat, fieldPoint.lon, state, point);
}

async function fetchAzmet(id: string, start: string, end: string, signal?: AbortSignal): Promise<GridDay[]> {
  const station = azmetById(id);
  if (!station || start > end) return [];
  const days: GridDay[] = [];
  let cursor = start;
  while (cursor <= end) {
    const stop = shiftDate(cursor, 119);
    const endDay = stop < end ? stop : end;
    let span = 1;
    let probe = cursor;
    while (probe < endDay && span < 130) {
      probe = shiftDate(probe, 1);
      span += 1;
    }
    const raw = await fetchJson(`https://api.azmet.arizona.edu/v1/observations/daily/${station.id}/${cursor}T00:00/P${span}D`, CALL_MS, {
      Accept: "application/json",
      "User-Agent": UA,
    }, signal);
    days.push(...parseAzmet(raw));
    cursor = shiftDate(endDay, 1);
  }
  return days;
}

function failReason(err: unknown): string {
  const name = err instanceof Error ? err.name : "Error";
  const status = (err as { status?: unknown; cause?: { status?: unknown } })?.status ?? (err as { cause?: { status?: unknown } })?.cause?.status ?? "";
  const detail = status ? `${name} ${status}` : name;
  return `refreshWeather failed: ${detail}`;
}

/** Forecast, archive, and stations together. Never throws. Stations survive a forecast failure. */
export async function refreshCore(input: { data: RefreshCoreInput }): Promise<WeatherResult> {
  const data = input.data;
  const fieldId = typeof data?.fieldId === "string" ? data.fieldId.slice(0, 80) : "";
  const timezone = typeof data?.timezone === "string" && data.timezone.length < 64 ? data.timezone : "America/Phoenix";
  const point = data?.point?.kind === "grid" || data?.point?.kind === "azmet" || data?.point?.kind === "asos" ? data.point : { kind: "grid" as const };
  const givenLat = typeof data?.lat === "number" && data.lat >= -90 && data.lat <= 90 ? data.lat : null;
  const givenLon = typeof data?.lon === "number" && data.lon >= -180 && data.lon <= 180 ? data.lon : null;
  const fieldPoint = await resolveFieldPoint(givenLat, givenLon, typeof data?.zip === "string" ? data.zip : null);
  const stationPicked = point.kind === "azmet" || point.kind === "asos";
  if (!fieldId || (!fieldPoint && !stationPicked)) {
    return { ok: false, reason: "Set a field location or ZIP before weather can load.", snapshot: null };
  }
  const lat = fieldPoint?.lat ?? null;
  const lon = fieldPoint?.lon ?? null;
  let fetchLat = lat;
  let fetchLon = lon;
  let label = "Open-Meteo grid at the field";
  let azmetId: string | null = null;
  if (point.kind === "azmet") {
    const station = azmetById(point.id);
    if (station) {
      fetchLat = station.lat;
      fetchLon = station.lon;
      azmetId = station.id;
      label = `AZMET ${station.name}`;
    }
  } else if (point.kind === "asos") {
    fetchLat = point.lat;
    fetchLon = point.lon;
    label = `Open-Meteo at ${point.name}`;
  }
  if (fetchLat == null || fetchLon == null) {
    return { ok: false, reason: "Set a field location or ZIP before weather can load.", snapshot: null };
  }
  const today = todayInZone(timezone);
  const archiveStart = `${Number(today.slice(0, 4)) - 1}-01-01`;
  const archiveEnd = shiftDate(today, -1);
  const key = pointKey(point, lat, lon);
  let warning: string | null = null;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), OVERALL_MS);
    const signal = controller.signal;
    const forecastP = fetchJson(openMeteoUrl("forecast", fetchLat, fetchLon, timezone, {
      daily: `${DAILY},precipitation_probability_max`,
      current: "temperature_2m",
      past_days: "16",
      forecast_days: "7",
    }), CALL_MS, undefined, signal).catch(() => {
      warning = warning ? `${warning} Forecast did not answer.` : "Forecast did not answer.";
      return null;
    });
    const archiveP = archiveStart <= archiveEnd
      ? fetchJson(openMeteoUrl("archive", fetchLat, fetchLon, timezone, {
          daily: DAILY,
          start_date: archiveStart,
          end_date: archiveEnd,
        }), CALL_MS, undefined, signal).catch(() => {
          warning = warning ? `${warning} Last year did not load.` : "Last year did not load. Degree days may be short.";
          return null;
        })
      : Promise.resolve(null);
    const stationsP = fieldPoint
      ? stationListFor(fieldPoint.lat, fieldPoint.lon, data?.zip, point, signal).catch(() => {
          warning = warning ? `${warning} weather.gov stations did not answer.` : "weather.gov stations did not answer.";
          return arrangeStations(nearestAzmet(fieldPoint.lat, fieldPoint.lon, 4), [], fieldPoint.lat, fieldPoint.lon, null, point);
        })
      : Promise.resolve([] as StationHit[]);
    const [forecastRaw, archiveRaw, stations] = await Promise.all([forecastP, archiveP, stationsP]);
    let azmet: GridDay[] = [];
    if (azmetId) {
      try {
        azmet = await fetchAzmet(azmetId, archiveStart, today, signal);
        label = `AZMET ${azmetById(azmetId)?.name ?? azmetId}. Forecast is still Open-Meteo.`;
      } catch {
        warning = warning ? `${warning} The AZMET station did not answer.` : "The AZMET station did not answer. Showing the Open-Meteo grid.";
      }
    }
    clearTimeout(timer);
    const forecast = forecastRaw ? parseOpenMeteo(forecastRaw) : { days: [] as GridDay[], currentF: null };
    const archive = archiveRaw ? parseOpenMeteo(archiveRaw).days : [];
    const observed = mergeDays([
      forecast.days.filter((day) => day.date < today),
      archive,
      azmet.filter((day) => day.date < today),
    ]);
    const running = mergeDays([
      forecast.days.filter((day) => day.date >= today),
      azmet.filter((day) => day.date >= today),
    ]);
    const days = mergeDays([observed, running]);
    const snapshot: WxSnapshot = {
      fieldId,
      pointKey: key,
      fetchedAt: new Date().toISOString(),
      currentF: forecast.currentF,
      days,
      stations: fieldPoint ? stationsAtField(stations, fieldPoint.lat, fieldPoint.lon, point) : [],
      label,
    };
    if (days.length === 0 && stations.length === 0) {
      return { ok: false, reason: warning ?? "Weather did not answer.", snapshot };
    }
    return { ok: true, snapshot, warning };
  } catch (err) {
    return { ok: false, reason: failReason(err), snapshot: null };
  }
}
