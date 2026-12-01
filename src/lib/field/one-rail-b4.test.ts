import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import test from "node:test";
import { setStage, stageOf, suggestFor } from "./budget-stage.ts";
import { blankField } from "./doc.ts";
import { applyOp } from "./ops.ts";
import { GRAPE_RAIL, suggestStage, type RailPack } from "./rail.ts";
import { freshVarietal } from "./season.ts";
import type { FieldDoc, Op } from "./types.ts";
import type { GddReport } from "./weather.ts";

const D = "2026-05-01";

function step(doc: FieldDoc | null, op: Op): FieldDoc {
  const next = applyOp(doc, op);
  if (!next.ok) throw new Error(`${op.type}: ${next.reason}`);
  return next.doc;
}

function field(lat = 31.6): FieldDoc {
  const seed = blankField({
    id: "f", name: "North", rows: 1, vinesPerRow: 2, vineFt: 6, rowFt: 10, headlandFt: 12,
    lat, lon: -110.6, elevationFt: 4900, weatherZip: "85637", timezone: "America/Phoenix", property: "Home ranch", now: "2026-03-01T12:00:00.000Z",
  });
  let doc = step(null, { id: "create", fieldId: "f", type: "field.create", doc: seed, baseVersion: 0 });
  doc = step(doc, { id: "va", fieldId: "f", type: "varietal.create", baseVersion: 0, varietal: freshVarietal({ id: "rie", name: "Riesling", color: "#6e7f99" }), cells: [{ r: 1, v: 1, before: "" }] });
  doc = step(doc, { id: "vb", fieldId: "f", type: "varietal.create", baseVersion: 0, varietal: freshVarietal({ id: "pg", name: "Pinot Gris", color: "#7d9a78" }), cells: [{ r: 1, v: 2, before: "" }] });
  return doc;
}

const gdd = (plain: number, mode: GddReport["mode"] = "apr1") => ({ mode, plain } as GddReport);
const base = { stage: "Budbreak", stageSeason: 2026, season: 2026, cultivar: "Riesling", logs: [], gdd: null };

test("B4 a log ahead of the stage suggests it; a log behind suggests nothing", () => {
  assert.deepEqual(suggestStage(GRAPE_RAIL, { ...base, logs: [{ kind: "bloom", date: "2026-04-30" }] }), { stage: "Bloom", from: "log" });
  assert.deepEqual(suggestStage(GRAPE_RAIL, { ...base, logs: [{ kind: "harvest", date: "2026-09-01" }, { kind: "set", date: "2026-06-01" }] }), { stage: "Post", from: "log" });
  assert.equal(suggestStage(GRAPE_RAIL, { ...base, stage: "Set", logs: [{ kind: "bloom", date: "2026-04-30" }] }), null);
});

test("B4 GDD suggests only with a cited cultivar threshold, only when no log is ahead", () => {
  assert.deepEqual(suggestStage(GRAPE_RAIL, { ...base, gdd: 500 }), { stage: "Bloom", from: "gdd" });
  assert.equal(suggestStage(GRAPE_RAIL, { ...base, gdd: 100 }), null);
  assert.equal(suggestStage(GRAPE_RAIL, { ...base, cultivar: "Pinot Gris", gdd: 5000 }), null);
  assert.deepEqual(suggestStage(GRAPE_RAIL, { ...base, logs: [{ kind: "set", date: "2026-06-01" }], gdd: 2000 }), { stage: "Set", from: "log" });
});

test("B4 a past-season stage suggests the first stage (P4.7)", () => {
  assert.deepEqual(suggestStage(GRAPE_RAIL, { ...base, stage: "Post", stageSeason: 2025 }), { stage: "Dormant", from: "season" });
});

test("B4 a pheno log and GDD never change varietal.stage", () => {
  let doc = field();
  doc = step(doc, setStage(doc, "rie", "Budbreak", D, "2026-05-01T15:00:00.000Z") as Op);
  const before = JSON.stringify(doc.varietals);
  doc = step(doc, { id: "p", fieldId: "f", type: "pheno.upsert", baseVersion: 0, entry: { id: "bl", varietalId: "rie", kind: "bloom", date: "2026-04-30", note: "" } });
  assert.equal(JSON.stringify(doc.varietals), before);
  assert.deepEqual(suggestFor(doc, "rie", D, gdd(2000)), { stage: "Bloom", from: "log" });
  assert.equal(stageOf(doc, "rie"), "Budbreak");
  assert.equal(suggestFor(doc, "pg", D, gdd(2000)), null);
  assert.equal(suggestFor(doc, "rie", D, gdd(2000, "jan1"))?.from, "log");
  const quiet = field();
  assert.equal(suggestFor(quiet, "rie", D, gdd(500, "jan1")), null);
  assert.deepEqual(suggestFor(quiet, "rie", D, gdd(500)), { stage: "Bloom", from: "gdd" });
  assert.equal(stageOf(quiet, "rie"), "Dormant");
});

test("B4 a non-grape pack suggests from its own logs and thresholds", () => {
  const berry: RailPack = {
    id: "test-berry-suggest",
    stages: [{ name: "Rest", bbchFrom: 0, bbchTo: 9 }, { name: "Leaf", bbchFrom: 10, bbchTo: 59 }, { name: "Flower", bbchFrom: 60, bbchTo: 69 }, { name: "Fruit", bbchFrom: 70, bbchTo: 89 }],
    aliases: {},
    logOrder: ["leaf", "flower", "fruit"],
    logStages: { leaf: "Leaf", flower: "Flower", fruit: "Fruit" },
    gdd: { duke: { Leaf: 100, Flower: 300 } },
  };
  assert.deepEqual(suggestStage(berry, { stage: "Rest", stageSeason: 2026, season: 2026, cultivar: "Duke", logs: [{ kind: "fruit", date: D }], gdd: null }), { stage: "Fruit", from: "log" });
  assert.deepEqual(suggestStage(berry, { stage: "Rest", stageSeason: 2026, season: 2026, cultivar: "Duke", logs: [], gdd: 350 }), { stage: "Flower", from: "gdd" });
  assert.equal(suggestStage(berry, { stage: "Rest", stageSeason: 2026, season: 2026, cultivar: "Bluecrop", logs: [], gdd: 350 }), null);
});

test("B4 no page but Data may read a suggestion; Soil and Nutrient render no chip", () => {
  const dir = new URL("../../components/field/", import.meta.url);
  for (const name of readdirSync(dir)) {
    if (!/\.tsx?$/.test(name) || name === "data-landing.tsx") continue;
    const text = readFileSync(new URL(name, dir), "utf8");
    assert.equal(/\bsuggest(Stage|For)\b/.test(text), false, name);
  }
  assert.equal(/Looks like/.test(readFileSync(new URL("soil-screen.tsx", dir), "utf8")), false);
});
