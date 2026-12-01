import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { blankField } from "./doc.ts";
import { freshVarietal } from "./season.ts";
import { DEFAULT_WATER, type FieldDoc } from "./types.ts";
import { kcForVarietal } from "./water.ts";
import { cropShare, cropShareFace, shadeKc, youngCellShare, youngStandardKc, type KcDay } from "./water-kc.ts";

const NOW = "2026-06-15T15:00:00.000Z";

function field(rowFt = 8): FieldDoc {
  const doc = blankField({
    id: "f",
    name: "Block",
    rows: 2,
    vinesPerRow: 2,
    vineFt: 5,
    rowFt,
    headlandFt: 0,
    lat: 34,
    lon: -112,
    weatherZip: null,
    now: NOW,
  });
  doc.weatherPoint = { kind: "azmet", id: "az47" };
  doc.varietals = [freshVarietal({ id: "cab", name: "Cabernet", color: "#7d9a78" })];
  doc.varietals[0].yearPlanted = 2014;
  doc.varietals[0].trellisKind = "vsp";
  doc.varietals[0].stage = { name: "Bloom", season: 2026, setAt: NOW, setBy: "user" };
  return doc;
}

function bud(doc: FieldDoc, date = "2026-06-01") {
  doc.phenology = [{ id: "b", varietalId: "cab", kind: "budbreak", date, note: "" }];
}

/** One station day whose unmodified °F degree-days × 5/9 equal 1750. */
function day1750(): KcDay[] {
  return [{ date: "2026-06-01", tmaxF: 3300, tminF: 3100, source: "azmet" }];
}

test("VSP 8 ft at x = 1750 gives 0.64", () => {
  const doc = field(8);
  bud(doc);
  const share = cropShare(doc, "cab", "2026-06-02", day1750());
  const expected = 0.65 / (1 + Math.exp(-1225 / 301));
  assert.ok(Math.abs((share.x ?? 0) - 1750) < 1e-9);
  assert.ok(Math.abs((share.kc ?? 0) - expected) < 1e-9);
  assert.equal(share.kc?.toFixed(2), "0.64");
  assert.equal(cropShareFace(share), "0.64 · VSP · 8 ft rows");
  assert.equal(share.basis, "curve");
  assert.equal(share.state, "ok");
});

test("VSP 7.6 ft has no curve and VSP 7.9 ft uses the 8 ft curve", () => {
  const wide = field(7.6);
  bud(wide);
  const miss = cropShare(wide, "cab", "2026-06-02", day1750());
  assert.equal(miss.state, "measureShade");
  assert.equal(miss.kc, null);
  const near = field(7.9);
  bud(near);
  const share = cropShare(near, "cab", "2026-06-02", day1750());
  assert.equal(share.spacingFt, 8);
  assert.equal(share.kc?.toFixed(2), "0.64");
});

test("a shade of 40% gives 0.673", () => {
  assert.equal(shadeKc(40), 0.673);
  const doc = field();
  bud(doc);
  doc.varietals[0].shadeReadings = [{ date: "2026-06-12", pct: 40 }];
  const share = cropShare(doc, "cab", "2026-06-15", []);
  assert.equal(share.kc, 0.673);
  assert.equal(share.basis, "shade");
  assert.equal(cropShareFace(share), "0.67 · shade Jun 12");
});

test("no budbreak entry gives logBudbreak with kc null", () => {
  const share = cropShare(field(), "cab", "2026-06-15", day1750());
  assert.equal(share.state, "logBudbreak");
  assert.equal(share.kc, null);
  assert.equal(cropShareFace(share), "Log budbreak");
});

test("post holds the harvest-date value", () => {
  const doc = field();
  bud(doc, "2026-06-01");
  doc.phenology.push({ id: "h", varietalId: "cab", kind: "harvest", date: "2026-06-02", note: "" });
  doc.varietals[0].stage = { name: "Post", season: 2026, setAt: NOW, setBy: "user" };
  const days: KcDay[] = [
    { date: "2026-06-01", tmaxF: 3300, tminF: 3100, source: "azmet" },
    { date: "2026-06-03", tmaxF: 3300, tminF: 3100, source: "azmet" },
  ];
  const held = cropShare(doc, "cab", "2026-06-10", days);
  const atHarvest = cropShare({ ...doc, varietals: [{ ...doc.varietals[0], stage: { name: "Bloom", season: 2026, setAt: NOW, setBy: "user" } }] }, "cab", "2026-06-02", days);
  assert.equal(held.kc, atHarvest.kc);
  assert.equal(held.kc?.toFixed(2), "0.64");
  assert.match(held.label, /does not drop after harvest/);
  const later = cropShare({ ...doc, varietals: [{ ...doc.varietals[0], stage: { name: "Bloom", season: 2026, setAt: NOW, setBy: "user" } }] }, "cab", "2026-06-10", days);
  assert.notEqual(later.kc?.toFixed(2), held.kc?.toFixed(2));
});

test("young season 1 at bloom gives 0.35 even on VSP 8 ft", () => {
  const doc = field(8);
  bud(doc);
  doc.varietals[0].yearPlanted = 2026;
  doc.varietals[0].ageClass = { cls: "baby1", from: 2026 };
  doc.varietals[0].stage = { name: "Bloom", season: 2026, setAt: NOW, setBy: "user" };
  const share = cropShare(doc, "cab", "2026-06-02", day1750());
  assert.equal(share.kc, 0.35);
  assert.equal(share.basis, "young");
  assert.equal(cropShareFace(share), "0.35 · young vines");
  assert.equal(youngCellShare("Bloom", null).kc, 0.35);
  assert.equal(youngStandardKc("Veraison"), 0.35);
  assert.equal(youngStandardKc("Budbreak"), 0.3);
  assert.equal(youngStandardKc("Harvest"), 0.3);
});

test("advancing a stage does not move the heat clock, and heat never writes a stage", () => {
  const doc = field();
  bud(doc);
  const bloom = cropShare(doc, "cab", "2026-06-02", day1750());
  const stepped = cropShare(
    { ...doc, varietals: [{ ...doc.varietals[0], stage: { name: "Veraison", season: 2026, setAt: NOW, setBy: "user" } }] },
    "cab",
    "2026-06-02",
    day1750(),
  );
  assert.equal(stepped.x, bloom.x);
  assert.equal(stepped.kc, bloom.kc);
  const src = readFileSync(new URL("./water-kc.ts", import.meta.url), "utf8");
  assert.equal(src.includes("setStage"), false);
  assert.equal(src.includes("varietal.patch"), false);
  assert.equal(src.includes(".stage ="), false);
  assert.equal(src.includes("stageForMonth"), false);
});

test("an old crop tag still uses the grape curve", () => {
  const prefs = { ...DEFAULT_WATER };
  assert.equal(kcForVarietal(prefs, "2026-07-15", { kc: {} }), 0.75);
  const doc = field();
  bud(doc);
  const plain = cropShare(doc, "cab", "2026-06-02", day1750());
  doc.varietals[0].cropId = "blueberry";
  const tagged = cropShare(doc, "cab", "2026-06-02", day1750());
  assert.equal(tagged.kc, plain.kc);
  assert.equal(tagged.basis, plain.basis);
  assert.notEqual(tagged.kc, null);
});
