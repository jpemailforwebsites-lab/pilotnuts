import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { azmetByCode, nearbyLine, nearestAzmet, stationFace } from "./azmet.ts";
import { blankField, normalizeDoc } from "./doc.ts";
import { freshVarietal, normalizeVarietal } from "./season.ts";
import { readDripPair } from "./water.ts";

function read(path: string): string {
  return readFileSync(new URL(path, import.meta.url), "utf8");
}

test("AZMet codes resolve locally and a nearby line names Elgin", () => {
  assert.equal(azmetByCode("az47")?.id, "az47");
  assert.equal(azmetByCode("AZ47")?.id, "az47");
  assert.equal(azmetByCode("47")?.id, "az47");
  assert.equal(azmetByCode("ELG")?.id, "az47");
  assert.equal(azmetByCode("elg")?.name, "Elgin");
  assert.equal(azmetByCode("KTUS"), null);
  assert.equal(azmetByCode("TUS"), null);
  assert.equal(azmetByCode("TUC")?.id, "az01");
  const near = nearestAzmet(31.66, -110.58, 1)[0];
  assert.equal(near?.station.id, "az47");
  assert.match(nearbyLine("az47", "Elgin", near?.miles ?? 0), /az47 · Elgin · \d+ mi/);
  assert.equal(stationFace({ kind: "azmet", id: "az47" }), "az47 · Elgin");
  assert.equal(stationFace({ kind: "asos", id: "KTUS", name: "Tucson International", lat: 32.1, lon: -110.9 }), "KTUS · Tucson International");
  assert.equal(stationFace({ kind: "grid" }), "Area");
});

test("a drip pair needs both numbers, and 2 × 0.5 survives a sync round trip", () => {
  assert.deepEqual(readDripPair("  ", ""), { ok: true, clear: true });
  const half = readDripPair("2", "");
  assert.equal(half.ok, false);
  if (!half.ok) assert.equal(half.reason, "Enter both drippers and gal/hr.");
  assert.equal("clear" in half, false);
  const other = readDripPair("", "0.5");
  assert.equal(other.ok, false);
  const range = readDripPair("0", "0.5");
  assert.equal(range.ok, false);
  if (!range.ok) assert.equal(range.reason, "Drippers are 1 to 20. Gal/hr is 0.1 to 20.");
  assert.deepEqual(readDripPair("2", "0.5"), { ok: true, emitters: 2, gph: 0.5 });
  assert.deepEqual(readDripPair("2", "0.54"), { ok: true, emitters: 2, gph: 0.5 });
  const varietal = normalizeVarietal({ ...freshVarietal({ id: "v", name: "Syrah", color: "#6b2d3c" }), emitters: 2, gph: 0.5 });
  assert.equal(varietal?.emitters, 2);
  assert.equal(varietal?.gph, 0.5);
  const doc = blankField({
    id: "f",
    name: "R6",
    rows: 2,
    vinesPerRow: 4,
    vineFt: 6,
    rowFt: 10,
    headlandFt: 0,
    lat: null,
    lon: null,
    weatherZip: null,
    now: "2026-11-14T12:00:00.000Z",
  });
  doc.varietals = [varietal!];
  doc.varietalIds = Array.from({ length: doc.states.length }, () => "v");
  const again = normalizeDoc(JSON.parse(JSON.stringify(doc)));
  assert.equal(again.varietals[0]?.emitters, 2);
  assert.equal(again.varietals[0]?.gph, 0.5);
  assert.equal(again.valves[0]?.settings, undefined);
});

test("field setup drops trellis and the varietal page types both drip fields", () => {
  const pages = read("../../components/field/book-pages.tsx");
  const field = pages.slice(pages.indexOf("export function EditFieldScreen"), pages.indexOf("function VarietalDetails"));
  assert.doesNotMatch(field, /Trellis/);
  assert.doesNotMatch(field, /setTrellisOpen/);
  assert.doesNotMatch(field, /AZMET_STATIONS/);
  assert.match(field, /StationEditor/);
  assert.match(field, /noneLabel="Area"/);
  const details = pages.slice(pages.indexOf("function VarietalDetails"), pages.indexOf("function CropBlock"));
  assert.match(details, /aria-label="Drippers per vine"/);
  assert.match(details, /aria-label="gal\/hr per dripper"/);
  assert.match(details, /Enter both drippers and gal\/hr\./);
  assert.match(details, /readDripPair/);
  assert.doesNotMatch(details, /movedValveSettings/);
  assert.match(details, /Same as field/);
  const editor = read("../../components/field/station-editor.tsx");
  assert.match(editor, /placeholder="az47 or KTUS"/);
  assert.match(editor, /That station code was not found\./);
  assert.doesNotMatch(editor, /AZMET_STATIONS/);
  const server = read("./weather-server.ts");
  assert.match(server, /export const findStationCode/);
  assert.match(server, /export const listNearbyStations/);
  assert.doesNotMatch(server.slice(server.indexOf("export const findStationCode")), /authMiddleware/);
});
