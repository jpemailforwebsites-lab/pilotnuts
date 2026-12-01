import assert from "node:assert/strict";
import test from "node:test";
import { textureClass } from "./conditioning.ts";
import { conditioningPlan, textureFromLayers } from "./soil-unit.ts";

const base = {
  crop: "Cabernet",
  fizzPositive: null as boolean | null,
  ph: null as number | null,
  ec: null as number | null,
  slake: null as number | null,
  infiltrationMin: null as number | null,
  sodic: null as boolean | null,
  lowNutrients: [] as ("N" | "P" | "K" | "Fe")[],
};

test("JAR-FIX-C: USDA triangle names the 12 classes", () => {
  assert.equal(textureFromLayers(40, 40, 20), "Loam");
  assert.equal(textureFromLayers(100, 0, 0), "Sand");
  assert.equal(textureFromLayers(82, 12, 6), "Loamy sand");
  assert.equal(textureFromLayers(65, 20, 15), "Sandy loam");
  assert.equal(textureFromLayers(20, 65, 15), "Silt loam");
  assert.equal(textureFromLayers(5, 90, 5), "Silt");
  assert.equal(textureFromLayers(60, 15, 25), "Sandy clay loam");
  assert.equal(textureFromLayers(35, 35, 30), "Clay loam");
  assert.equal(textureFromLayers(10, 55, 35), "Silty clay loam");
  assert.equal(textureFromLayers(50, 10, 40), "Sandy clay");
  assert.equal(textureFromLayers(5, 50, 45), "Silty clay");
  assert.equal(textureFromLayers(20, 20, 60), "Clay");
  assert.equal(textureFromLayers(41, 41, 21), "Loam");
});

test("JAR-FIX-C: a 100% sand jar is Sand and fires the sand rule", () => {
  const name = textureFromLayers(100, 0, 0);
  assert.equal(textureClass(name), "sand");
  const plan = conditioningPlan({ ...base, texture: { name, source: "jar", date: "2026-11-02" } });
  assert.equal(plan.locked, false);
  if (plan.locked) return;
  assert.deepEqual(plan.broadcast.map((item) => item.id), ["compost", "mulch"]);
  assert.equal(plan.broadcast[0].because.startsWith("Sandy soil is like a colander"), true);
});
