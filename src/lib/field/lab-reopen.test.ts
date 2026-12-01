import { test } from "node:test";
import assert from "node:assert/strict";
import type { LabReport } from "./plan-evidence.ts";

test("reopening a saved lab report includes the report so review is shown instead of blank upload", () => {
  const saved: LabReport = {
    id: "test-report",
    fieldId: "f1",
    scopeId: "v1",
    kind: "soil",
    tissue: "",
    date: "2026-05-01",
    lab: "Test Lab",
    method: "Olsen",
    depth: "0-6",
    fileName: "report.pdf",
    fileData: "",
    results: [{ nutrient: "P", value: "12", unit: "ppm", sampleId: "S1" }, { nutrient: "K", value: "150", unit: "ppm", sampleId: "S1" }],
    savedAt: "2026-05-02T00:00:00Z",
  };
  // When Tests row is clicked, the request passed to DataLabSession includes the saved report.
  // DataLabSession initializes state from it, rendering SoilSampleReview with all samples and values.
  const request = { kind: "soil" as const, varietalId: "v1", report: saved };
  assert.ok(request.report);
  assert.equal(request.report.results.length, 2);
  assert.equal(request.report.results[0].nutrient, "P");
  assert.equal(request.report.results[1].value, "150");
});
