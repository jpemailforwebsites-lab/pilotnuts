import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

function read(path: string): string {
  return readFileSync(new URL(path, import.meta.url), "utf8");
}

test("soil sample review opens the lab results screen and keeps the soil result line", () => {
  const plan = read("../../components/field/plan-screen.tsx");
  assert.match(plan, /page === "soilreview"/);
  assert.match(plan, /LabResults/);
  assert.doesNotMatch(plan, /SoilSampleReview/);
  assert.match(plan, /setPage\("soilreview"\)/);
  assert.match(plan, /soilResultText\(\{ nutrient: row\.nutrient, value: row\.value, unit: row\.unit, method: soilResultMethod\(shownMethod, row\.method\), missingUnit: true \}\)/);
});
