import assert from "node:assert/strict";
import test from "node:test";
import { planEvidenceReports, planLabChips } from "../lab-analyzer/plan-chips.ts";
import type { LabReport } from "./plan-evidence.ts";

function report(partial: Partial<LabReport> & Pick<LabReport, "id" | "savedAt">): LabReport {
  return {
    fieldId: "f",
    scopeId: "v",
    kind: "soil",
    tissue: "",
    timing: "",
    date: "2026-06-01",
    lab: "Ward",
    method: "",
    depth: "",
    fileName: "",
    fileData: "",
    results: [],
    ...partial,
  };
}

test("each kept report can supply its own chip for the unfold", () => {
  const soil = report({
    id: "soil",
    kind: "soil",
    savedAt: "2026-11-28T09:00:00.000Z",
    season: 2026,
    results: [{ nutrient: "N", value: "0.6", unit: "ppm", rangeText: "1-2" }],
  });
  const bloom = report({
    id: "bloom",
    kind: "tissue",
    tissue: "petiole",
    timing: "bloom",
    savedAt: "2026-11-28T10:00:00.000Z",
    season: 2026,
    results: [{ nutrient: "N", value: "4.33", unit: "%", rangeText: "5-6" }],
  });
  const veraison = report({
    id: "veraison",
    kind: "tissue",
    tissue: "petiole",
    timing: "veraison",
    savedAt: "2026-11-28T11:00:00.000Z",
    season: 2026,
    results: [{ nutrient: "N", value: "2.81", unit: "%", rangeText: "0.8-1.2" }],
  });
  const ev = planEvidenceReports([soil, bloom, veraison], 2026);
  assert.equal(ev.soil?.id, "soil");
  assert.equal(ev.bloom?.id, "bloom");
  assert.equal(ev.veraison?.id, "veraison");
  const soilChip = planLabChips(soil).find(c => c.key === "N");
  const bloomChip = planLabChips(bloom).find(c => c.key === "N");
  const verChip = planLabChips(veraison).find(c => c.key === "N");
  assert.ok(soilChip?.label.includes("0.6"));
  assert.ok(bloomChip?.label.includes("4.33"));
  assert.ok(verChip?.label.includes("2.81"));
});
