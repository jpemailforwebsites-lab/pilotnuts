import { test } from "node:test";
import assert from "node:assert/strict";
import { AZMET_STATIONS, milesBetween, stationsAtField } from "./azmet.ts";
import { refreshCore, stationListFor } from "./weather-refresh.ts";
import type { StationHit } from "./weather.ts";
import type { WeatherPoint } from "./types.ts";

const FIELD_LAT = 38.4;
const FIELD_LON = -122.82;
const ZIP_POINT = { lat: 38.623, lon: -122.873 };
const KSTS = { id: "KSTS", name: "Santa Rosa Sonoma County Airport", lat: 38.5, lon: -122.81667 };
const KF6YUA = { id: "KF6YUA", name: "KF6YUA Sebastopol", lat: 38.38033, lon: -122.82367 };
const HAWKEYE = { id: "HWKC1", name: "HAWKEYE", lat: 38.73509, lon: -122.83706 };
const THREE = [KSTS, KF6YUA, HAWKEYE];

function features(rows: typeof THREE) {
  return {
    features: rows.map((s) => ({
      geometry: { coordinates: [s.lon, s.lat] },
      properties: { stationIdentifier: s.id, name: s.name },
    })),
  };
}

function mockFetch(url: string, zip = ZIP_POINT) {
  if (url.includes("zippopotam.us")) {
    return Promise.resolve({
      ok: true,
      json: async () => ({ places: [{ latitude: String(zip.lat), longitude: String(zip.lon) }] }),
    });
  }
  if (url.includes("api.weather.gov/points")) {
    const az = url.includes("33.4500") || url.includes("33.45");
    return Promise.resolve({
      ok: true,
      json: async () => ({
        properties: {
          relativeLocation: { properties: { state: az ? "AZ" : "CA" } },
          observationStations: "https://api.weather.gov/gridpoints/MTR/76,136/stations",
        },
      }),
    });
  }
  if (url.includes("/stations")) {
    const az = false;
    return Promise.resolve({
      ok: true,
      json: async () => (az ? { features: [] } : features(THREE)),
    });
  }
  if (url.includes("open-meteo")) {
    return Promise.resolve({
      ok: true,
      json: async () => ({
        daily: { time: ["2026-11-25"], temperature_2m_max: [60], temperature_2m_min: [40], precipitation_sum: [0], et0_fao_evapotranspiration: [1], relative_humidity_2m_mean: [50], wind_speed_10m_max: [5], precipitation_probability_max: [10] },
        current: { temperature_2m: 48.8 },
      }),
    });
  }
  return Promise.resolve({ ok: true, json: async () => ({}) });
}

test("list and refresh give the same field-origin miles, nearest first, KSTS not 0", async () => {
  const original = globalThis.fetch;
  globalThis.fetch = ((url: string) => mockFetch(url)) as typeof fetch;
  try {
    const point: WeatherPoint = { kind: "grid" };
    const list = await stationListFor(FIELD_LAT, FIELD_LON, "95472", point);
    const snap = await refreshCore({
      data: { fieldId: "qa-otter", lat: FIELD_LAT, lon: FIELD_LON, zip: "95472", timezone: "America/Los_Angeles", point },
    });
    assert.equal(snap.ok, true);
    if (!snap.ok) return;
    const expected = [...THREE]
      .map((s) => ({ id: s.id, miles: milesBetween(FIELD_LAT, FIELD_LON, s.lat, s.lon) }))
      .sort((a, b) => a.miles - b.miles);
    assert.deepEqual(list.map((s) => s.id), expected.map((s) => s.id));
    assert.deepEqual(snap.snapshot.stations.map((s) => s.id), expected.map((s) => s.id));
    for (const exp of expected) {
      const fromList = list.find((s) => s.id === exp.id);
      const fromSnap: StationHit | undefined = snap.snapshot.stations.find((s) => s.id === exp.id);
      assert.ok(fromList && fromSnap);
      assert.ok(Math.abs(fromList.miles - exp.miles) < 0.05);
      assert.ok(Math.abs(fromSnap.miles - exp.miles) < 0.05);
      assert.equal(fromList.miles, fromSnap.miles);
    }
    assert.notEqual(list.find((s) => s.id === "KSTS")!.miles, 0);
  } finally {
    globalThis.fetch = original;
  }
});

test("asos pick still measures from the field; KSTS appears once and is pinned", async () => {
  const original = globalThis.fetch;
  globalThis.fetch = ((url: string) => mockFetch(url)) as typeof fetch;
  try {
    const point: WeatherPoint = { kind: "asos", id: "KSTS", name: KSTS.name, lat: KSTS.lat, lon: KSTS.lon };
    const snap = await refreshCore({
      data: { fieldId: "qa-otter", lat: FIELD_LAT, lon: FIELD_LON, timezone: "America/Los_Angeles", point },
    });
    assert.equal(snap.ok, true);
    if (!snap.ok) return;
    const ksts = snap.snapshot.stations.filter((s) => s.id === "KSTS");
    assert.equal(ksts.length, 1);
    assert.equal(ksts[0]!.pinned, true);
    const expected = milesBetween(FIELD_LAT, FIELD_LON, KSTS.lat, KSTS.lon);
    assert.ok(Math.abs(ksts[0]!.miles - expected) < 0.05);
    const grid = await refreshCore({
      data: { fieldId: "qa-otter", lat: FIELD_LAT, lon: FIELD_LON, timezone: "America/Los_Angeles", point: { kind: "grid" } },
    });
    assert.equal(grid.ok, true);
    if (!grid.ok) return;
    assert.equal(ksts[0]!.miles, grid.snapshot.stations.find((s) => s.id === "KSTS")!.miles);
  } finally {
    globalThis.fetch = original;
  }
});

test("stale stored miles are recomputed from the field point", () => {
  const stale: StationHit[] = [
    { kind: "asos", id: "KSTS", name: KSTS.name, lat: KSTS.lat, lon: KSTS.lon, miles: 0 },
    { kind: "asos", id: "KF6YUA", name: KF6YUA.name, lat: KF6YUA.lat, lon: KF6YUA.lon, miles: 8.28 },
    { kind: "asos", id: "HWKC1", name: HAWKEYE.name, lat: HAWKEYE.lat, lon: HAWKEYE.lon, miles: 16.28 },
  ];
  const next = stationsAtField(stale, FIELD_LAT, FIELD_LON, { kind: "grid" });
  const ksts = next.find((s) => s.id === "KSTS");
  assert.ok(ksts);
  assert.ok(Math.abs(ksts.miles - milesBetween(FIELD_LAT, FIELD_LON, KSTS.lat, KSTS.lon)) < 0.05);
  assert.notEqual(ksts.miles, 0);
  const other = next.find((s) => s.id === "KF6YUA");
  assert.ok(other);
  assert.ok(Math.abs(other.miles - milesBetween(FIELD_LAT, FIELD_LON, KF6YUA.lat, KF6YUA.lon)) < 0.05);
});

test("ZIP fallback measures from the looked-up point", async () => {
  const original = globalThis.fetch;
  globalThis.fetch = ((url: string) => mockFetch(url)) as typeof fetch;
  try {
    const list = await stationListFor(null, null, "95472", { kind: "grid" });
    const snap = await refreshCore({
      data: { fieldId: "qa-otter", lat: null, lon: null, zip: "95472", timezone: "America/Los_Angeles", point: { kind: "grid" } },
    });
    assert.equal(snap.ok, true);
    if (!snap.ok) return;
    for (const s of THREE) {
      const exp = milesBetween(ZIP_POINT.lat, ZIP_POINT.lon, s.lat, s.lon);
      const fromList = list.find((x) => x.id === s.id);
      const fromSnap = snap.snapshot.stations.find((x) => x.id === s.id);
      assert.ok(fromList && fromSnap);
      assert.ok(Math.abs(fromList.miles - exp) < 0.05, `${s.id} list ${fromList.miles} vs ${exp}`);
      assert.ok(Math.abs(fromSnap.miles - exp) < 0.05, `${s.id} snap ${fromSnap.miles} vs ${exp}`);
    }
  } finally {
    globalThis.fetch = original;
  }
});

test("AZMET station on an Arizona field uses the field-origin rule", async () => {
  const original = globalThis.fetch;
  const azField = { lat: 33.45, lon: -112.07 };
  globalThis.fetch = ((url: string) => {
    if (url.includes("/stations")) return Promise.resolve({ ok: true, json: async () => ({ features: [] }) });
    return mockFetch(url);
  }) as typeof fetch;
  try {
    const list = await stationListFor(azField.lat, azField.lon, null, { kind: "grid" });
    const snap = await refreshCore({
      data: { fieldId: "qa-az", lat: azField.lat, lon: azField.lon, timezone: "America/Phoenix", point: { kind: "grid" } },
    });
    assert.equal(snap.ok, true);
    if (!snap.ok) return;
    const nearest = [...AZMET_STATIONS]
      .map((s) => ({ s, miles: milesBetween(azField.lat, azField.lon, s.lat, s.lon) }))
      .sort((a, b) => a.miles - b.miles)[0]!;
    const hit = list.find((s) => s.id === nearest.s.id) ?? snap.snapshot.stations.find((s) => s.id === nearest.s.id);
    assert.ok(hit, nearest.s.id);
    assert.ok(Math.abs(hit.miles - nearest.miles) < 0.05);
    assert.equal(hit.kind, "azmet");
  } finally {
    globalThis.fetch = original;
  }
});
