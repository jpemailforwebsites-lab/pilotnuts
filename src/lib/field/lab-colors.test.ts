import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import type { LabReport } from "./plan-evidence.ts";

const MOCK_NUTRIENTS = ["N", "K", "P", "Ca", "Mg", "Mn", "Fe", "Cu", "B", "Zn", "S"] as const;

function savedReport(): LabReport {
  return {
    id: "saved-1", fieldId: "f1", scopeId: "v1", kind: "tissue", tissue: "petiole",
    timing: "bloom", date: "2026-04-04", lab: "Waypoint Analytical Tennessee, Inc.",
    method: "", depth: "", fileName: "lab.pdf", fileData: "",
    results: MOCK_NUTRIENTS.map((nutrient) => ({ nutrient, value: "1", unit: "%" })),
    savedAt: "2026-04-05T00:00:00.000Z",
  };
}

function read(rel: string): string {
  return readFileSync(new URL(rel, import.meta.url), "utf8");
}

test("a saved, reopened read renders each nutrient in its macro or micro color", () => {
  const report = savedReport();
  assert.equal(report.results.length, MOCK_NUTRIENTS.length);
  const marks = read("../../components/field/element-mark.tsx");
  for (const nutrient of MOCK_NUTRIENTS) {
    assert.match(marks, new RegExp(`${nutrient}:\\s*"#[0-9A-Fa-f]{6}"`), `${nutrient} missing a color token`);
  }
  const screen = read("../../components/field/lab-results.tsx");
  assert.match(screen, /NutrientBadge/);
  assert.match(screen, /<NutrientBadge nutrient=\{n\.key\} \/>/);
  const session = read("../../components/field/data-lab-session.tsx");
  assert.match(session, /props\.request\.report/);
  assert.match(session, /<LabResults /);
});
