import assert from "node:assert/strict";
import test from "node:test";
import { blankField } from "./doc.ts";
import { freshVarietal } from "./season.ts";
import { testHistory, type TestHistoryCard } from "./test-history.ts";
import type { LabReport } from "./plan-evidence.ts";
import type { FieldDoc } from "./types.ts";

const NOW = "2026-11-09T18:00:00.000Z";

function field(): FieldDoc {
  const doc = blankField({
    id: "f", name: "Block", rows: 1, vinesPerRow: 1, vineFt: 6, rowFt: 10, headlandFt: 0,
    lat: null, lon: null, weatherZip: null, now: NOW,
  });
  doc.varietals = [freshVarietal({ id: "cab", name: "Cabernet", color: "#6e7f99" })];
  return doc;
}

function report(patch: Partial<LabReport> & Pick<LabReport, "id" | "results">): LabReport {
  return {
    fieldId: "f",
    scopeId: "cab",
    kind: "soil",
    tissue: "",
    timing: "",
    date: "2026-03-04",
    lab: "Valley lab",
    method: "Lab",
    depth: "0-6 in",
    fileName: "",
    fileData: "",
    savedAt: "2026-03-04",
    ...patch,
  };
}

function card(cards: TestHistoryCard[], id = "cab"): TestHistoryCard {
  const found = cards.find((item) => item.id === id);
  assert.ok(found, id);
  return found;
}

test("a report without season still buckets by seasonOf(date)", () => {
  const doc = field();
  const noSeason = report({
    id: "no-season",
    date: "2025-04-01",
    results: [{ nutrient: "P", value: "10", unit: "ppm" }],
  });
  const cards = testHistory(doc, "cab", 2026, { reports: [noSeason] });
  const soil = card(cards).rows.find((row) => row.kind === "soil");
  assert.ok(soil);
  const phosphorus = soil.elements.find((item) => item.code === "P")!;
  // 2025 is cells[1] when viewing 2026
  assert.equal(phosphorus.cells[0], "—");
  assert.equal(phosphorus.cells[1], "10 ppm");
  assert.equal(phosphorus.cells[2], "—");
});

test("a report with season: 2026 and an off-year date buckets under 2026", () => {
  const doc = field();
  const withSeason = report({
    id: "with-season",
    date: "2024-12-01",
    season: 2026,
    results: [{ nutrient: "K", value: "100", unit: "ppm" }],
  });
  const cards = testHistory(doc, "cab", 2026, { reports: [withSeason] });
  const soil = card(cards).rows.find((row) => row.kind === "soil")!;
  const potassium = soil.elements.find((item) => item.code === "K")!;
  assert.equal(potassium.cells[0], "100 ppm");
  assert.equal(potassium.cells[1], "—");
  assert.equal(potassium.cells[2], "—");
});

test("timing and tissue stay optional on a tissue report", () => {
  const doc = field();
  const optional = report({
    id: "optional",
    kind: "tissue",
    tissue: "",
    timing: "",
    date: "2026-06-01",
    results: [{ nutrient: "N", value: "0.8", unit: "%" }],
  });
  const cards = testHistory(doc, "cab", 2026, { reports: [optional] });
  // Empty tissue is not treated as a petiole row (existing rule). Does not throw.
  assert.equal(cards[0]!.rows.find((row) => row.kind === "petiole"), undefined);
  // A tissue report with explicit tissue still works
  const withTissue = report({
    id: "with-tissue",
    kind: "tissue",
    tissue: "petiole",
    timing: "",
    date: "2026-06-01",
    results: [{ nutrient: "N", value: "0.8", unit: "%" }],
  });
  const again = testHistory(doc, "cab", 2026, { reports: [withTissue] });
  const petiole = card(again).rows.find((row) => row.kind === "petiole");
  assert.ok(petiole);
  assert.equal(petiole.text, "N 0.8 %");
});
