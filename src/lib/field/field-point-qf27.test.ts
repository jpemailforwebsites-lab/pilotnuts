import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { milesBetween, resolveFieldPoint } from "./azmet.ts";
import { blankField } from "./doc.ts";
import { fieldSetupDoneOps, newFieldCreateOps } from "./field-point.ts";
import { applyOp } from "./ops.ts";
import type { WeatherPoint } from "./types.ts";
import { refreshCore, stationListFor } from "./weather-refresh.ts";

const NOW = "2026-11-26T12:00:00.000Z";
const ZIP = { lat: 38.6184, lon: -122.862 };
const KSTS = { id: "KSTS", name: "Santa Rosa Sonoma County Airport", lat: 38.5, lon: -122.81667 };
const KF6YUA = { id: "KF6YUA", name: "KF6YUA Sebastopol", lat: 38.38033, lon: -122.82367 };
const HAWKEYE = { id: "HWKC1", name: "HAWKEYE", lat: 38.73509, lon: -122.83706 };

function field() {
  return blankField({
    id: "qa-zip",
    name: "QA",
    rows: 2,
    vinesPerRow: 4,
    vineFt: 6,
    rowFt: 10,
    headlandFt: 0,
    lat: null,
    lon: null,
    weatherZip: "95448",
    now: NOW,
    weatherPoint: { kind: "grid" },
  });
}

function mockFetch(url: string) {
  if (url.includes("zippopotam.us/us/95448")) {
    return Promise.resolve({
      ok: true,
      json: async () => ({ places: [{ latitude: String(ZIP.lat), longitude: String(ZIP.lon), "place name": "Healdsburg" }] }),
    });
  }
  if (url.includes("api.weather.gov/points")) {
    return Promise.resolve({
      ok: true,
      json: async () => ({
        properties: {
          relativeLocation: { properties: { state: "CA" } },
          observationStations: "https://api.weather.gov/gridpoints/MTR/76,136/stations",
        },
      }),
    });
  }
  if (url.includes("/stations")) {
    return Promise.resolve({
      ok: true,
      json: async () => ({
        features: [KSTS, KF6YUA, HAWKEYE].map((s) => ({
          geometry: { coordinates: [s.lon, s.lat] },
          properties: { stationIdentifier: s.id, name: s.name },
        })),
      }),
    });
  }
  if (url.includes("open-meteo")) {
    return Promise.resolve({
      ok: true,
      json: async () => ({
        daily: {
          time: ["2026-11-25"],
          temperature_2m_max: [60],
          temperature_2m_min: [40],
          precipitation_sum: [0],
          et0_fao_evapotranspiration: [1],
          relative_humidity_2m_mean: [50],
          wind_speed_10m_max: [5],
          precipitation_probability_max: [10],
        },
        current: { temperature_2m: 48.8 },
      }),
    });
  }
  return Promise.resolve({ ok: true, json: async () => ({}) });
}

function withFetch(run: () => Promise<void>) {
  const original = globalThis.fetch;
  globalThis.fetch = ((url: string) => mockFetch(String(url))) as typeof fetch;
  return run().finally(() => {
    globalThis.fetch = original;
  });
}

test("ZIP-only field point comes from lookupZip, never a station", async () => {
  await withFetch(async () => {
    const point = await resolveFieldPoint(null, null, "95448");
    assert.ok(point);
    assert.equal(point.lat, 38.6184);
    assert.equal(point.lon, -122.862);
    const hits = await stationListFor(point.lat, point.lon, "95448", { kind: "grid" });
    const miles = Object.fromEntries(hits.map((hit) => [hit.id, hit.miles]));
    assert.ok(Math.abs(miles.KSTS! - milesBetween(point.lat, point.lon, KSTS.lat, KSTS.lon)) < 0.05);
    assert.ok(Math.abs(miles.KF6YUA! - milesBetween(point.lat, point.lon, KF6YUA.lat, KF6YUA.lon)) < 0.05);
    assert.ok(Math.abs(miles.HWKC1! - milesBetween(point.lat, point.lon, HAWKEYE.lat, HAWKEYE.lon)) < 0.05);
    assert.ok(Math.min(...Object.values(miles)) > 0.1);
  });
});

test("fieldSetupDoneOps never writes lat/lon for a station pick", () => {
  const before = field();
  const asos: WeatherPoint = { kind: "asos", id: "KSTS", name: KSTS.name, lat: KSTS.lat, lon: KSTS.lon };
  const asosOps = fieldSetupDoneOps(before, { name: "QA", zip: "95448", weatherPoint: asos });
  assert.ok(asosOps.some((op) => op.type === "weather.point"));
  assert.equal(asosOps.some((op) => op.type === "field.meta" && ("lat" in (op.patch ?? {}) || "lon" in (op.patch ?? {}))), false);
  let after = before;
  for (const op of asosOps) {
    const result = applyOp(after, op);
    assert.equal(result.ok, true);
    if (result.ok) after = result.doc;
  }
  assert.equal(after.lat, null);
  assert.equal(after.lon, null);
  const azmet: WeatherPoint = { kind: "azmet", id: "az47" };
  const azmetOps = fieldSetupDoneOps(before, { name: "QA", zip: "95448", weatherPoint: azmet });
  assert.equal(azmetOps.some((op) => op.type === "field.meta" && ("lat" in (op.patch ?? {}) || "lon" in (op.patch ?? {}))), false);
});

test("newFieldCreateOps with ZIP 95448 + KSTS pick stores the ZIP point", async () => {
  await withFetch(async () => {
    const point: WeatherPoint = { kind: "asos", id: "KSTS", name: KSTS.name, lat: KSTS.lat, lon: KSTS.lon };
    const result = await newFieldCreateOps(null, { name: "QA ZIP 95448", zip: "95448", weatherPoint: point });
    assert.equal(result.lat, 38.6184);
    assert.equal(result.lon, -122.862);
    assert.ok(result.ops.some((op) => op.type === "weather.point" && op.point.kind === "asos" && op.point.id === "KSTS"));
    const none = await newFieldCreateOps(null, { name: "QA", zip: null, weatherPoint: point });
    assert.equal(none.lat, null);
    assert.equal(none.lon, null);
  });
});

test("refreshCore succeeds with no field point when a station is picked", async () => {
  const original = globalThis.fetch;
  const seen: string[] = [];
  try {
    globalThis.fetch = ((url: string) => {
      seen.push(String(url));
      return mockFetch(String(url));
    }) as typeof fetch;
    const doc = field();
    doc.weatherZip = null;
    const result = await refreshCore({
      data: {
        fieldId: doc.id,
        lat: null,
        lon: null,
        zip: null,
        timezone: "America/Los_Angeles",
        point: { kind: "asos", id: "KSTS", name: KSTS.name, lat: KSTS.lat, lon: KSTS.lon },
        force: true,
      },
    });
    assert.equal(result.ok, true);
    assert.equal(doc.lat, null);
    assert.equal(doc.lon, null);
    const forecast = seen.find((url) => url.includes("open-meteo.com/v1/forecast"));
    assert.ok(forecast);
    assert.match(forecast!, /latitude=38\.5(&|$)/);
    assert.match(forecast!, /longitude=-122\.81667/);
  } finally {
    globalThis.fetch = original;
  }
});

test("New field suggestions with null-template + typed ZIP measure from the ZIP point", async () => {
  await withFetch(async () => {
    const point = await resolveFieldPoint(null, null, "95448");
    assert.ok(point);
    const hits = await stationListFor(point.lat, point.lon, "95448", { kind: "grid" });
    assert.ok(hits.length > 0);
    assert.ok(hits.every((hit) => hit.miles > 0.1));
  });
});

test("source: setup and new field do not copy a station onto the field point", () => {
  const setup = readFileSync(new URL("../../components/field/book-pages.tsx", import.meta.url), "utf8");
  const sheet = readFileSync(new URL("../../components/field/new-field-sheet.tsx", import.meta.url), "utf8");
  assert.match(setup, /fieldSetupDoneOps\(field,/);
  assert.doesNotMatch(setup, /patch: \{ lat: hit\.lat/);
  assert.doesNotMatch(setup, /patch: \{ lat: point\.lat/);
  assert.match(sheet, /newFieldCreateOps\(/);
  assert.doesNotMatch(sheet, /finish\(station\.lat/);
  assert.doesNotMatch(sheet, /finish\(point\.lat/);
});
