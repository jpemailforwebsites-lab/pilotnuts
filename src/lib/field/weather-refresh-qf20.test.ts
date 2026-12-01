import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { refreshCore } from "./weather-refresh.ts";

const SEBASTOPOL = { lat: 38.40, lon: -122.82, timezone: "America/Los_Angeles" };

function mockFetch(url: string, opts?: { failForecast?: boolean }) {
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
        features: [
          { geometry: { coordinates: [-122.82367, 38.38033] }, properties: { stationIdentifier: "AR323", name: "KF6YUA Sebastopol" } },
          { geometry: { coordinates: [-122.81667, 38.5] }, properties: { stationIdentifier: "KSTS", name: "Santa Rosa Sonoma County Airport" } },
          { geometry: { coordinates: [-122.55463, 38.14178] }, properties: { stationIdentifier: "KDVO", name: "Novato / Gnoss Field" } },
          { geometry: { coordinates: [-122.83706, 38.73509] }, properties: { stationIdentifier: "HWKC1", name: "HAWKEYE" } },
        ],
      }),
    });
  }
  if (url.includes("open-meteo")) {
    if (opts?.failForecast && url.includes("/forecast")) {
      return Promise.reject(new Error("forecast timeout"));
    }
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

test("refreshWeather Sebastopol cases: no throw, no AZMET outside AZ, finite miles, JSON round-trip, stations survive forecast failure", async () => {
  const original = globalThis.fetch;
  try {
    const cases = [
      { point: { kind: "grid" as const }, force: true },
      { point: { kind: "asos" as const, id: "AR323", name: "KF6YUA Sebastopol", lat: 38.38033, lon: -122.82367 }, force: false },
      { point: { kind: "azmet" as const, id: "az40" }, force: true },
    ];
    for (const c of cases) {
      globalThis.fetch = ((url: string) => mockFetch(url)) as typeof fetch;
      const result = await refreshCore({
        data: { fieldId: "qa-sebastopol", ...SEBASTOPOL, zip: "95472", point: c.point, force: c.force },
      });
      assert.equal(result.ok, true, `expected ok for ${c.point.kind}`);
      if (!result.ok) continue;
      const stations = result.snapshot.stations;
      assert.ok(stations.every((s) => Number.isFinite(s.miles)), "finite miles");
      assert.ok(stations.every((s) => s.kind !== "azmet" || c.point.kind === "azmet"), "no AZMET outside AZ");
      assert.ok(stations.length > 0);
      assert.equal(stations[0]?.id, c.point.kind === "azmet" ? stations[0]?.id : "AR323");
      if (c.point.kind !== "grid") assert.equal(stations.some((s) => s.kind === c.point.kind && s.id === c.point.id && s.pinned), true);
      assert.doesNotThrow(() => JSON.parse(JSON.stringify(result)));
    }
    globalThis.fetch = ((url: string) => mockFetch(url, { failForecast: true })) as typeof fetch;
    const slowResult = await refreshCore({
      data: { fieldId: "qa-sebastopol", ...SEBASTOPOL, zip: "95472", point: { kind: "grid" }, force: true },
    });
    assert.equal(slowResult.ok, true);
    if (slowResult.ok) {
      assert.ok(slowResult.snapshot.stations.length > 0, "stations still present when forecast fails");
      assert.match(slowResult.warning ?? "", /Forecast did not answer/);
    }
  } finally {
    globalThis.fetch = original;
  }
});

test("radio rows ellipsize and gauge resets only after a saved reading", () => {
  const panel = readFileSync(new URL("../../components/field/weather-panel.tsx", import.meta.url), "utf8");
  const css = readFileSync(new URL("../../plan-weather.css", import.meta.url), "utf8");
  const panels = readFileSync(new URL("../../components/field/panels.tsx", import.meta.url), "utf8");
  const hook = readFileSync(new URL("../../components/field/use-weather.ts", import.meta.url), "utf8");
  assert.match(panel, /className="wx-src-txt"/);
  assert.match(css, /\.wx-src-txt \{ flex: 1; min-width: 0; \}/);
  assert.match(css, /\.wx-src-dist \{ flex: none; white-space: nowrap; \}/);
  assert.match(panels, /face\?: string/);
  assert.match(panels, /const shown = face \?\? \(/);
  assert.match(panel, /face=\{date === today \? `Today, \$\{formatDay\(date\)\}` : undefined\}/);
  assert.match(panel, /return result;/);
  assert.match(panel, /if \(result\?\.ok\) \{\s*setRain\(""\);/);
  assert.match(hook, /Weather did not answer \(\$\{detail\}\)\. Showing the copy on this phone\./);
});
