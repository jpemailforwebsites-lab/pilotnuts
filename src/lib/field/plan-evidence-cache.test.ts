import assert from "node:assert/strict";
import test from "node:test";
import { allReports, reportsFor, saveReport, __resetEvidenceCacheForTests } from "./plan-evidence.ts";
import type { LabReport } from "./plan-evidence.ts";

function memory() {
  const store = new Map<string, string>();
  Object.defineProperty(globalThis, "localStorage", {
    value: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => store.set(k, v),
      removeItem: (k: string) => store.delete(k),
    },
    configurable: true,
  });
  __resetEvidenceCacheForTests();
}

function report(id: string, nutrient: string, value: string): LabReport {
  return {
    id,
    fieldId: "f",
    scopeId: "field",
    kind: "soil",
    tissue: "",
    date: "2026-05-01",
    lab: "Lab",
    method: "Ammonium acetate",
    depth: "",
    fileName: "",
    fileData: "",
    results: [{ nutrient, value, unit: "ppm" }],
    savedAt: "2026-11-21T00:00:00.000Z",
  };
}

test("evidence cache returns identical reportsFor results and invalidates on write", () => {
  const previous = globalThis.localStorage;
  memory();
  try {
    saveReport(report("a", "K", "15"));
    const first = reportsFor("f", "field");
    const second = reportsFor("f", "field");
    assert.deepEqual(first, second);
    assert.equal(first[0]?.results[0]?.value, "15");

    saveReport(report("b", "P", "8"));
    const after = reportsFor("f", "field");
    assert.equal(after.length, 2);
    assert.notDeepEqual(after, first);

    const all1 = allReports();
    const all2 = allReports();
    assert.deepEqual(all1, all2);
  } finally {
    Object.defineProperty(globalThis, "localStorage", { value: previous, configurable: true });
    __resetEvidenceCacheForTests();
  }
});
