import assert from "node:assert/strict";
import test from "node:test";
import { analyzeSample } from "../lab-analyzer/engine.ts";
import { reportToSheet } from "../lab-analyzer/from-report.ts";
import { foliarLeafLines, foliarLeafText, planLabChips } from "../lab-analyzer/plan-chips.ts";
import { normalizeLabRead, tissueUnit } from "./lab-read.ts";
import type { LabReport } from "./plan-evidence.ts";

function report(results: LabReport["results"]): LabReport {
  return {
    id: "r",
    fieldId: "f",
    scopeId: "v",
    kind: "tissue",
    tissue: "petiole",
    timing: "bloom",
    date: "2026-04-04",
    lab: "Lab",
    method: "",
    depth: "",
    fileName: "",
    fileData: "",
    results,
    savedAt: "2026-04-05T00:00:00.000Z",
  };
}

test("a tissue micro shows ppm and a macro shows %", () => {
  assert.equal(tissueUnit("Zn", "%"), "ppm");
  assert.equal(tissueUnit("Mn", ""), "ppm");
  assert.equal(tissueUnit("Fe", "ppm"), "ppm");
  assert.equal(tissueUnit("Cu", "%"), "ppm");
  assert.equal(tissueUnit("B", "%"), "ppm");
  assert.equal(tissueUnit("N", "ppm"), "%");
  assert.equal(tissueUnit("P", ""), "%");
  assert.equal(tissueUnit("K", "%"), "%");
  assert.equal(tissueUnit("Ca", "ppm"), "%");
  assert.equal(tissueUnit("Mg", ""), "%");
  assert.equal(tissueUnit("S", "ppm"), "%");
  assert.equal(tissueUnit("Na", "ppm"), "ppm");

  const read = normalizeLabRead({
    samples: [{
      label: "Petiole",
      nutrients: [
        { field: "N", value: "4.33", unit: "%", method: "" },
        { field: "Zn", value: "42", unit: "%", method: "" },
        { field: "Mn", value: "134", unit: "", method: "" },
      ],
    }],
  }, "tissue");
  const fields = read.samples[0]!.fields;
  assert.equal(fields.find((row) => row.nutrient === "N")?.unit, "%");
  assert.equal(fields.find((row) => row.nutrient === "Zn")?.unit, "ppm");
  assert.equal(fields.find((row) => row.nutrient === "Mn")?.unit, "ppm");

  const soil = normalizeLabRead({
    samples: [{ label: "Soil", nutrients: [{ field: "Zn", value: "0.16", unit: "ppm", method: "" }, { field: "Nitrate-N", value: "9", unit: "ppm", method: "" }] }],
  }, "soil");
  assert.equal(soil.samples[0]!.fields.find((row) => row.nutrient === "Zn")?.unit, "ppm");
  assert.equal(soil.samples[0]!.fields.find((row) => row.nutrient === "N")?.unit, "ppm");

  const saved = report([
    { nutrient: "N", value: "4.33", unit: "%", rangeText: "5–6" },
    { nutrient: "Mg", value: "0.51", unit: "%", rangeText: "0.3–1" },
    { nutrient: "Zn", value: "42", unit: "%", rangeText: "20–201" },
    { nutrient: "Mn", value: "134", unit: "%", rangeText: "50–301" },
  ]);
  const analysis = analyzeSample(reportToSheet(saved));
  assert.equal(analysis.allNutrients.find((row) => row.key === "N")?.unit, "%");
  assert.equal(analysis.allNutrients.find((row) => row.key === "Zn")?.unit, "ppm");
  assert.equal(analysis.allNutrients.find((row) => row.key === "Mn")?.unit, "ppm");
  const leaves = foliarLeafLines(saved);
  assert.equal(foliarLeafText(leaves.find((row) => row.key === "N")!), "4.33%");
  assert.equal(foliarLeafText(leaves.find((row) => row.key === "Zn")!), "42 ppm");
  assert.equal(foliarLeafText(leaves.find((row) => row.key === "Mn")!), "134 ppm");
  const chips = planLabChips(saved);
  assert.equal(chips.find((row) => row.key === "N")?.label, "4.33% LOW");
  assert.equal(chips.find((row) => row.key === "Zn")?.label, "42 ppm OK");
  assert.equal(chips.find((row) => row.key === "Mn")?.label, "134 ppm OK");
});
