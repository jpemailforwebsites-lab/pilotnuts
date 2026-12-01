import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { soilFact, testChips } from "./plan-basis.ts";
import { allReports, deleteReport, saveJarDraft, saveReport, type JarDraft, type LabReport } from "./plan-evidence.ts";
import { testHistory } from "./test-history.ts";
import { blankField } from "./doc.ts";
import { freshVarietal } from "./season.ts";
import type { FieldDoc, VigorRecord, WaterTest } from "./types.ts";

const KEY = "fv.plan.evidence.v1";

function memory() {
  const store = new Map<string, string>();
  const localStorage = {
    getItem: (key: string) => (store.has(key) ? store.get(key)! : null),
    setItem: (key: string, value: string) => { store.set(key, String(value)); },
    removeItem: (key: string) => { store.delete(key); },
    clear: () => { store.clear(); },
    key: (index: number) => [...store.keys()][index] ?? null,
    get length() { return store.size; },
  };
  Object.defineProperty(globalThis, "localStorage", { value: localStorage, configurable: true });
  const types: string[] = [];
  Object.defineProperty(globalThis, "window", {
    value: {
      localStorage,
      dispatchEvent: (event: Event) => {
        types.push(event.type);
        return true;
      },
    },
    configurable: true,
  });
  return types;
}

function field(): FieldDoc {
  const doc = blankField({
    id: "f",
    name: "Block",
    rows: 1,
    vinesPerRow: 1,
    vineFt: 6,
    rowFt: 10,
    headlandFt: 0,
    lat: null,
    lon: null,
    weatherZip: null,
    now: "2026-11-09T18:00:00.000Z",
  });
  doc.varietals = [freshVarietal({ id: "cab", name: "Cabernet", color: "#6e7f99" })];
  return doc;
}

function report(patch: Partial<LabReport> & Pick<LabReport, "id" | "kind">): LabReport {
  return {
    fieldId: "f",
    scopeId: "cab",
    tissue: "",
    date: "2026-03-04",
    lab: "Valley lab",
    method: "Lab",
    depth: "0-6 in",
    fileName: "valley.pdf",
    fileData: "data:application/pdf,abc",
    results: [{ nutrient: "K", value: "120", unit: "ppm" }],
    savedAt: "2026-03-04",
    ...patch,
  };
}

function jar(): JarDraft {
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
  };
}

function vigor(): VigorRecord {
  return {
    id: "vig",
    varietalId: "cab",
    season: 2026,
    date: "2026-06-02",
    read: "bloom",
    vigor: "vigorous",
    tips: null,
    laterals: null,
    canopy: null,
    photos: [],
    note: "",
    savedAt: "2026-06-02",
  };
}

function water(): WaterTest {
  return { id: "w1", date: "2026-05-01", sourceType: "well", sourceName: "Well", nitratePpm: 4, nitrateUnits: "NO3-N" };
}

test("delete removes one lab report, drops the count by one, and leaves the others", () => {
  memory();
  const doc = field();
  doc.vigor = [vigor()];
  doc.soils = [{ id: "log-soil", date: "2026-02-01", kind: "soil", varietalId: "cab", lab: "Home", note: "" }];
  doc.waterTests = [water()];
  const soil = report({ id: "soil-1", kind: "soil", date: "2026-03-04" });
  const petiole = report({ id: "pet-1", kind: "tissue", tissue: "petiole", timing: "bloom", date: "2026-05-20", depth: "Petiole" });
  const other = report({ id: "other-1", fieldId: "other", kind: "soil" });
  saveReport(soil);
  saveReport(petiole);
  saveReport(other);
  saveJarDraft(jar());
  const held = {
    soils: JSON.stringify(doc.soils),
    vigor: JSON.stringify(doc.vigor),
    water: JSON.stringify(doc.waterTests),
  };
  const before = testHistory(doc, "cab", 2026, { reports: allReports().filter((row) => row.fieldId === "f"), jars: [jar()] });
  assert.equal(deleteReport("soil-1"), true);
  const left = allReports();
  assert.deepEqual(left.map((row) => row.id).sort(), ["other-1", "pet-1"]);
  const after = testHistory(doc, "cab", 2026, { reports: left.filter((row) => row.fieldId === "f"), jars: [jar()] });
  assert.equal(after[0]!.count, before[0]!.count - 1);
  assert.equal(after[0]!.rows.find((row) => row.kind === "petiole")?.label, "Petiole says");
  assert.equal(after[0]!.rows.find((row) => row.kind === "crop")?.text, "vigorous");
  assert.equal(after[0]!.rows.find((row) => row.kind === "jar")?.text, "loam");
  assert.ok(after[0]!.rows.some((row) => row.kind === "soil"));
  assert.equal(JSON.stringify(doc.soils), held.soils);
  assert.equal(JSON.stringify(doc.vigor), held.vigor);
  assert.equal(JSON.stringify(doc.waterTests), held.water);
  const backup = JSON.parse(localStorage.getItem(KEY) || "null") as { reports: LabReport[]; jars: JarDraft[] };
  assert.equal(backup.reports.some((row) => row.id === "soil-1"), false);
  assert.equal(backup.reports.some((row) => row.id === "pet-1"), true);
  assert.equal(backup.jars.length, 1);
  assert.equal(backup.jars[0]!.texture, "loam");
});

test("cancel keeps the lab report, and a missing id deletes nothing", () => {
  memory();
  saveReport(report({ id: "keep", kind: "tissue", tissue: "blade", date: "2026-07-01" }));
  const before = localStorage.getItem(KEY);
  assert.equal(deleteReport("missing"), false);
  assert.equal(localStorage.getItem(KEY), before);
  assert.equal(allReports()[0]!.id, "keep");
  const page = readFileSync(new URL("../../components/field/plan-screen.tsx", import.meta.url), "utf8");
  const start = page.indexOf("Delete this lab report?");
  const ask = page.slice(start, start + 420);
  assert.match(ask, /Delete this lab report\?/);
  assert.match(ask, /setAsk\(false\)\}>Cancel/);
  assert.doesNotMatch(ask.slice(0, ask.indexOf(">Cancel")), /onDeleted/);
  assert.match(ask, /onDeleted\(report\)/);
  assert.match(page, /deleteReport\(report\.id\)/);
  assert.match(page, /\$\{reportTitle\(report\)\} deleted/);
  assert.match(page, /if \(!report\) \{[\s\S]*<p>—<\/p>/);
});

test("a deleted lab report is no longer a plan source, and a missing year reads —", () => {
  memory();
  const doc = field();
  saveReport(report({
    id: "old-k",
    kind: "soil",
    date: "2025-03-01",
    results: [{ nutrient: "K", value: "80", unit: "ppm" }],
  }));
  saveReport(report({ id: "new-k", kind: "soil", date: "2026-03-04" }));
  const both = allReports();
  const seen = testHistory(doc, "cab", 2026, { reports: both });
  const cells = seen[0]!.rows.find((row) => row.kind === "soil")!.elements.find((item) => item.code === "K")!.cells;
  assert.equal(cells[0], "120 ppm");
  assert.notEqual(cells[1], "—");
  assert.equal(deleteReport("new-k"), true);
  const left = allReports();
  const next = testHistory(doc, "cab", 2026, { reports: left });
  const again = next[0]!.rows.find((row) => row.kind === "soil")!.elements.find((item) => item.code === "K")!.cells;
  assert.equal(again[0], "—");
  assert.equal(again[1], cells[1]);
  const settings = { soilRetestYears: null, labReports: left };
  const fact = soilFact(doc, "cab", 2026, settings);
  assert.equal(fact.present, true);
  assert.equal(deleteReport("old-k"), true);
  const gone = soilFact(doc, "cab", 2026, { soilRetestYears: null, labReports: [] });
  assert.equal(gone.present, false);
  assert.equal(gone.texture, null);
  assert.equal(testChips(doc, "cab", 2026, { soilRetestYears: null, labReports: [] }).find((chip) => chip.id === "soil")?.sub, "no report");
  assert.equal(localStorage.getItem(KEY)?.includes("old-k"), false);
  assert.equal(localStorage.getItem(KEY)?.includes("new-k"), false);
});
