import type { LabReport } from "@/lib/field/plan-evidence";
import { tissueUnit } from "../field/lab-read.ts";
import { canonNutrientKey } from "./keys.ts";
import type { LabSheet } from "./engine.ts";

export function reportToSheet(report: LabReport): LabSheet {
  const values: LabSheet["values"] = {};
  for (const r of report.results ?? []) {
    const key = canonNutrientKey(r.nutrient);
    if (!key) continue;
    const num = parseFloat(r.value);
    if (Number.isFinite(num)) {
      values[key] = {
        value: num,
        unit: report.kind === "tissue" ? tissueUnit(key, r.unit || "") : (r.unit || "ppm"),
        ...(r.rangeText ? { rangeText: r.rangeText } : {}),
        ...(r.method ? { method: r.method } : {}),
      };
    }
  }
  return {
    id: report.id,
    name: report.lab || "Sample",
    lab: report.lab || "Lab",
    type: report.kind === "tissue" ? "petiole" : "soil",
    date: report.date,
    stage: report.timing || (report.tissue === "petiole" ? "Petiole" : "Soil"),
    variety: "",
    sampleNum: report.sampleId,
    file: report.fileName,
    values,
    pH: values.pH?.value ?? values.PH?.value ?? null,
  };
}
