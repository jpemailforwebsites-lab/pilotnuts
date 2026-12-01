import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { milesBetween, resolveFieldPoint } from "./azmet.ts";
import { stationListFor } from "./weather-refresh.ts";

const WENATCHEE = { lat: 47.4235, lon: -120.3103 };
const PHOENIX = { lat: 33.4484, lon: -112.074 };
const KEAT = { id: "KEAT", name: "Pangborn Memorial", lat: 47.3989, lon: -120.2067 };
const KPHX = { id: "KPHX", name: "Phoenix Sky Harbor", lat: 33.4343, lon: -112.0116 };

/** Same payload the station editor sends. A typed ZIP drops the stale field point. */
function listQuery(zip: string, lat: number | null, lon: number | null) {
  const zipOk = /^\d{5}$/.test(zip.trim());
  const hasLoc = lat != null && lon != null && Number.isFinite(lat) && Number.isFinite(lon);
  return {
    lat: zipOk ? null : (hasLoc ? lat : null),
    lon: zipOk ? null : (hasLoc ? lon : null),
    zip: zipOk ? zip.trim() : null,
  };
}

function mockFetch(url: string) {
  if (url.includes("zippopotam.us/us/98801")) {
    return Promise.resolve({
      ok: true,
      json: async () => ({ places: [{ latitude: String(WENATCHEE.lat), longitude: String(WENATCHEE.lon), "place name": "Wenatchee" }] }),
    });
  }
  const wenatchee = url.includes("47.4235,-120.3103");
  const phoenix = url.includes("33.4484,-112.0740");
  if (url.includes("api.weather.gov/points")) {
    const state = wenatchee ? "WA" : phoenix ? "AZ" : "";
    return Promise.resolve({
      ok: true,
      json: async () => ({
        properties: {
          relativeLocation: { properties: { state } },
          observationStations: `https://api.weather.gov/gridpoints/${state || "XX"}/1,1/stations`,
        },
      }),
    });
  }
  if (url.includes("/stations")) {
    const stations = url.includes("/WA/") ? [KEAT, KPHX] : [KPHX, KEAT];
    return Promise.resolve({
      ok: true,
      json: async () => ({
        features: stations.map((station) => ({
          geometry: { coordinates: [station.lon, station.lat] },
          properties: { stationIdentifier: station.id, name: station.name },
        })),
      }),
    });
  }
  return Promise.resolve({ ok: true, json: async () => ({}) });
}

test("station list refreshes from the typed ZIP, not a stale lat/lon", async () => {
  const src = readFileSync(new URL("../../components/field/station-editor.tsx", import.meta.url), "utf8");
  assert.match(src, /lat: zipOk \? null : \(hasLoc \? lat : null\)/);
  assert.match(src, /lon: zipOk \? null : \(hasLoc \? lon : null\)/);
  assert.match(src, /zip: zipOk \? zip\.trim\(\) : null/);
  assert.match(src, /findStationCode/);

  const typed = listQuery("98801", PHOENIX.lat, PHOENIX.lon);
  assert.deepEqual(typed, { lat: null, lon: null, zip: "98801" });
  const bare = listQuery("", PHOENIX.lat, PHOENIX.lon);
  assert.deepEqual(bare, { lat: PHOENIX.lat, lon: PHOENIX.lon, zip: null });
  const fieldWins = await resolveFieldPoint(PHOENIX.lat, PHOENIX.lon, "98801");
  assert.deepEqual(fieldWins, PHOENIX);

  const original = globalThis.fetch;
  globalThis.fetch = ((url: string) => mockFetch(String(url))) as typeof fetch;
  try {
    const zipPoint = await resolveFieldPoint(typed.lat, typed.lon, typed.zip);
    assert.ok(zipPoint);
    assert.ok(milesBetween(zipPoint.lat, zipPoint.lon, WENATCHEE.lat, WENATCHEE.lon) < 1);
    const zipList = await stationListFor(typed.lat, typed.lon, typed.zip, { kind: "grid" });
    assert.equal(zipList[0]?.id, "KEAT");
    const fieldList = await stationListFor(bare.lat, bare.lon, bare.zip, { kind: "grid" });
    const nearest = fieldList[0];
    assert.ok(nearest);
    assert.ok(milesBetween(PHOENIX.lat, PHOENIX.lon, nearest.lat, nearest.lon) < 80);
    assert.ok(milesBetween(WENATCHEE.lat, WENATCHEE.lon, nearest.lat, nearest.lon) > 500);
  } finally {
    globalThis.fetch = original;
  }
});
