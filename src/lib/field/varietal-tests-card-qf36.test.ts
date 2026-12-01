import assert from "node:assert/strict";
import test from "node:test";
import { blankField } from "./doc.ts";
import { saveReport, reportsFor, isPlanPetiole, __resetEvidenceCacheForTests, type LabReport } from "./plan-evidence.ts";
import { testChips } from "./plan-basis.ts";
import type { FieldDoc } from "./types.ts";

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

function makeReport(partial: Partial<LabReport> & { id: string; kind: "soil" | "tissue"; results: LabReport["results"] }): LabReport {
  return {
    fieldId: "qa-field",
    scopeId: "qa-var",
    tissue: "",
    date: "2026-05-15",
    lab: "QA Lab",
    method: "",
    depth: "",
    fileName: "",
    fileData: "",
    savedAt: "2026-11-26T10:00:00.000Z",
    ...partial,
  };
}

function fieldWithVarietal(): FieldDoc {
  const now = "2026-11-26T10:00:00.000Z";
  const doc = blankField({
    id: "qa-field",
    name: "QA Field",
    rows: 2,
    vinesPerRow: 2,
    vineFt: 6,
    rowFt: 10,
    headlandFt: 0,
    lat: 33.4,
    lon: -112.0,
    weatherZip: null,
    now,
  });
  doc.varietals = [{ id: "qa-var", name: "QA Var A", color: "#C9A227", targets: { brixLo: 22, brixHi: 24 } } as FieldDoc["varietals"][number]];
  return doc;
}

function cardOf(reports: LabReport[]) {
  const soils = reports.filter((r) => r.kind === "soil");
  const tissues = reports.filter(isPlanPetiole);
  return { soils, tissues, showAddPetiolePrompt: tissues.length === 0 };
}

function planHasPetiole(doc: FieldDoc, reports: LabReport[]): boolean {
  const chips = testChips(doc, "qa-var", 2026, { soilRetestYears: null, labReports: reports, today: "2026-11-26" });
  return chips.find((c) => c.id === "petiole")?.state === "done";
}

test("QF-36: two soil rows; petiole or blade hides the empty prompt; agrees with Plan", () => {
  const previous = globalThis.localStorage;
  memory();
  try {
    const doc = fieldWithVarietal();

    saveReport(makeReport({ id: "soil-1", kind: "soil", results: [{ nutrient: "N", value: "12", unit: "ppm" }], savedAt: "2026-11-26T09:00:00.000Z" }));
    saveReport(makeReport({ id: "soil-2", kind: "soil", results: [{ nutrient: "N", value: "18", unit: "ppm" }], savedAt: "2026-11-26T10:00:00.000Z" }));
    saveReport(makeReport({ id: "pet-1", kind: "tissue", tissue: "petiole", timing: "bloom", results: [{ nutrient: "N", value: "1.2", unit: "%" }], savedAt: "2026-11-26T11:00:00.000Z" }));

    let reports = reportsFor(doc.id, "qa-var");
    let card = cardOf(reports);
    assert.equal(card.soils.length, 2, "two soil rows");
    assert.equal(card.showAddPetiolePrompt, false, "petiole hides empty prompt");
    assert.equal(card.tissues.length, 1, "one petiole row");
    assert.equal(!card.showAddPetiolePrompt, planHasPetiole(doc, reports), "card equals Plan RP");

    localStorage.removeItem("fv.plan.evidence.v1");
    __resetEvidenceCacheForTests();
    saveReport(makeReport({ id: "soil-1b", kind: "soil", results: [{ nutrient: "N", value: "12", unit: "ppm" }], savedAt: "2026-11-26T09:00:00.000Z" }));
    saveReport(makeReport({ id: "soil-2b", kind: "soil", results: [{ nutrient: "N", value: "18", unit: "ppm" }], savedAt: "2026-11-26T10:00:00.000Z" }));
    saveReport(makeReport({ id: "blade-1", kind: "tissue", tissue: "blade", timing: "bloom", results: [{ nutrient: "N", value: "2.5", unit: "%" }], savedAt: "2026-11-26T11:00:00.000Z" }));

    reports = reportsFor(doc.id, "qa-var");
    card = cardOf(reports);
    assert.equal(card.soils.length, 2, "two soil rows with blade");
    assert.equal(card.showAddPetiolePrompt, false, "blade hides empty prompt");
    assert.equal(!card.showAddPetiolePrompt, planHasPetiole(doc, reports), "blade case equals Plan RP");

    localStorage.removeItem("fv.plan.evidence.v1");
    __resetEvidenceCacheForTests();
    saveReport(makeReport({ id: "soil-only", kind: "soil", results: [{ nutrient: "N", value: "12", unit: "ppm" }] }));
    reports = reportsFor(doc.id, "qa-var");
    card = cardOf(reports);
    assert.equal(card.showAddPetiolePrompt, true, "no tissue shows empty prompt");
    assert.equal(!card.showAddPetiolePrompt, planHasPetiole(doc, reports), "no-tissue equals Plan RP");
  } finally {
    Object.defineProperty(globalThis, "localStorage", { value: previous, configurable: true });
    __resetEvidenceCacheForTests();
  }
});
