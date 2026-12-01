import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { blankField } from "./doc.ts";
import { reportList, reportQuery, setupLines, waterReport } from "./data-reports.ts";
import { screenVolume } from "./screen-volume.ts";
import { compactGal } from "./timeline.ts";
import { gallonsText } from "./water-landing.ts";
import { L_PER_GAL } from "./units.ts";

test("screen gallons use one scale on Data, the timeline, and Water", () => {
  assert.equal(screenVolume(8450, "gal"), "8,450 gal");
  assert.equal(screenVolume(12500, "gal"), "12.5k gal");
  assert.equal(screenVolume(640000, "gal"), "640k gal");
  assert.equal(screenVolume(3_000_000, "gal"), "3M gal");
  assert.equal(screenVolume(3_200_000, "gal"), "3.2M gal");
  assert.equal(screenVolume(12_000_000, "gal"), "12M gal");
  assert.equal(screenVolume(3_200_000 / L_PER_GAL, "L"), "3.2M L");
  assert.equal(compactGal(3_000_000, "gal"), "3M gal");
  assert.equal(compactGal(Number.NaN, "gal"), "—");
  assert.equal(compactGal(0, "gal"), "0 gal");
  assert.equal(gallonsText(3_000_000), "3M gal");
  assert.equal(gallonsText(0), "0 gal");
  assert.equal(gallonsText(6144), "6,144 gal");
});

test("Data drops the old links and Water use stays quiet without valves", () => {
  const data = readFileSync(new URL("../../components/field/data-landing.tsx", import.meta.url), "utf8");
  assert.match(data, /SetupTiles/);
  assert.match(data, /ReportsDesk/);
  assert.doesNotMatch(data, /Budget in Plan/);
  assert.doesNotMatch(data, /Add varietal/);
  assert.doesNotMatch(data, /tl-sofar/);
  assert.doesNotMatch(data, /N report/);
  const doc = blankField({
    id: "f", name: "R4 Test", rows: 1, vinesPerRow: 1, vineFt: 6, rowFt: 8, headlandFt: 0,
    lat: 34, lon: -112, weatherZip: "89031", now: "2026-11-14T12:00:00.000Z",
  });
  const query = reportQuery({ doc, scopeId: "field", season: 2026, today: "2026-11-14" });
  const lines = setupLines(doc);
  assert.equal(lines.valves, "No valves yet");
  assert.equal(lines.reports, "Flags, labor, spray log and more");
  const water = reportList(query).find((row) => row.id === "water");
  assert.equal(water?.muted, true);
  assert.equal(water?.line, "No valves yet");
  assert.equal(water?.aside, "Set up water");
  assert.equal(waterReport(query), null);
  assert.equal(reportList(query).length, 10);
  assert.equal(reportList(query)[0]?.title, "Flags");
});

test("Data middle card becomes varietal setup when chip selected; list page removed", () => {
  const landing = readFileSync(new URL("../../components/field/data-landing.tsx", import.meta.url), "utf8");
  const reports = readFileSync(new URL("../../components/field/data-reports.tsx", import.meta.url), "utf8");
  assert.match(landing, /scopeId=\{scopeId\}/);
  assert.match(landing, /onSetup=\{\(id\) => props\.onInfoVarietal\(id\)\}/);
  assert.doesNotMatch(landing, /VarietalBoard/);
  assert.doesNotMatch(landing, /"varietals"/);
  assert.match(reports, /dt-setup is-three/);
  assert.match(reports, /is-three/);
  assert.match(reports, /Select a varietal/);
  assert.match(reports, /Info size=\{15\}/);
  assert.match(reports, /\{varietal\.name \|\| "Varietal"\}<br \/>setup/);
  assert.doesNotMatch(reports, /function VarietalBoard/);
});
