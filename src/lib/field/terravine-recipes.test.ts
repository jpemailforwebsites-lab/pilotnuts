import assert from "node:assert/strict";
import test from "node:test";
import { recipeForStage, recipeLine, tissueAnalysisCard } from "./terravine-recipes.ts";

test("recipe picker follows the method windows", () => {
  assert.equal(recipeForStage("bloom"), "Settle");
  assert.equal(recipeForStage("fruit set"), "Settle");
  assert.equal(recipeForStage("veraison"), "Fortify");
  assert.equal(recipeForStage("budbreak"), "Vigor");
  assert.equal(recipeForStage("shoot"), "Vigor");
  assert.equal(recipeForStage("lag"), "Vigor");
  assert.equal(recipeForStage("post-harvest"), "Roost");
  assert.equal(recipeForStage(""), null);
  assert.equal(recipeLine("Settle", "bloom"), "Settle · Bloom");
});

test("bloom petiole card uses published questionable bands and does not invent a Cu or total-N band", () => {
  const card = tissueAnalysisCard({
    timing: "bloom",
    rows: [
      { nutrient: "N", value: "0.75", unit: "%" },
      { nutrient: "P", value: "0.122", unit: "%" },
      { nutrient: "K", value: "1.45", unit: "%" },
      { nutrient: "Cu", value: "66.75", unit: "ppm" },
    ],
  });
  assert.equal(card.recipe, "Settle");
  assert.equal(card.verdict, "Bloom petiole is mixed — P and K sit in the published questionable band.");
  assert.equal(card.watch, "Questionable tissue is a diagnostic, not a rate.");
  assert.deepEqual(card.findings.map((row) => [row.nutrient, row.tag]), [
    ["P", "Watch"],
    ["K", "Watch"],
    ["N", "No band"],
    ["Cu", "No band"],
  ]);
  assert.equal(card.findings[0]?.text, "Below the 0.15% bloom ideal");
  assert.equal(card.findings[1]?.text, "Below the 1.5% bloom ideal");
});
