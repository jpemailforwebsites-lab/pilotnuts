import assert from "node:assert/strict";
import test from "node:test";
import { blankField } from "./doc.ts";
import { saveReport, type LabReport } from "./plan-evidence.ts";
import { seasonTable } from "./season-plan.ts";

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
  Object.defineProperty(globalThis, "window", {
    value: { localStorage, dispatchEvent: () => true },
    configurable: true,
  });
}

function report(extra: Partial<LabReport> & Pick<LabReport, "id" | "kind" | "results">): LabReport {
  return {
    fieldId: "f",
    scopeId: "field",
    tissue: "",
    date: "2026-03-01",
    lab: "Lab",
    method: "",
    depth: "",
    fileName: "",
    fileData: "",
    savedAt: "2026-03-01T00:00:00.000Z",
    ...extra,
  };
}

test("Plan seasonTable: K 229 HIGH with 4 t/ac and a fine petiole is less than 24", () => {
  memory();
  const doc = blankField({
    id: "f", name: "Block", rows: 1, vinesPerRow: 1, vineFt: 6, rowFt: 10, headlandFt: 0,
    lat: 33.4, lon: -112, weatherZip: "85001", now: "2026-11-08T12:00:00.000Z",
  });
  doc.acresOverride = 1;
  doc.lastYield = { "2026": { tons: 4, savedAt: "2026-01-01T00:00:00.000Z" } };
  saveReport(report({
    id: "soil-k",
    kind: "soil",
    method: "Ammonium acetate",
    results: [{ nutrient: "K", value: "229", unit: "ppm", method: "Ammonium acetate" }],
  }));
  saveReport(report({
    id: "pet-k",
    kind: "tissue",
    tissue: "petiole",
    timing: "bloom",
    date: "2026-05-20",
    method: "",
    results: [{ nutrient: "K", value: "1.8", unit: "%" }],
  }));
  const row = seasonTable(doc, "field", 2026).find((item) => item.nutrient === "K")!;
  assert.equal(row.plan.lbPerAc, 0);
  assert.ok((row.plannedLb ?? 24) < 24);
  assert.equal(row.plan.source, "test");
  assert.equal(row.plan.basis, "Soil says high · ×0");
  assert.doesNotMatch(row.plan.sentence, /fine reading/i);
});
