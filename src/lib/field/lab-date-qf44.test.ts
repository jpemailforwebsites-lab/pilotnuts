import assert from "node:assert/strict";
import test from "node:test";
import { parseLabDate, normalizeServerReportDate } from "./lab-date.ts";
import { saveReport, reportsFor, type LabReport } from "./plan-evidence.ts";

// Minimal localStorage shim so saveReport / reportsFor persist in node:test.
const store = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", {
  configurable: true,
  value: {
    getItem: (key: string) => (store.has(key) ? store.get(key)! : null),
    setItem: (key: string, value: string) => { store.set(key, String(value)); },
    removeItem: (key: string) => { store.delete(key); },
    clear: () => { store.clear(); },
    key: (index: number) => [...store.keys()][index] ?? null,
    get length() { return store.size; },
  },
});

function clearStore() {
  store.clear();
}

test("parseLabDate: MM/DD/YYYY becomes ISO", () => {
  assert.equal(parseLabDate("11/20/2026", "2026-11-27"), "2026-11-20");
});

test("parseLabDate: ISO and M/D/YYYY", () => {
  assert.equal(parseLabDate("2026-11-20", "2026-11-27"), "2026-11-20");
  assert.equal(parseLabDate("1/5/2026", "2026-11-27"), "2026-01-05");
});

test("parseLabDate: empty uses today", () => {
  assert.equal(parseLabDate("", "2026-11-27"), "2026-11-27");
  assert.equal(parseLabDate("   ", "2026-11-27"), "2026-11-27");
});

test("parseLabDate: unparsable or impossible is null", () => {
  assert.equal(parseLabDate("13/45/2026", "2026-11-27"), null);
  assert.equal(parseLabDate("abc", "2026-11-27"), null);
  assert.equal(parseLabDate("2/30/2026", "2026-11-27"), null);
});

test("normalizeServerReportDate: known formats become MM/DD/YYYY", () => {
  // Formats found in lab-read fixtures/tests and the server prompt ("as printed or in ISO form")
  assert.equal(normalizeServerReportDate("2026-10-15"), "10/15/2026");
  assert.equal(normalizeServerReportDate("10/12/2026"), "10/12/2026");
  assert.equal(normalizeServerReportDate("Nov 20, 2026"), "11/20/2026");
  assert.equal(normalizeServerReportDate("November 20, 2026"), "11/20/2026");
  assert.equal(normalizeServerReportDate("1/5/2026"), "01/05/2026");
  assert.equal(normalizeServerReportDate("unknown string"), "");
  assert.equal(normalizeServerReportDate(""), "");
});

test("end-to-end: parsed sample date is stored and orders correctly", () => {
  clearStore();
  const fieldId = "qa-field";
  const scopeId = "field";
  const today = "2026-11-27";

  function make(dateIso: string, id: string): LabReport {
    return {
      id,
      fieldId,
      scopeId,
      kind: "soil",
      tissue: "",
      timing: "",
      date: dateIso,
      lab: `QA Lab ${id}`,
      method: "",
      depth: "",
      fileName: "",
      fileData: "",
      results: [{ nutrient: "N", value: id, unit: "ppm" }],
      savedAt: new Date().toISOString(),
    };
  }

  const parsed = parseLabDate("11/20/2026", today);
  assert.equal(parsed, "2026-11-20");
  const saved = saveReport(make(parsed!, "r20"));
  assert.equal(saved.ok, true);

  saveReport(make("2026-11-18", "r18"));
  saveReport(make("2026-11-22", "r22"));

  const reports = reportsFor(fieldId, scopeId);
  const byDate = reports.slice().sort((a, b) => a.date.localeCompare(b.date));
  assert.equal(byDate[0]?.date, "2026-11-18");
  assert.equal(byDate[1]?.date, "2026-11-20");
  assert.equal(byDate[2]?.date, "2026-11-22");
  const mid = byDate.find((r) => r.id === "r20");
  assert.ok(mid);
  assert.equal(mid.date, "2026-11-20");
});
