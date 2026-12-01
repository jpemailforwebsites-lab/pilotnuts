import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

function read(path: string): string {
  return readFileSync(new URL(path, import.meta.url), "utf8");
}

test("petiole results open on the lab results screen, not the old review", () => {
  const plan = read("../../components/field/plan-screen.tsx");
  const results = read("../../components/field/lab-results.tsx");
  assert.match(results, /Lab results/);
  assert.match(plan, /page === "petiolereview"/);
  assert.match(plan, /LabResults/);
  assert.doesNotMatch(plan, /PetioleSampleReview/);
  assert.match(plan, /setPage\("petiolereview"\)/);
});
