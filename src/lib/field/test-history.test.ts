import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { blankField } from "./doc.ts";
import { freshVarietal } from "./season.ts";
import { NO_TESTS, testHistory, type TestHistoryCard } from "./test-history.ts";
import type { LabReport } from "./plan-evidence.ts";
import type { JarDraft } from "./plan-evidence.ts";
import type { FieldDoc, VigorRecord } from "./types.ts";

const NOW = "2026-11-09T18:00:00.000Z";

function field(): FieldDoc {
  const doc = blankField({
    id: "f", name: "Block", rows: 1, vinesPerRow: 1, vineFt: 6, rowFt: 10, headlandFt: 0,
    lat: null, lon: null, weatherZip: null, now: NOW,
  });
  doc.varietals = [
    freshVarietal({ id: "cab", name: "Cabernet", color: "#6e7f99" }),
    freshVarietal({ id: "syrah", name: "Petite Syrah", color: "#8d6d78" }),
  ];
  return doc;
}

function vigor(varietalId: string, date: string, word: VigorRecord["vigor"]): VigorRecord {
  return {
    id: `vigor-${varietalId}-${date}`,
    varietalId,
    season: 2026,
    date,
    read: "bloom",
    vigor: word,
    tips: null,
    laterals: null,
    canopy: null,
    photos: [],
    note: "",
    savedAt: date,
  };
}

function report(patch: Partial<LabReport> & Pick<LabReport, "id" | "results">): LabReport {
  return {
    fieldId: "f",
    scopeId: "cab",
    kind: "tissue",
    tissue: "petiole",
    timing: "bloom",
    date: "2026-06-12",
    lab: "Valley lab",
    method: "Lab",
    depth: "Petiole",
    fileName: "",
    fileData: "",
    savedAt: "2026-06-12",
    ...patch,
  };
}

function jar(patch: Partial<JarDraft> = {}): JarDraft {
  return {
    fieldId: "f",
    scopeId: "cab",
    unit: "cm",
    sand: "1",
    silt: "1",
    clay: "1",
    note: "",
    started: "2025-08-01",
    clear: true,
    status: "saved",
    texture: "loam",
    savedAt: "2025-08-01",
    ...patch,
  };
}

function card(cards: TestHistoryCard[], id = "cab"): TestHistoryCard {
  const found = cards.find((item) => item.id === id);
  assert.ok(found, id);
  return found;
}

test("a bloom petiole shows the value and timing, not a band word", () => {
  const doc = field();
  const cards = testHistory(doc, "cab", 2026, {
    reports: [report({ id: "pet", results: [{ nutrient: "N", value: "0.9", unit: "%" }] })],
  });
  const row = card(cards).rows.find((item) => item.kind === "petiole");
  assert.ok(row);
  assert.equal(row.label, "Petiole says");
  assert.equal(row.text, "N 0.9 %");
  assert.equal(row.sub, "Bloom · Jun 2026");
  assert.equal(row.trend, null);
  assert.equal(card(cards).line, "Petiole says N 0.9 % · 1 test");
  assert.equal(NO_TESTS, "No tests yet");
  for (const word of ["low", "enough", "high", "balanced"]) assert.equal(row.text.includes(word), false, word);
});

test("a vigorous read and a jar texture use the stored words", () => {
  const doc = field();
  doc.vigor = [vigor("cab", "2026-06-02", "vigorous")];
  const cards = testHistory(doc, "cab", 2026, { jars: [jar()] });
  const crop = card(cards).rows.find((item) => item.kind === "crop");
  const texture = card(cards).rows.find((item) => item.kind === "jar");
  assert.equal(crop?.label, "Crop says");
  assert.equal(crop?.text, "vigorous");
  assert.equal(crop?.sub, "Vigor · Jun 2026");
  assert.equal(crop?.trend, null);
  assert.equal(texture?.text, "loam");
  assert.equal(texture?.sub, "Texture · 2025");
  assert.equal(card(cards).line, "Crop says vigorous · 2 tests");
});

test("a varietal with no tests is empty, and whole field lists each varietal", () => {
  const doc = field();
  doc.vigor = [vigor("cab", "2026-06-02", "vigorous")];
  const one = testHistory(doc, "syrah", 2026);
  assert.equal(one.length, 1);
  assert.equal(one[0]!.empty, true);
  assert.equal(one[0]!.line, null);
  assert.equal(one[0]!.rows.length, 0);
  const all = testHistory(doc, "field", 2026);
  assert.deepEqual(all.map((item) => item.name), ["Cabernet", "Petite Syrah"]);
  assert.equal(card(all, "syrah").empty, true);
  assert.equal(card(all).line, "Crop says vigorous · 1 test");
});

test("a stored lab category is shown, and a number is not turned into one", () => {
  const doc = field();
  const low = { nutrient: "K", value: "120", unit: "ppm", category: "low" } as LabReport["results"][number];
  const cards = testHistory(doc, "cab", 2026, {
    reports: [
      report({
        id: "soil-k",
        kind: "soil",
        tissue: "",
        timing: "",
        date: "2026-03-04",
        method: "Lab",
        depth: "0-6 in",
        results: [low],
      }),
      report({
        id: "soil-p",
        kind: "soil",
        tissue: "",
        timing: "",
        date: "2026-03-01",
        method: "Lab",
        depth: "0-6 in",
        results: [{ nutrient: "P", value: "25", unit: "ppm" }],
      }),
    ],
  });
  const row = card(cards).rows.find((item) => item.kind === "soil")!;
  assert.equal(row.text, "potassium low");
  assert.equal(row.sub, "Lab · Mar 2026");
  const potassium = row.elements.find((item) => item.code === "K")!;
  const phosphorus = row.elements.find((item) => item.code === "P")!;
  assert.equal(potassium.cells[0], "low");
  assert.equal(phosphorus.cells[0], "25 ppm");
  assert.equal(phosphorus.cells[0].includes("low"), false);
  assert.deepEqual(row.seasons, [2026, 2025, 2024]);
  assert.equal(row.method?.lab, "Valley lab");
  assert.equal(row.method?.method, "Lab");
  assert.equal(row.method?.depth, "0-6 in");
  assert.equal(row.method?.date, "Mar 4, 2026");
});

test("a trend is only the same element and unit, twice or more", () => {
  const doc = field();
  const cards = testHistory(doc, "cab", 2026, {
    reports: [
      report({ id: "a", date: "2025-06-01", timing: "bloom", results: [{ nutrient: "N", value: "0.7", unit: "%" }] }),
      report({ id: "b", date: "2026-06-12", timing: "bloom", results: [{ nutrient: "N", value: "0.9", unit: "%" }, { nutrient: "K", value: "400", unit: "ppm" }] }),
    ],
  });
  const row = card(cards).rows.find((item) => item.kind === "petiole")!;
  assert.deepEqual(row.trend, [0.7, 0.9]);
  const nitrogen = row.elements.find((item) => item.code === "N")!;
  assert.equal(nitrogen.cells[0], "0.9 %");
  assert.equal(nitrogen.cells[1], "0.7 %");
  assert.equal(nitrogen.cells[2], "—");
});

test("later seasons stay out, and a field test is not copied onto every varietal", () => {
  const doc = field();
  const reports = [report({ id: "later", date: "2027-06-01", scopeId: "field", results: [{ nutrient: "N", value: "1.2", unit: "%" }] })];
  assert.equal(testHistory(doc, "cab", 2026, { reports })[0]!.empty, true);
  const all = testHistory(doc, "field", 2027, { reports });
  assert.equal(all[0]!.name, "Whole field");
  assert.equal(card(all).empty, true);
  assert.equal(all[0]!.line, "Petiole says N 1.2 % · 1 test");
  const waiting = testHistory(doc, "cab", 2026, { jars: [jar({ status: "waiting", texture: "sand" })] });
  assert.equal(waiting[0]!.empty, true);
});

test("history source does not add a threshold or a sample band", () => {
  const src = readFileSync(new URL("./test-history.ts", import.meta.url), "utf8");
  for (const banned of ["categoryOf", "SOIL_CONFIG", "overviewFlag", "enough", "balanced", "Very Low", "Very High"]) {
    assert.equal(src.includes(banned), false, banned);
  }
});
