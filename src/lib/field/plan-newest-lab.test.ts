import assert from "node:assert/strict";
import test from "node:test";
import { planChipReport, planLabChips, planEvidenceReports } from "../lab-analyzer/plan-chips.ts";
import { __resetEvidenceCacheForTests, saveReport, type LabReport } from "./plan-evidence.ts";
import { classesFromReports, planFact } from "./season-plan.ts";

function report(partial: Partial<LabReport> & Pick<LabReport, "id" | "savedAt">): LabReport {
  return {
    fieldId: "f",
    scopeId: "v",
    kind: "tissue",
    tissue: "petiole",
    timing: "bloom",
    date: "2018-04-04",
    lab: "Waypoint",
    method: "",
    depth: "",
    fileName: "wp.pdf",
    fileData: "",
    results: [],
    ...partial,
  };
}

test("newest added lab wins chips even when its sample date is older", () => {
  __resetEvidenceCacheForTests();
  const old = report({
    id: "old",
    savedAt: "2026-01-01T00:00:00.000Z",
    date: "2026-06-01",
    season: 2026,
    results: [{ nutrient: "N", value: "2.7", unit: "%", rangeText: "0.9–1.3" }],
  });
  const fresh = report({
    id: "fresh",
    savedAt: "2026-11-28T12:00:00.000Z",
    date: "2018-04-04",
    season: 2026,
    results: [{ nutrient: "N", value: "4.33", unit: "%", rangeText: "5–6" }],
  });
  const picked = planChipReport([old, fresh], 2026);
  assert.equal(picked?.id, "fresh");
  const chips = planLabChips(fresh);
  assert.equal(chips.find((c) => c.key === "N")?.label, "4.33% LOW");
  assert.equal(chips.find((c) => c.key === "N")?.status, "LOW");
});

test("newest lab status drives the budget level", () => {
  __resetEvidenceCacheForTests();
  const fresh = report({
    id: "fresh",
    savedAt: "2026-11-28T12:00:00.000Z",
    date: "2018-04-04",
    season: 2026,
    results: [
      { nutrient: "N", value: "4.33", unit: "%", rangeText: "5–6" },
      { nutrient: "P", value: "0.24", unit: "%", rangeText: "0.35–0.75" },
      { nutrient: "B", value: "72", unit: "ppm", rangeText: "20–76" },
    ],
  });
  const levels = classesFromReports([fresh], 2026, null);
  assert.equal(levels.find((r) => r.nutrient === "N")?.level, "Low");
  assert.equal(levels.find((r) => r.nutrient === "P")?.level, "Low");
  assert.equal(levels.find((r) => r.nutrient === "B")?.level, "Fine");
});

test("a later save replaces an older report as the evidence", () => {
  __resetEvidenceCacheForTests();
  saveReport(report({
    id: "old",
    savedAt: "2026-01-01T00:00:00.000Z",
    date: "2026-06-01",
    season: 2026,
    results: [{ nutrient: "N", value: "2.7", unit: "%" }],
  }));
  saveReport(report({
    id: "fresh",
    savedAt: "2026-11-28T12:00:00.000Z",
    date: "2018-04-04",
    season: 2026,
    results: [{ nutrient: "N", value: "4.33", unit: "%", rangeText: "5–6" }],
  }));
  const picked = planChipReport(
    [
      report({ id: "old", savedAt: "2026-01-01T00:00:00.000Z", season: 2026, results: [{ nutrient: "N", value: "2.7", unit: "%" }] }),
      report({ id: "fresh", savedAt: "2026-11-28T12:00:00.000Z", season: 2026, results: [{ nutrient: "N", value: "4.33", unit: "%", rangeText: "5–6" }] }),
    ],
    2026,
  );
  assert.equal(picked?.id, "fresh");
});

test("newer soil beats an older tissue for chips and the N level", () => {
  __resetEvidenceCacheForTests();
  const tissue = report({
    id: "wp",
    kind: "tissue",
    savedAt: "2026-11-28T10:00:00.000Z",
    date: "2018-04-04",
    season: 2026,
    results: [{ nutrient: "N", value: "4.33", unit: "%", rangeText: "5–6" }],
  });
  const soil = report({
    id: "ward",
    kind: "soil",
    tissue: "",
    timing: "",
    savedAt: "2026-11-28T12:00:00.000Z",
    date: "2026-11-11",
    season: 2026,
    results: [{ nutrient: "N", value: "8", unit: "ppm", rangeText: "20–50" }],
  });
  assert.equal(planChipReport([tissue, soil], 2026)?.id, "ward");
  assert.equal(planLabChips(soil).find((c) => c.key === "N")?.status, "LOW");
  const levels = classesFromReports([tissue, soil], 2026, null);
  assert.equal(levels.find((row) => row.nutrient === "N")?.level, "Low");
  assert.equal(levels.find((row) => row.nutrient === "N")?.from, "tissue");
  assert.equal(levels.filter((row) => row.nutrient === "N").length, 1);
});

test("a low lab N plans 20 lb/ac and a high lab plans none", () => {
  const low = planFact({ nutrient: "N", crop: "wine", own: null, level: "Low", from: "tissue", yieldTons: 3, yieldLabel: "3 t/ac", yieldKnown: true });
  assert.equal(low.lbPerAc, 20);
  assert.equal(low.source, "test");
  assert.equal(low.basis, "Petiole says Low · 20 lb/ac");
  const soilLow = planFact({ nutrient: "N", crop: "wine", own: null, level: "Low", from: "soil", yieldTons: 3, yieldLabel: "3 t/ac", yieldKnown: true });
  assert.equal(soilLow.lbPerAc, 20);
  assert.equal(soilLow.basis, "Soil says Low · 20 lb/ac");
  const high = planFact({ nutrient: "N", crop: "wine", own: null, level: "High", from: "tissue", yieldTons: 3, yieldLabel: "3 t/ac", yieldKnown: true });
  assert.equal(high.lbPerAc, 0);
  assert.equal(high.basis, "Petiole says High · no N planned");
  const removed = planFact({ nutrient: "N", crop: "wine", own: null, level: "Low", from: "tissue", yieldTons: 8, yieldLabel: "8 t/ac", yieldKnown: true });
  assert.equal(removed.lbPerAc, 20);
  assert.equal(removed.basis, "Petiole says Low · 20 lb/ac");
  const bare = planFact({ nutrient: "N", crop: "wine", own: null, level: null, from: null, yieldTons: 3, yieldLabel: "start", yieldKnown: false });
  assert.equal(bare.lbPerAc, 10);
  assert.equal(bare.basis, "Crop says · starter 10 lb/ac");
});

test("newest of each kind is kept; a newer soil does not wipe a bloom petiole", () => {
  const bloom = report({
    id: "bloom",
    kind: "tissue",
    timing: "bloom",
    savedAt: "2026-11-28T10:00:00.000Z",
    season: 2026,
    results: [{ nutrient: "N", value: "4.33", unit: "%", rangeText: "5–6" }],
  });
  const soil = report({
    id: "soil",
    kind: "soil",
    tissue: "",
    timing: "",
    savedAt: "2026-11-28T12:00:00.000Z",
    season: 2026,
    results: [{ nutrient: "N", value: "8", unit: "ppm", rangeText: "20–50" }],
  });
  const evidence = planEvidenceReports([bloom, soil], 2026);
  assert.equal(evidence.bloom?.id, "bloom");
  assert.equal(evidence.soil?.id, "soil");
  assert.equal(evidence.veraison, null);
  assert.equal(planChipReport([bloom, soil], 2026)?.id, "soil");
  const levels = classesFromReports([bloom, soil], 2026, null);
  assert.equal(levels.find((r) => r.nutrient === "N")?.from, "tissue");
  assert.equal(levels.find((r) => r.nutrient === "N")?.level, "Low");
});

test("soil LOW N without printed range still plans 20 via analyzer", () => {
  const soil = report({
    id: "ward",
    kind: "soil",
    tissue: "",
    timing: "",
    savedAt: "2026-11-28T12:00:00.000Z",
    season: 2026,
    results: [{ nutrient: "N", value: "8", unit: "ppm" }],
  });
  const levels = classesFromReports([soil], 2026, null);
  assert.equal(levels.find((r) => r.nutrient === "N")?.level, "Fine");
  assert.equal(levels.find((r) => r.nutrient === "N")?.from, "soil");
  const fact = planFact({ nutrient: "N", crop: "wine", own: null, level: "Low", from: "soil", yieldTons: 3, yieldLabel: "3 t/ac", yieldKnown: true });
  assert.equal(fact.lbPerAc, 20);
});

test("veraison HIGH does not wipe a prior soil or bloom LOW for the budget", () => {
  const soil = report({
    id: "ward",
    kind: "soil",
    tissue: "",
    timing: "",
    savedAt: "2026-11-28T10:00:00.000Z",
    season: 2026,
    results: [{ nutrient: "N", value: "8", unit: "ppm", rangeText: "20–50" }],
  });
  const bloom = report({
    id: "bloom",
    kind: "tissue",
    timing: "bloom",
    savedAt: "2026-11-28T11:00:00.000Z",
    season: 2026,
    results: [{ nutrient: "N", value: "4.33", unit: "%", rangeText: "5–6" }],
  });
  const veraison = report({
    id: "vera",
    kind: "tissue",
    timing: "veraison",
    savedAt: "2026-11-28T12:00:00.000Z",
    season: 2026,
    results: [{ nutrient: "N", value: "2.5", unit: "%", rangeText: "0.8–1.2" }],
  });
  const levels = classesFromReports([soil, bloom, veraison], 2026, null);
  assert.equal(levels.find((r) => r.nutrient === "N")?.level, "Low");
  assert.equal(levels.find((r) => r.nutrient === "N")?.from, "tissue");
  assert.equal(planChipReport([soil, bloom, veraison], 2026)?.id, "vera");
});

test("soil becomes the chip source when it is the newest evidence", () => {
  const bloom = report({
    id: "bloom",
    kind: "tissue",
    timing: "bloom",
    savedAt: "2026-11-28T10:00:00.000Z",
    season: 2026,
    results: [{ nutrient: "N", value: "4.33", unit: "%", rangeText: "5–6" }],
  });
  const soil = report({
    id: "ward",
    kind: "soil",
    tissue: "",
    timing: "",
    savedAt: "2026-11-28T12:00:00.000Z",
    season: 2026,
    results: [{ nutrient: "N", value: "0.9", unit: "ppm", rangeText: "20–50" }, { nutrient: "P", value: "5.4", unit: "ppm", rangeText: "4–10" }],
  });
  assert.equal(planChipReport([bloom, soil], 2026)?.id, "ward");
  assert.equal(planLabChips(soil).find((c) => c.key === "N")?.label, "0.9 ppm LOW");
  assert.equal(planLabChips(soil).find((c) => c.key === "P")?.label, "5.4 ppm OK");
});
