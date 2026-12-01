import assert from "node:assert/strict";
import test from "node:test";
import { blankField } from "./doc.ts";
import { freshVarietal } from "./season.ts";
import { capView } from "./caps.ts";
import { GAL_PER_ACRE_INCH, G_PER_PPM_ACRE_INCH, irrigationCredit, irrigationValveParts, nitrogenLeftAfterWater, waterBoronLines } from "./water-credit.ts";
import { dripLines, waterUse } from "./water-landing.ts";
import { waterSuitability } from "./water-suitability.ts";
import { theoryAcres } from "./plan-basis.ts";
import type { FieldDoc, WaterTest } from "./types.ts";

function yard(): FieldDoc {
  const doc = blankField({
    id: "f", name: "Block", rows: 1, vinesPerRow: 4, vineFt: 5, rowFt: 8, headlandFt: 0,
    lat: 34, lon: -112, weatherZip: "89031", now: "2026-07-08T12:00:00.000Z",
  });
  doc.states = ["live", "live", "live", "live"];
  const syrah = freshVarietal({ id: "sy", name: "Syrah", color: "#c45b8c" });
  syrah.emitters = 1;
  syrah.gph = 0.5;
  const grenache = freshVarietal({ id: "gr", name: "Grenache", color: "#8fce6a" });
  grenache.emitters = 2;
  grenache.gph = 0.5;
  doc.varietals = [syrah, grenache];
  doc.varietalIds = ["sy", "sy", "gr", "gr"];
  doc.valves = [{ id: "mid", name: "Middle", color: "#E0873A", notes: "", deletedAt: null, settings: [{ emitters: 2, gph: 1, from: "1970-01-01" }] }];
  doc.valveIds = ["mid", "mid", "mid", "mid"];
  return doc;
}

test("drippers are per varietal, and one run does not give every vine the same gallons", () => {
  const doc = yard();
  const valve = doc.valves[0]!;
  const needs = new Map<string, number | null>([["sy", 6], ["gr", 5.4]]);
  const split = dripLines(doc, valve, "2026-07-08", needs, 3);
  const syrah = split.lines.find((line) => line.id === "sy")!;
  const grenache = split.lines.find((line) => line.id === "gr")!;
  assert.equal(syrah.galHr, 1);
  assert.equal(grenache.galHr, 2);
  assert.equal(split.galHr, 3);
  assert.equal(syrah.needHoursText, "12 h 0 m");
  assert.equal(grenache.needHoursText, "5 h 24 m");
  assert.equal(syrah.runGal, 1.5);
  assert.equal(grenache.runGal, 3);
  assert.ok(Math.abs(syrah.share + grenache.share - 1) < 1e-9);
});

test("usage inches follow vine spacing, and a varietal only counts its flow share", () => {
  const doc = yard();
  doc.runs = [{ id: "r", valveId: "mid", date: "2026-06-01", time: "06:00", minutes: 60, status: "ran", note: "" }];
  const all = waterUse(doc, 2026, null);
  assert.equal(all.gallons, 3);
  assert.equal(all.valves.length, 1);
  assert.equal(all.valves[0]!.whole, true);
  const grenache = waterUse(doc, 2026, "gr");
  assert.ok(Math.abs(grenache.gallons - 2) < 1e-9);
  assert.equal(grenache.valves[0]!.whole, false);
  assert.ok(Math.abs(grenache.valves[0]!.share - 2 / 3) < 1e-9);
  const acres = (2 * 5 * 8) / 43560;
  const inches = (2 / GAL_PER_ACRE_INCH) / acres;
  assert.ok(Math.abs(grenache.inches - inches) < 1e-9);
});

test("water nitrogen lowers Plan left without changing the planned pounds, and boron joins the cap", () => {
  assert.ok(Math.abs((nitrogenLeftAfterWater(8.2, 6.1) ?? 0) - 2.1) < 1e-9);
  assert.equal(nitrogenLeftAfterWater(1, null), 1);
  assert.equal(nitrogenLeftAfterWater(null, 6), null);
  const doc = yard();
  const gallons = 4.5 * GAL_PER_ACRE_INCH;
  const gph = 3;
  doc.runs = [{ id: "r", valveId: "mid", date: "2026-06-01", time: "06:00", minutes: (gallons / gph) * 60, status: "ran", note: "" }];
  const testRow: WaterTest = {
    id: "w", date: "2026-06-01", sourceType: "well", sourceName: "Well", nitratePpm: 6, nitrateUnits: "NO3-N",
    boronPpm: 0.6, ecDsM: 1.4, chloridePpm: 180, bicarbonateMeq: 2.6, sodiumPpm: 50, sar: 2, method: "lab",
  };
  doc.waterTests = [testRow];
  const acres = theoryAcres(doc, "field");
  const credit = irrigationCredit(doc, "field", 2026, acres);
  assert.equal(credit.status, "credit");
  const parts = irrigationValveParts(doc, "field", 2026);
  assert.ok(Math.abs(parts.reduce((sum, part) => sum + part.lb, 0) - (credit.lb ?? 0)) < 1e-6);
  const lines = waterBoronLines(doc, "sy", theoryAcres(doc, "sy"), "2026-07-08", 366);
  assert.equal(lines.length, 1);
  const want = 0.6 * ((lines[0]!.gallons / GAL_PER_ACRE_INCH) / theoryAcres(doc, "sy")) * G_PER_PPM_ACRE_INCH;
  assert.ok(Math.abs(lines[0]!.gPerAc - want) < 1e-6);
  const view = capView({ doc, bottles: [], element: "B", scope: "sy", asOf: "2026-07-08", stage: "Set", pending: [] });
  assert.ok(Math.abs(view.usedG - lines[0]!.gPerAc) < 1e-6);
  assert.equal(view.lines.some((line) => line.water && line.product.includes("0.6 ppm")), true);
  const suit = waterSuitability(testRow);
  assert.equal(suit.summary, "Boron and salt to watch");
  assert.deepEqual(suit.chips, ["B", "EC", "Cl"]);
  assert.equal(suit.clearLine, "Na · SAR clear");
  assert.equal(suit.rows.find((row) => row.id === "EC")?.detail?.includes("1.0 dS/m"), true);
});
