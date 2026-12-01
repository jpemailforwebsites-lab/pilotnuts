import assert from "node:assert/strict";
import test from "node:test";
import { planStageMigration, setStage, stageOf } from "./budget-stage.ts";
import { blankField, normalizeDoc } from "./doc.ts";
import { applyOp } from "./ops.ts";
import { GRAPE_RAIL, MAX_STAGES, railForDoc, railIssue, railStageName, registerRail, stageIndex, stageNames, type RailPack } from "./rail.ts";
import { freshVarietal } from "./season.ts";
import type { FieldDoc, Op } from "./types.ts";

const NOW = "2026-04-02T15:00:00.000Z";
const TODAY = "2026-04-02";

function step(doc: FieldDoc | null, op: Op): FieldDoc {
  const next = applyOp(doc, op);
  if (!next.ok) throw new Error(`${op.type}: ${next.reason}`);
  return next.doc;
}

function field(): FieldDoc {
  const seed = blankField({
    id: "f", name: "North", rows: 2, vinesPerRow: 2, vineFt: 6, rowFt: 10, headlandFt: 12,
    lat: 31.6, lon: -110.6, elevationFt: 4900, weatherZip: "85637", timezone: "America/Phoenix",
    property: "Home ranch", now: "2026-03-01T12:00:00.000Z",
  });
  let doc = step(null, { id: "create", fieldId: "f", type: "field.create", doc: seed, baseVersion: 0 });
  doc = step(doc, { id: "va", fieldId: "f", type: "varietal.create", baseVersion: 0, varietal: freshVarietal({ id: "rie", name: "Riesling", color: "#6e7f99" }), cells: [{ r: 1, v: 1, before: "" }] });
  doc = step(doc, { id: "vb", fieldId: "f", type: "varietal.create", baseVersion: 0, varietal: freshVarietal({ id: "pg", name: "Pinot Gris", color: "#7d9a78" }), cells: [{ r: 1, v: 2, before: "" }] });
  return doc;
}

// A non-grape pack with a different stage list (hard rule 1): the engine must not care.
const BERRY: RailPack = {
  id: "test-berry",
  stages: [
    { name: "Rest", bbchFrom: 0, bbchTo: 9 },
    { name: "Leaf", bbchFrom: 10, bbchTo: 59 },
    { name: "Flower", bbchFrom: 60, bbchTo: 69 },
    { name: "Fruit", bbchFrom: 70, bbchTo: 89 },
  ],
  aliases: { Dormant: "Rest" },
};

test("B1 grape rail is the 6 stages; rail names come from the pack", () => {
  assert.deepEqual(stageNames(GRAPE_RAIL), ["Dormant", "Budbreak", "Bloom", "Set", "Veraison", "Post"]);
  assert.equal(railIssue(GRAPE_RAIL), null);
  assert.equal(railForDoc(field()).id, "grape");
});

test("B1 a non-grape pack with a different stage list registers and maps on its own list", () => {
  assert.equal(railIssue(BERRY), null);
  registerRail(BERRY);
  assert.deepEqual(stageNames(BERRY), ["Rest", "Leaf", "Flower", "Fruit"]);
  assert.equal(railStageName(BERRY, "Flower"), "Flower");
  assert.equal(railStageName(BERRY, "Dormant"), "Rest");
  assert.equal(railStageName(BERRY, "Bloom"), null);
  assert.equal(stageIndex(BERRY, "Fruit"), 3);
});

test("B1 a pack over 12 stages is rejected", () => {
  const stages = Array.from({ length: MAX_STAGES + 1 }, (_, i) => ({ name: `S${i}`, bbchFrom: i * 7, bbchTo: i * 7 + 6 }));
  assert.match(railIssue({ id: "big", stages, aliases: {} }) ?? "", /at most 12/);
  assert.throws(() => registerRail({ id: "big", stages, aliases: {} }), /at most 12/);
  assert.equal(railIssue({ id: "ok12", stages: stages.slice(0, 12), aliases: {} }), null);
});

test("B1 every old name maps per P8.1d", () => {
  const map: Record<string, string> = {
    Dormant: "Dormant", Budbreak: "Budbreak", Shoot: "Budbreak", Bloom: "Bloom", Set: "Set", Lag: "Set",
    Veraison: "Veraison", Harvest: "Veraison", Post: "Post",
    "Pre-bud": "Dormant", Flush: "Budbreak", Repair: "Veraison",
  };
  for (const [from, to] of Object.entries(map)) assert.equal(railStageName(GRAPE_RAIL, from), to, from);
  assert.equal(railStageName(GRAPE_RAIL, "Nope"), null);
});

test("B1 two varietals in one field hold different stages; unset reads as the first stage", () => {
  let doc = field();
  assert.equal(stageOf(doc, "rie"), "Dormant");
  doc = step(doc, setStage(doc, "rie", "Bloom", TODAY, NOW) as Op);
  doc = step(doc, setStage(doc, "pg", "Budbreak", TODAY, "2026-04-02T15:01:00.000Z") as Op);
  assert.equal(stageOf(doc, "rie"), "Bloom");
  assert.equal(stageOf(doc, "pg"), "Budbreak");
  assert.deepEqual(doc.varietals.find((v) => v.id === "rie")?.stage, { name: "Bloom", season: 2026, setAt: NOW, setBy: "user" });
  assert.equal(setStage(doc, "rie", "Flower", TODAY, NOW), null);
});

test("B1 offline op round-trip keeps the stage; stale copies never move it; unknown names are refused", () => {
  let doc = field();
  const op = JSON.parse(JSON.stringify(setStage(doc, "rie", "Set", TODAY, NOW))) as Op;
  doc = normalizeDoc(JSON.parse(JSON.stringify(step(doc, op))) as FieldDoc);
  assert.equal(stageOf(doc, "rie"), "Set");
  const plain = { ...doc.varietals.find((v) => v.id === "rie")! };
  delete plain.stage;
  doc = step(doc, { id: "edit", fieldId: "f", type: "varietal.patch", baseVersion: 0, varietal: { ...plain, notes: "Hill" } });
  assert.equal(stageOf(doc, "rie"), "Set");
  doc = step(doc, { id: "old", fieldId: "f", type: "varietal.patch", baseVersion: 0, varietal: { ...plain, stage: { name: "Dormant", season: 2026, setAt: "2026-01-01T00:00:00.000Z", setBy: "user" } } });
  assert.equal(stageOf(doc, "rie"), "Set");
  const bad = applyOp(doc, { id: "bad", fieldId: "f", type: "varietal.patch", baseVersion: 0, varietal: { ...plain, stage: { name: "Flower", season: 2026, setAt: "2027-01-01T00:00:00.000Z", setBy: "user" } } });
  assert.equal(bad.ok, false);
  doc = step(doc, { id: "lag", fieldId: "f", type: "varietal.patch", baseVersion: 0, varietal: { ...plain, stage: { name: "Lag", season: 2026, setAt: "2027-01-01T00:00:00.000Z", setBy: "user" } } });
  assert.equal(doc.varietals.find((v) => v.id === "rie")?.stage?.name, "Set");
});

test("B1 migration copies one value to every unset varietal, never overwrites, and re-runs as a no-op", () => {
  let doc = field();
  doc = step(doc, setStage(doc, "pg", "Bloom", TODAY, NOW) as Op);
  const ops = planStageMigration(doc, { foliar: "Shoot", soil: "Repair" }, TODAY, NOW);
  assert.equal(ops.length, 1);
  for (const op of ops) doc = step(doc, op);
  assert.deepEqual(doc.varietals.find((v) => v.id === "rie")?.stage, { name: "Budbreak", season: 2026, setAt: NOW, setBy: "migration" });
  assert.equal(stageOf(doc, "pg"), "Bloom");
  assert.deepEqual(planStageMigration(doc, { foliar: "Shoot" }, TODAY, NOW), []);
  const soilOnly = planStageMigration(field(), { soil: "Repair" }, TODAY, NOW);
  assert.deepEqual(soilOnly.map((op) => op.type === "varietal.patch" && op.varietal.stage?.name), ["Veraison", "Veraison"]);
  assert.deepEqual(planStageMigration(field(), { soil: "Nope" }, TODAY, NOW), []);
  assert.deepEqual(planStageMigration(field(), undefined, TODAY, NOW), []);
});
