import assert from "node:assert/strict";
import { test } from "node:test";
import { soilLine, bloomLine, veraisonLine } from "./plan-evidence-lines.ts";
import type { LabReport } from "../field/plan-evidence.ts";

function report(partial: Partial<LabReport> & Pick<LabReport, "id" | "kind" | "savedAt">): LabReport {
  return {
    fieldId: "f", scopeId: "v", tissue: partial.kind === "soil" ? "" : "petiole",
    timing: partial.kind === "soil" ? "" : "bloom", date: "2026-04-04",
    lab: "Lab", method: "", depth: "", fileName: "r.pdf", fileData: "",
    results: [], season: 2026, ...partial,
  };
}

test("Soil line uses the soil report, not the bloom petiole", () => {
  const bloom = report({
    id: "wp", kind: "tissue", timing: "bloom", savedAt: "2026-11-28T10:00:00.000Z",
    results: [{ nutrient: "N", value: "4.33", unit: "%", rangeText: "5–6" }],
  });
  const soil = report({
    id: "ward", kind: "soil", savedAt: "2026-11-28T12:00:00.000Z", date: "2026-11-11",
    results: [{ nutrient: "N", value: "0.9", unit: "ppm", rangeText: "20–50" }],
  });
  const line = soilLine([bloom, soil], 2026, "N");
  assert.equal(line.chip?.label, "0.9 ppm LOW");
  assert.notEqual(line.chip?.label, "4.33% LOW");
});

test("Petiole Bloom and Veraison stay on their own reports", () => {
  const bloom = report({
    id: "wp", kind: "tissue", timing: "bloom", savedAt: "2026-11-28T10:00:00.000Z",
    results: [{ nutrient: "N", value: "4.33", unit: "%", rangeText: "5–6" }],
  });
  const veraison = report({
    id: "ver", kind: "tissue", timing: "veraison", savedAt: "2026-11-28T11:00:00.000Z",
    results: [{ nutrient: "N", value: "3.08", unit: "%", rangeText: "2–3" }],
  });
  assert.equal(bloomLine([bloom, veraison], 2026, "N").chip?.label, "4.33% LOW");
  assert.equal(veraisonLine([bloom, veraison], 2026, "N").chip?.label, "3.08% HIGH");
});
