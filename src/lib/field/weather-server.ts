import { createServerFn } from "@tanstack/react-start";
import { activeFarmOf, fieldInFarm } from "./farm-access.ts";
import { memberCanRead } from "./member-gate.ts";
import { nearestAzmet, azmetById, azmetByCode, nearbyLine, stationFace, arrangeStations, resolveFieldPoint, stationsAtField } from "./azmet.ts";
import { fetchJson, openMeteoUrl, refreshCore, stationListFor } from "./weather-refresh.ts";
import { lookupZip, guessTimezone } from "./geo.ts";
import type { WeatherPoint } from "./types.ts";
import { todayInZone } from "./units.ts";
import {
  daysToStore,
  archiveDaysToStore,
  parseOpenMeteo,
  pointKey,
  shiftDate,
  type GridDay,
  type StationHit,
  type WxSnapshot,
} from "./weather.ts";

const UA = "FieldView vineyard field book";
const FRESH_MS = 30 * 60 * 1000;

async function getSql() {
  const { getSql: open } = await import("../db.ts");
  return open();
}

type RefreshInput = {
  fieldId: string;
  lat: number | null;
  lon: number | null;
  zip: string | null;
  timezone: string;
  point: WeatherPoint;
  force?: boolean;
  farmId?: string;
};

export type WeatherResult = { ok: true; snapshot: WxSnapshot; warning: string | null } | { ok: false; reason: string; snapshot: WxSnapshot | null };

export { fetchJson, openMeteoUrl };

function num(value: unknown): number | null {
  if (value == null || value === "") return null;
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) ? n : null;
}

async function readSnapshot(fieldId: string): Promise<WxSnapshot | null> {
  const sql = await getSql();
  const meta = await sql<{
    point_key: string;
    label: string;
    current_f: number | null;
    stations: unknown;
    fetched_at: string;
  }>`select point_key, label, current_f, stations, fetched_at::text as fetched_at from weather_meta where field_id = ${fieldId}`;
  const row = meta[0];
  if (!row) return null;
  const days = await sql<{
    date: string;
    tmax_f: number | null;
    tmin_f: number | null;
    precip_in: number | null;
    et0_mm: number | null;
    humidity_pct: number | null;
    rain_chance_pct: number | null;
    wind_mph: number | null;
    source: string;
  }>`select date::text as date, tmax_f, tmin_f, precip_in, et0_mm, humidity_pct, rain_chance_pct, wind_mph, source
      from weather_days where field_id = ${fieldId} order by date asc`;
  let stations: StationHit[] = [];
  const rawStations = typeof row.stations === "string" ? JSON.parse(row.stations) : row.stations;
  if (Array.isArray(rawStations)) stations = rawStations as StationHit[];
  return {
    fieldId,
    pointKey: row.point_key,
    fetchedAt: row.fetched_at,
    currentF: num(row.current_f),
    label: row.label,
    stations,
    days: days.map((day) => ({
      date: day.date,
      tmaxF: num(day.tmax_f),
      tminF: num(day.tmin_f),
      precipIn: num(day.precip_in),
      et0Mm: num(day.et0_mm),
      humidityPct: num(day.humidity_pct),
      rainChancePct: num(day.rain_chance_pct),
      windMph: num(day.wind_mph),
      source: day.source === "azmet" ? "azmet" : "open-meteo",
    })),
  };
}

async function writeDays(fieldId: string, days: GridDay[], today: string, mode: "refresh" | "archive" = "refresh"): Promise<void> {
  const sql = await getSql();
  const existing = await sql<{
    date: string;
    tmax_f: number | null;
    tmin_f: number | null;
    precip_in: number | null;
    et0_mm: number | null;
    humidity_pct: number | null;
    rain_chance_pct: number | null;
    wind_mph: number | null;
    source: string;
  }>`select date::text as date, tmax_f, tmin_f, precip_in, et0_mm, humidity_pct, rain_chance_pct, wind_mph, source
      from weather_days where field_id = ${fieldId}`;
  const stored: GridDay[] = existing.map((row) => ({
    date: String(row.date).slice(0, 10),
    tmaxF: num(row.tmax_f),
    tminF: num(row.tmin_f),
    precipIn: num(row.precip_in),
    et0Mm: num(row.et0_mm),
    humidityPct: num(row.humidity_pct),
    rainChancePct: num(row.rain_chance_pct),
    windMph: num(row.wind_mph),
    source: row.source === "azmet" ? "azmet" : "open-meteo",
  }));
  const write = mode === "archive" ? archiveDaysToStore(stored, days, today) : daysToStore(stored, days, today);
  if (write.length === 0) return;
  const size = 40;
  for (let i = 0; i < write.length; i += size) {
    const slice = write.slice(i, i + size);
    const params: unknown[] = [];
    const tuples = slice.map((day) => {
      const base = params.length;
      params.push(
        fieldId,
        day.date,
        day.tmaxF,
        day.tminF,
        day.precipIn,
        day.et0Mm,
        day.humidityPct,
        day.rainChancePct,
        day.windMph,
        day.source,
      );
      const p = (n: number) => `$${base + n}`;
      return `(${p(1)}, ${p(2)}::date, ${p(3)}, ${p(4)}, ${p(5)}, ${p(6)}, ${p(7)}, ${p(8)}, ${p(9)}, ${p(10)})`;
    });
    await sql.query(
      `insert into weather_days (field_id, date, tmax_f, tmin_f, precip_in, et0_mm, humidity_pct, rain_chance_pct, wind_mph, source)
       values ${tuples.join(",")}
       on conflict (field_id, date) do update set
         tmax_f = excluded.tmax_f,
         tmin_f = excluded.tmin_f,
         precip_in = excluded.precip_in,
         et0_mm = excluded.et0_mm,
         humidity_pct = excluded.humidity_pct,
         rain_chance_pct = excluded.rain_chance_pct,
         wind_mph = excluded.wind_mph,
         source = excluded.source`,
      params,
    );
  }
}

function cleanPoint(raw: WeatherPoint | undefined): WeatherPoint {
  if (!raw || raw.kind === "grid") return { kind: "grid" };
  if (raw.kind === "azmet" && azmetById(raw.id)) return { kind: "azmet", id: raw.id };
  if (
    raw.kind === "asos" &&
    typeof raw.id === "string" &&
    /^[A-Z0-9]{3,6}$/.test(raw.id) &&
    Number.isFinite(raw.lat) &&
    Number.isFinite(raw.lon)
  ) {
    return { kind: "asos", id: raw.id, name: String(raw.name || raw.id).slice(0, 80), lat: raw.lat, lon: raw.lon };
  }
  return { kind: "grid" };
}

async function refreshWeatherCore(
  context: { userId?: string } | undefined,
  data: RefreshInput,
): Promise<WeatherResult> {
  const userId = context?.userId;
    const fieldId = typeof data?.fieldId === "string" ? data.fieldId.slice(0, 80) : "";
    if (!fieldId) return { ok: false, reason: "That field is missing.", snapshot: null };
    if (userId) {
      const farm = await activeFarmOf(userId, undefined, data.farmId);
      if (!farm || !memberCanRead(farm.access) || !(await fieldInFarm(fieldId, farm.farmId))) {
        return { ok: false, reason: "That field is missing.", snapshot: null };
      }
    }
    const timezone = typeof data.timezone === "string" && data.timezone.length < 64 ? data.timezone : "America/Phoenix";
    const point = cleanPoint(data.point);
    let lat = typeof data.lat === "number" && data.lat >= -90 && data.lat <= 90 ? data.lat : null;
    let lon = typeof data.lon === "number" && data.lon >= -180 && data.lon <= 180 ? data.lon : null;
    if ((lat == null || lon == null) && data.zip && /^\d{5}$/.test(data.zip)) {
      const looked = await lookupZip(data.zip);
      if (looked) {
        lat = looked.lat;
        lon = looked.lon;
      }
    }
    const fieldPoint = await resolveFieldPoint(lat, lon, data.zip);
    const aim = (snapshot: WxSnapshot | null): WxSnapshot | null => {
      if (!snapshot || !fieldPoint || !snapshot.stations) return snapshot;
      return { ...snapshot, stations: stationsAtField(snapshot.stations, fieldPoint.lat, fieldPoint.lon, point) };
    };
    const stored = userId ? await readSnapshot(fieldId).catch(() => null) : null;
    const key = pointKey(point, lat, lon);
    if (stored && !data.force && stored.pointKey === key && Date.now() - Date.parse(stored.fetchedAt) < FRESH_MS && stored.days.length > 0) {
      const painted = aim(stored);
      if (painted) return { ok: true, snapshot: painted, warning: null };
    }
    const stationPicked = point.kind === "azmet" || point.kind === "asos";
    if ((lat == null || lon == null) && !stationPicked) {
      return { ok: false, reason: "Set a field location or ZIP before weather can load.", snapshot: aim(stored) };
    }
    const today = todayInZone(timezone);
    try {
      const built = await refreshCore({ data: { fieldId, lat, lon, timezone, point, zip: data.zip, force: data.force } });
      if (!built.ok || !built.snapshot) {
        return { ok: false, reason: built.ok ? "Weather did not answer." : built.reason, snapshot: aim(built.snapshot ?? stored) };
      }
      if (userId) {
        await writeDays(fieldId, built.snapshot.days, today);
        const sql = await getSql();
        await sql`insert into weather_meta (field_id, point_key, label, current_f, stations, fetched_at)
          values (${fieldId}, ${built.snapshot.pointKey}, ${built.snapshot.label}, ${built.snapshot.currentF}, ${JSON.stringify(built.snapshot.stations)}::jsonb, now())
          on conflict (field_id) do update set
            point_key = excluded.point_key,
            label = excluded.label,
            current_f = excluded.current_f,
            stations = excluded.stations,
            fetched_at = now()`;
        const fresh = await readSnapshot(fieldId);
        const painted = aim(fresh ?? built.snapshot);
        if (!painted) return { ok: false, reason: "Weather did not answer.", snapshot: aim(stored) };
        return { ok: true, snapshot: painted, warning: built.warning };
      }
      const memory = aim(built.snapshot) ?? built.snapshot;
      return { ok: true, snapshot: memory, warning: built.warning };
    } catch (err) {
      const name = err instanceof Error ? err.name : "Error";
      const status = (err as { status?: unknown; cause?: { status?: unknown } })?.status ?? (err as { cause?: { status?: unknown } })?.cause?.status ?? "";
      const detail = status ? `${name} ${status}` : name;
      return { ok: false, reason: `refreshWeather failed: ${detail}`, snapshot: aim(stored) };
  }
}

const refreshWeatherServer = createServerFn({ method: "POST" })
  .validator((input: RefreshInput) => input)
  .handler(async ({ context, data }) => refreshWeatherCore(context as { userId?: string } | undefined, data));

export const refreshWeather = async (opts: { data: RefreshInput; context?: { userId?: string } }): Promise<WeatherResult> => {
  try {
    return await refreshWeatherServer(opts);
  } catch (err) {
    if (err instanceof Error && /No Start context/.test(err.message)) {
      return refreshWeatherCore(opts.context, opts.data);
    }
    throw err;
  }
};

export type BackfillInput = {
  fieldId: string;
  lat: number | null;
  lon: number | null;
  zip: string | null;
  timezone: string;
  point: WeatherPoint;
  year: number;
  farmId?: string;
};

export type BackfillResult = { ok: boolean; reason: string | null; snapshot: WxSnapshot | null; empty: boolean };

async function ensureArchiveTable(): Promise<void> {
  const sql = await getSql();
  await sql`create table if not exists weather_archive (
    field_id text not null,
    year integer not null,
    point_key text not null,
    through_date date not null,
    primary key (field_id, year)
  )`;
}

/** Nearest airport daily history. Used only when the Open-Meteo archive does not answer. */
async function fetchStationDaily(lat: number, lon: number, start: string, end: string): Promise<GridDay[]> {
  const headers = { Accept: "application/geo+json", "User-Agent": UA };
  const points = (await fetchJson(
    `https://api.weather.gov/points/${lat.toFixed(4)},${lon.toFixed(4)}`,
    8000,
    headers,
  )) as { properties?: { observationStations?: string; relativeLocation?: { properties?: { state?: string } } } };
  const state = points.properties?.relativeLocation?.properties?.state;
  const stationsUrl = points.properties?.observationStations;
  if (!state || !stationsUrl) return [];
  const list = (await fetchJson(stationsUrl, 8000, headers)) as { features?: { properties?: { stationIdentifier?: string } }[] };
  const identifier = list.features?.[0]?.properties?.stationIdentifier ?? "";
  const station = identifier.length === 4 && identifier.startsWith("K") ? identifier.slice(1) : identifier;
  if (!station) return [];
  const [y1, m1, d1] = start.split("-");
  const [y2, m2, d2] = end.split("-");
  const url = new URL("https://mesonet.agron.iastate.edu/cgi-bin/request/daily.py");
  url.searchParams.set("network", `${state}_ASOS`);
  url.searchParams.set("stations", station);
  url.searchParams.set("year1", y1);
  url.searchParams.set("month1", String(Number(m1)));
  url.searchParams.set("day1", String(Number(d1)));
  url.searchParams.set("year2", y2);
  url.searchParams.set("month2", String(Number(m2)));
  url.searchParams.set("day2", String(Number(d2)));
  url.searchParams.append("var", "max_temp_f");
  url.searchParams.append("var", "min_temp_f");
  url.searchParams.append("var", "precip_in");
  url.searchParams.set("format", "json");
  const raw = await fetchJson(url.toString(), 20000, { "User-Agent": UA });
  if (!Array.isArray(raw)) return [];
  const days: GridDay[] = [];
  for (const row of raw) {
    if (!row || typeof row !== "object") continue;
    const item = row as { day?: unknown; max_temp_f?: unknown; min_temp_f?: unknown; precip_in?: unknown };
    const date = typeof item.day === "string" ? item.day.slice(0, 10) : "";
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
    days.push({
      date,
      tmaxF: num(item.max_temp_f),
      tminF: num(item.min_temp_f),
      precipIn: num(item.precip_in),
      et0Mm: null,
      humidityPct: null,
      rainChancePct: null,
      windMph: null,
      source: "open-meteo",
    });
  }
  return days;
}

/** Open-Meteo archive for one calendar year. Station days and yesterday/today stay as recorded. */
async function backfillWeatherYearCore(
  context: { userId?: string } | undefined,
  data: BackfillInput,
): Promise<BackfillResult> {
  const userId = context?.userId;
    const fieldId = typeof data?.fieldId === "string" ? data.fieldId.slice(0, 80) : "";
    const year = Number(data?.year);
    if (!fieldId || !Number.isInteger(year)) return { ok: false, reason: "That year is missing.", snapshot: null, empty: true };
    if (userId) {
      const farm = await activeFarmOf(userId, undefined, data.farmId);
      if (!farm || !memberCanRead(farm.access) || !(await fieldInFarm(fieldId, farm.farmId))) {
        return { ok: false, reason: "That year is missing.", snapshot: null, empty: true };
      }
    }
    const timezone = typeof data.timezone === "string" && data.timezone.length < 64 ? data.timezone : "America/Phoenix";
    const today = todayInZone(timezone);
    const thisYear = Number(today.slice(0, 4));
    if (year > thisYear || year < thisYear - 10) return { ok: false, reason: "That year is out of range.", snapshot: null, empty: true };
    const point = cleanPoint(data.point);
    let lat = typeof data.lat === "number" && data.lat >= -90 && data.lat <= 90 ? data.lat : null;
    let lon = typeof data.lon === "number" && data.lon >= -180 && data.lon <= 180 ? data.lon : null;
    if ((lat == null || lon == null) && data.zip && /^\d{5}$/.test(data.zip)) {
      const looked = await lookupZip(data.zip);
      if (looked) {
        lat = looked.lat;
        lon = looked.lon;
      }
    }
    let fetchLat = lat;
    let fetchLon = lon;
    if (point.kind === "azmet") {
      const station = azmetById(point.id);
      if (station) {
        fetchLat = station.lat;
        fetchLon = station.lon;
      }
    } else if (point.kind === "asos") {
      fetchLat = point.lat;
      fetchLon = point.lon;
    }
    const stored = userId ? await readSnapshot(fieldId).catch(() => null) : null;
    if (fetchLat == null || fetchLon == null) {
      return { ok: false, reason: "Set a field location or ZIP before weather can load.", snapshot: stored, empty: true };
    }
    const key = pointKey(point, lat, lon);
    const start = `${year}-01-01`;
    const end = year < thisYear ? `${year}-12-31` : shiftDate(today, -1);
    let sql: Awaited<ReturnType<typeof getSql>> | null = null;
    if (userId) {
      await ensureArchiveTable();
      sql = await getSql();
      const marks = await sql<{ point_key: string; through_date: string }>`
        select point_key, through_date::text as through_date from weather_archive where field_id = ${fieldId} and year = ${year}`;
      const mark = marks[0];
      const lag = shiftDate(today, -5);
      const covered = mark && mark.point_key === key && (year < thisYear || String(mark.through_date).slice(0, 10) >= lag);
      if (covered) return { ok: true, reason: null, snapshot: stored, empty: false };
    }
    if (start > end) return { ok: true, reason: null, snapshot: stored, empty: !(stored?.days.some((day) => day.date.startsWith(`${year}-`))) };
    const daily = "temperature_2m_max,temperature_2m_min,precipitation_sum,et0_fao_evapotranspiration,relative_humidity_2m_mean,wind_speed_10m_max";
    const load = async (stop: string) => {
      const raw = await fetchJson(openMeteoUrl("archive", fetchLat!, fetchLon!, timezone, { daily, start_date: start, end_date: stop }), 20000);
      return parseOpenMeteo(raw).days;
    };
    let days: GridDay[] = [];
    let answered = false;
    try {
      days = await load(end);
      answered = true;
    } catch {
      const older = shiftDate(today, -5);
      const stop = older < end ? older : end;
      if (stop >= start) {
        try {
          days = await load(stop);
          answered = true;
        } catch {
          answered = false;
        }
      }
    }
    if (!answered) {
      try {
        days = await fetchStationDaily(fetchLat, fetchLon, start, end);
        answered = true;
      } catch {
        return { ok: false, reason: "Weather history did not answer.", snapshot: stored, empty: false };
      }
    }
    const yearDays = days.filter((day) => day.date.startsWith(`${year}-`) && day.date < today);
    yearDays.sort((a, b) => (a.date < b.date ? -1 : 1));
    if (userId && sql) {
      try {
        await writeDays(fieldId, yearDays, today, "archive");
        const through = yearDays.length ? yearDays[yearDays.length - 1].date : end;
        await sql`insert into weather_archive (field_id, year, point_key, through_date)
          values (${fieldId}, ${year}, ${key}, ${through})
          on conflict (field_id, year) do update set point_key = excluded.point_key, through_date = excluded.through_date`;
        await sql`insert into weather_meta (field_id, point_key, label, stations)
          values (${fieldId}, ${key}, ${"Open-Meteo archive"}, ${JSON.stringify([])}::jsonb)
          on conflict (field_id) do nothing`;
      } catch {
        return { ok: false, reason: "Weather history did not save.", snapshot: stored, empty: yearDays.length === 0 };
      }
      const fresh = await readSnapshot(fieldId).catch(() => stored);
      const saved = fresh?.days.some((day) => day.date.startsWith(`${year}-`) && day.date < today && (day.tmaxF != null || day.precipIn != null)) ?? false;
      return { ok: true, reason: null, snapshot: fresh, empty: !saved && yearDays.length === 0 };
    }
    return {
      ok: true,
      reason: null,
      snapshot: {
        fieldId,
        pointKey: key,
        fetchedAt: new Date().toISOString(),
        currentF: null,
        days: yearDays,
        stations: [],
        label: "Open-Meteo archive",
      },
      empty: yearDays.length === 0,
  };
}

const backfillWeatherYearServer = createServerFn({ method: "POST" })
  .validator((input: BackfillInput) => input)
  .handler(async ({ context, data }) => backfillWeatherYearCore(context as { userId?: string } | undefined, data));

export const backfillWeatherYear = async (opts: { data: BackfillInput; context?: { userId?: string } }): Promise<BackfillResult> => {
  try {
    return await backfillWeatherYearServer(opts);
  } catch (err) {
    if (err instanceof Error && /No Start context/.test(err.message)) {
      return backfillWeatherYearCore(opts.context, opts.data);
    }
    throw err;
  }
};

export type PlaceHit =
  | { ok: true; lat: number; lon: number; elevationFt: number | null; timezone: string }
  | { ok: false; reason: string };

/** Time zone and elevation for a ZIP or a point. Arizona resolves to America/Phoenix. */
export const resolvePlace = createServerFn({ method: "POST" })
  .validator((input: { lat?: number | null; lon?: number | null; zip?: string | null }) => input)
  .handler(async ({ data }): Promise<PlaceHit> => {
    let lat = typeof data.lat === "number" && Number.isFinite(data.lat) ? data.lat : null;
    let lon = typeof data.lon === "number" && Number.isFinite(data.lon) ? data.lon : null;
    if ((lat == null || lon == null) && data.zip && /^\d{5}$/.test(data.zip)) {
      const found = await lookupZip(data.zip);
      if (found) {
        lat = found.lat;
        lon = found.lon;
      }
    }
    if (lat == null || lon == null) return { ok: false, reason: "Enter a 5-digit ZIP or pick a station." };
    try {
      const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&timezone=auto&forecast_days=1&current=temperature_2m`;
      const body = (await fetchJson(url, 8000)) as { elevation?: unknown; timezone?: unknown };
      const meters = typeof body.elevation === "number" ? body.elevation : null;
      const zone = typeof body.timezone === "string" && body.timezone.length > 0 ? body.timezone : guessTimezone(lat, lon);
      return {
        ok: true,
        lat,
        lon,
        elevationFt: meters == null ? null : Math.round(meters * 3.280839895),
        timezone: zone,
      };
    } catch {
      return { ok: true, lat, lon, elevationFt: null, timezone: guessTimezone(lat, lon) };
    }
  });

export type StationCodeHit =
  | { ok: true; point: WeatherPoint; label: string }
  | { ok: false; reason: string };

/** AZMet from the local table, otherwise one NWS station. No invented leading K. */
export const findStationCode = createServerFn({ method: "POST" })
  .validator((input: { code?: string | null }) => input)
  .handler(async ({ data }): Promise<StationCodeHit> => {
    const raw = typeof data.code === "string" ? data.code : "";
    const local = azmetByCode(raw);
    if (local) {
      const point: WeatherPoint = { kind: "azmet", id: local.id };
      return { ok: true, point, label: stationFace(point) };
    }
    const id = raw.trim().toUpperCase();
    if (!/^[A-Z0-9]{3,5}$/.test(id)) return { ok: false, reason: "That station code was not found." };
    try {
      const body = (await fetchJson(`https://api.weather.gov/stations/${encodeURIComponent(id)}`, 8000, {
        Accept: "application/geo+json",
        "User-Agent": UA,
      })) as { geometry?: { coordinates?: number[] }; properties?: { stationIdentifier?: string; name?: string } };
      const coords = body.geometry?.coordinates;
      const lat = coords?.[1];
      const lon = coords?.[0];
      if (typeof lat !== "number" || typeof lon !== "number" || !Number.isFinite(lat) || !Number.isFinite(lon)) {
        return { ok: false, reason: "That station code was not found." };
      }
      const stationId = (body.properties?.stationIdentifier || id).toUpperCase();
      const name = (body.properties?.name || stationId).slice(0, 80);
      const point: WeatherPoint = { kind: "asos", id: stationId, name, lat, lon };
      return { ok: true, point, label: stationFace(point) };
    } catch {
      return { ok: false, reason: "That station code was not found." };
    }
  });

export type NearbyStation = {
  kind: "azmet" | "asos";
  id: string;
  name: string;
  lat: number;
  lon: number;
  miles: number;
  line: string;
};

/** Nearest stations from the field point. A ZIP is used only when the point is missing. */
export const listNearbyStations = createServerFn({ method: "POST" })
  .validator((input: { lat?: number | null; lon?: number | null; zip?: string | null }) => input)
  .handler(async ({ data }): Promise<NearbyStation[]> => {
    const fieldPoint = await resolveFieldPoint(data.lat, data.lon, data.zip);
    if (!fieldPoint) return [];
    let arranged: StationHit[] = [];
    try {
      arranged = await stationListFor(fieldPoint.lat, fieldPoint.lon, null, { kind: "grid" });
    } catch {
      arranged = arrangeStations(nearestAzmet(fieldPoint.lat, fieldPoint.lon, 4), [], fieldPoint.lat, fieldPoint.lon, null, { kind: "grid" });
    }
    return arranged
      .filter((h) => !h.far)
      .map((h) => ({
        kind: h.kind,
        id: h.id,
        name: h.name,
        lat: h.lat,
        lon: h.lon,
        miles: h.miles,
        line: nearbyLine(h.id, h.name, h.miles),
      }));
  });
