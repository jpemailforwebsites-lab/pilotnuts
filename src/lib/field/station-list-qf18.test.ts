import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  arrangeStations,
  azmetByCode,
  azmetById,
  nearestAzmet,
  stationProvider,
  STATION_CAP_MI,
  type AzmetStation,
} from "./azmet.ts";
import type { StationHit } from "./weather.ts";
import type { WeatherPoint } from "./types.ts";

const SEBASTOPOL = { lat: 38.4, lon: -122.82, state: "CA" };
const TUCSON = { lat: 32.22, lon: -110.97, state: "AZ" };
const NEEDLES_CA = { lat: 34.84, lon: -114.61, state: "CA" }; // near Colorado River, CA side

function asosHit(id: string, miles: number, name = id): StationHit {
  return { kind: "asos", id, name, lat: 0, lon: 0, miles };
}

test("Sebastopol CA: no AZMET, sorted nearest first, none far", () => {
  const az = nearestAzmet(SEBASTOPOL.lat, SEBASTOPOL.lon, 3);
  const asos = [asosHit("KF6YUA", 1), asosHit("KSTS", 7), asosHit("KDVO", 23), asosHit("HWKC1", 24)];
  const result = arrangeStations(az, asos, SEBASTOPOL.lat, SEBASTOPOL.lon, SEBASTOPOL.state, { kind: "grid" });
  assert.equal(result.every((h) => h.kind !== "azmet"), true);
  assert.deepEqual(
    result.map((h) => h.miles),
    [1, 7, 23, 24],
  );
  assert.equal(result.every((h) => !h.far), true);
});

test("Arizona field: AZMET and weather.gov merged, sorted", () => {
  const az = nearestAzmet(TUCSON.lat, TUCSON.lon, 3);
  const asos = [asosHit("KTUS", 5), asosHit("KDMA", 15)];
  const result = arrangeStations(az, asos, TUCSON.lat, TUCSON.lon, TUCSON.state, { kind: "grid" });
  assert.equal(result.some((h) => h.kind === "azmet"), true);
  assert.equal(result.some((h) => h.kind === "asos"), true);
  const miles = result.map((h) => h.miles);
  assert.deepEqual(miles, [...miles].sort((a, b) => a - b));
});

test("Cap edge: exactly 50.0 is near, 50.1 is far and after all near", () => {
  const az: { station: AzmetStation; miles: number }[] = [];
  const asos = [asosHit("NEAR", 49.9), asosHit("EDGE", 50.0), asosHit("FAR", 50.1), asosHit("NEAR2", 10)];
  const result = arrangeStations(az, asos, 0, 0, "CA", { kind: "grid" });
  const near = result.filter((h) => !h.far);
  const far = result.filter((h) => h.far);
  assert.equal(near.length, 3);
  assert.equal(far.length, 1);
  assert.equal(far[0]!.id, "FAR");
  assert.equal(result[result.length - 1]!.id, "FAR");
  assert.ok(result.find((h) => h.id === "EDGE")!.miles === 50.0 && !result.find((h) => h.id === "EDGE")!.far);
});

test("State unknown: Arizona coords keep AZMET, Sebastopol coords drop it", () => {
  const azSeb = nearestAzmet(SEBASTOPOL.lat, SEBASTOPOL.lon, 3);
  const noStateSeb = arrangeStations(azSeb, [], SEBASTOPOL.lat, SEBASTOPOL.lon, null, { kind: "grid" });
  assert.equal(noStateSeb.every((h) => h.kind !== "azmet"), true);

  const azTuc = nearestAzmet(TUCSON.lat, TUCSON.lon, 3);
  const noStateTuc = arrangeStations(azTuc, [], TUCSON.lat, TUCSON.lon, null, { kind: "grid" });
  assert.equal(noStateTuc.some((h) => h.kind === "azmet"), true);
});

test("Border: CA field near river gets no AZMET even if stations under 50 mi", () => {
  const az = nearestAzmet(NEEDLES_CA.lat, NEEDLES_CA.lon, 3);
  // Mohave stations are ~few miles from Needles CA
  assert.ok(az[0]!.miles < 50);
  const result = arrangeStations(az, [], NEEDLES_CA.lat, NEEDLES_CA.lon, "CA", { kind: "grid" });
  assert.equal(result.every((h) => h.kind !== "azmet"), true);
});

test("Current pick never dropped", () => {
  const az = nearestAzmet(SEBASTOPOL.lat, SEBASTOPOL.lon, 3);
  const asos = [asosHit("KSTS", 7)];

  // azmet pick on non-AZ field
  const pickAz: WeatherPoint = { kind: "azmet", id: "az40" };
  const withAz = arrangeStations(az, asos, SEBASTOPOL.lat, SEBASTOPOL.lon, "CA", pickAz);
  const pinnedAz = withAz.find((h) => h.id === "az40");
  assert.ok(pinnedAz);
  assert.equal(pinnedAz!.pinned, true);
  assert.equal(pinnedAz!.far, true); // far from Sebastopol
  assert.equal(withAz.filter((h) => h.id === "az40").length, 1);

  // asos pick missing from list
  const pickAsos: WeatherPoint = { kind: "asos", id: "MISSING", name: "Missing", lat: 38.5, lon: -122.8 };
  const withAsos = arrangeStations(az, asos, SEBASTOPOL.lat, SEBASTOPOL.lon, "CA", pickAsos);
  const pinnedAs = withAsos.find((h) => h.id === "MISSING");
  assert.ok(pinnedAs);
  assert.equal(pinnedAs!.pinned, true);

  // pick already in list: no duplicate
  const already = arrangeStations(az, asos, SEBASTOPOL.lat, SEBASTOPOL.lon, "CA", { kind: "asos", id: "KSTS", name: "Santa Rosa", lat: 0, lon: 0 });
  assert.equal(already.filter((h) => h.id === "KSTS").length, 1);
  assert.equal(already.find((h) => h.id === "KSTS")!.pinned, true);

  // grid: nothing pinned
  const grid = arrangeStations(az, asos, SEBASTOPOL.lat, SEBASTOPOL.lon, "CA", { kind: "grid" });
  assert.equal(grid.every((h) => !h.pinned), true);
});

test("stationProvider", () => {
  assert.equal(stationProvider("azmet"), "AZMET");
  assert.equal(stationProvider("asos"), "weather.gov");
});

test("Manual code entry still works and is not gated", () => {
  const elgin = azmetByCode("az47");
  assert.equal(elgin?.id, "az47");
  assert.equal(azmetByCode("AZ47")?.id, "az47");
  assert.equal(azmetByCode("47")?.id, "az47");
  assert.equal(azmetByCode("ELG")?.id, "az47");

  const moc = azmetByCode("az40");
  assert.equal(moc?.id, "az40");
  assert.equal(azmetByCode("40")?.id, "az40");
  assert.equal(azmetByCode("MOC")?.id, "az40");
  assert.ok(azmetById("az40"));

  // Source-shape: azmetByCode and azmetById do not mention the cap, state, or box
  const src = readFileSync(new URL("./azmet.ts", import.meta.url), "utf8");
  const codeFn = src.slice(src.indexOf("export function azmetByCode"), src.indexOf("export function stationFace"));
  const idFn = src.slice(src.indexOf("export function azmetById"), src.indexOf("export function azmetByCode"));
  for (const body of [codeFn, idFn]) {
    assert.equal(body.includes("STATION_CAP_MI"), false);
    assert.equal(body.includes("state"), false);
    assert.equal(body.includes("AZ_LAT"), false);
    assert.equal(body.includes("bounding"), false);
  }

  // cleanPoint azmet branch unchanged (source check)
  const server = readFileSync(new URL("./weather-server.ts", import.meta.url), "utf8");
  const clean = server.slice(server.indexOf("function cleanPoint"), server.indexOf("export const refreshWeather"));
  assert.match(clean, /raw\.kind === "azmet" && azmetById\(raw\.id\)/);
  assert.equal(clean.includes("STATION_CAP_MI"), false);
  assert.equal(clean.includes("Arizona"), false);
});

test("No user-facing ASOS text in non-test src/", () => {
  // Spot-check the known files; full grep is for the Build paste.
  const panel = readFileSync(new URL("../../components/field/weather-panel.tsx", import.meta.url), "utf8");
  assert.equal(panel.includes('"ASOS"'), false);
  assert.equal(panel.includes("ASOS"), false);
  const server = readFileSync(new URL("./weather-server.ts", import.meta.url), "utf8");
  // Only the internal mesonet network param remains
  const userFacing = server.replace(/network.*ASOS/g, "");
  assert.equal(userFacing.includes("ASOS"), false);
});
