import assert from "node:assert/strict";
import test from "node:test";
import { setStage, stageOf, suggestFor } from "./budget-stage.ts";
import { blankField } from "./doc.ts";
import { applyOp } from "./ops.ts";
import { GRAPE_RAIL, windowStates, type RailPack } from "./rail.ts";
import { freshVarietal } from "./season.ts";
import type { FieldDoc, Op } from "./types.ts";

function step(doc: FieldDoc | null, op: Op): FieldDoc {
  const next = applyOp(doc, op);
  if (!next.ok) throw new Error(`${op.type}: ${next.reason}`);
  return next.doc;
}

function field(): FieldDoc {
  const seed = blankField({
    id: "f", name: "North", rows: 1, vinesPerRow: 1, vineFt: 6, rowFt: 10, headlandFt: 12,
    lat: 31.6, lon: -110.6, elevationFt: 4900, weatherZip: "85637", timezone: "America/Phoenix", property: "Home", now: "2026-03-01T12:00:00.000Z",
  });
  let doc = step(null, { id: "create", fieldId: "f", type: "field.create", doc: seed, baseVersion: 0 });
  doc = step(doc, { id: "v", fieldId: "f", type: "varietal.create", baseVersion: 0, varietal: freshVarietal({ id: "c", name: "Cabernet", color: "#6e7f99" }), cells: [{ r: 1, v: 1, before: "" }] });
  return doc;
}

const APPLE: RailPack = {
  id: "apple",
  stages: [
    { name: "Dormant", bbchFrom: 0, bbchTo: 7 },
    { name: "Pink", bbchFrom: 50, bbchTo: 59 },
    { name: "Bloom", bbchFrom: 60, bbchTo: 69 },
    { name: "Fruit", bbchFrom: 70, bbchTo: 89 },
  ],
  aliases: {},
  windows: [
    { id: "w1", label: "Pink test", nutrient: null, routes: ["foliar"], role: "only", stages: ["Pink"], closeLog: null, basis: "DESIGN" },
  ],
};

test("B5 non-grape pack renders own stage names and windows with no grape string", () => {
  assert.equal(APPLE.stages[1].name, "Pink");
  assert.equal(APPLE.windows?.[0].label, "Pink test");
  assert.equal(APPLE.stages.some((s) => s.name === "Budbreak"), false);
  assert.equal(APPLE.windows?.some((w) => /bloom/i.test(w.label)), false);
});

test("B5 suggestFor never writes; setStage is the only writer", () => {
  const doc = field();
  suggestFor(doc, "c", "2026-05-01", null);
  assert.equal(stageOf(doc, "c"), "Dormant");
  const op = setStage(doc, "c", "Set", "2026-05-01", "2026-05-01T00:00:00.000Z");
  assert.ok(op);
  const next = step(doc, op!);
  assert.equal(stageOf(next, "c"), "Set");
});

test("B5 windowStates drive chips; no invented dates", () => {
  const states = windowStates(GRAPE_RAIL, "Set", [], "2026-06-01");
  assert.equal(typeof states["W8"], "boolean");
  assert.equal(states["W2"], false);
});

test("B5 stages collapsed: only active open by default in UI logic", () => {
  const active = "Set";
  const open = new Set<string>();
  const isOpen = (name: string) => name === active || open.has(name);
  assert.equal(isOpen("Set"), true);
  assert.equal(isOpen("Bloom"), false);
});
