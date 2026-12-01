import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { blankField } from "./doc.ts";
import { acreFigures, formatMass, seasonAcreLines } from "./nutrient-ledger.ts";
import { saveReport, type LabReport } from "./plan-evidence.ts";
import { freshVarietal } from "./season.ts";
import {
  classesFromReports,
  formatPlanShown,
  formatScopeTotal,
  formatShownNumber,
  planFact,
  planYieldLine,
  missingYields,
  saveSeasonYieldEntry,
  scopeSummary,
  seasonRunsNote,
  seasonTable,
  seasonYieldEntry,
  WSU_REMOVAL_LB_PER_US_TON,
  yieldAskLabel,
  type PlanLevel,
} from "./season-plan.ts";
import type { Nutrient } from "./budget.ts";
import type { FieldDoc, HarvestRecord, LaborEntry } from "./types.ts";

const YIELD = { yieldTons: 3, yieldLabel: "3 t/ac · your starting point" };

function fact(nutrient: Nutrient, level: PlanLevel | null = null, from: "tissue" | "soil" | null = null, own: number | null = null) {
  return planFact({ nutrient, crop: "wine", own, level, from, ...YIELD });
}

function report(partial: Partial<LabReport> & Pick<LabReport, "kind" | "results">): LabReport {
  return {
    id: "r",
    fieldId: "f",
    scopeId: "field",
    tissue: "",
    timing: "bloom",
    date: "2026-05-04",
    lab: "Lab",
    method: "",
    depth: "",
    fileName: "",
    fileData: "",
    savedAt: "2026-05-04T00:00:00.000Z",
    ...partial,
  };
}

test("missing yield shows no yield-based amounts and no default number (QF-6)", () => {
  const doc = blankField({ id: "f", name: "Block", rows: 1, vinesPerRow: 1, vineFt: 6, rowFt: 10, headlandFt: 0, lat: 33.4, lon: -112, weatherZip: "85001", now: "2026-11-08T12:00:00.000Z" });
  doc.acresOverride = 1.82;
  const rows = seasonTable(doc, "field", 2026);
  const by = (nutrient: Nutrient) => rows.find((row) => row.nutrient === nutrient)!;
  assert.equal(by("N").plan.source, "estimate");
  assert.equal(by("N").plan.basis, "Crop says · starter 10 lb/ac");
  assert.equal(by("N").plan.yieldTons, null);
  assert.equal(by("N").plan.yieldLabel, "not saved");
  for (const nutrient of ["P", "K", "Mg", "Ca", "S", "Zn", "B", "Mn", "Fe", "Cu"] as const) {
    assert.equal(by(nutrient).plan.yieldTons, null, nutrient);
    assert.notEqual(by(nutrient).plan.yieldLabel, "3 t/ac · your starting point", nutrient);
  }
  assert.equal(by("K").plan.equation, null);
  const foliar = seasonAcreLines(doc, "foliar", "field", 2026);
  assert.equal(foliar.every((row) => row.planned == null), true);
});

test("own target beats a test, and a test beats the crop estimate", () => {
  const own = fact("K", "Low", "tissue", 25);
  assert.equal(own.lbPerAc, 25);
  assert.equal(own.source, "own");
  assert.equal(own.basis, "Your target");
  assert.equal(own.level, null);
  const lowK = fact("K", "Low", "tissue");
  assert.equal(lowK.lbPerAc, 100);
  assert.equal(lowK.source, "test");
  assert.equal(lowK.level, "Low");
  assert.equal(lowK.basis, "Petiole says Low · 100 lb/ac");
  const soilK = fact("K", "Low", "soil");
  assert.equal(soilK.lbPerAc, 18);
  assert.equal(soilK.confirmPetiole, true);
  assert.equal(soilK.level, "Low");
  assert.match(soilK.basis, /confirm with a petiole/);
  const highP = fact("P", "High", "tissue");
  assert.equal(highP.lbPerAc, 0);
  assert.equal(highP.source, "test");
  const fineN = fact("N", "Fine", "tissue");
  assert.ok(fineN.lbPerAc != null && Math.abs(fineN.lbPerAc - 8.4) < 1e-9);
  assert.equal(fineN.source, "test");
  const highN = fact("N", "High", "tissue");
  assert.equal(highN.lbPerAc, 0);
  assert.equal(highN.basis, "Petiole says High · no N planned");
  assert.equal(formatPlanShown(highN.lbPerAc, "N"), "0");
  assert.equal(fact("P", "High", "tissue").basis, "Petiole says high");
  assert.equal(fact("N", "High", "soil").basis, "Soil says high");
  const lowN = fact("N", "Low", "tissue");
  assert.equal(lowN.lbPerAc, 20);
  assert.equal(lowN.source, "test");
  assert.equal(lowN.basis, "Petiole says Low · 20 lb/ac");
  const lowMg = fact("Mg", "Low", "tissue");
  assert.equal(lowMg.lbPerAc, 0);
  assert.equal(lowMg.basis, "No sourced rate");
  assert.equal(lowMg.source, "estimate");
  assert.equal(lowMg.level, "Low");
  const lowB = fact("B", "Low", "tissue");
  assert.equal(lowB.lbPerAc, 1);
  assert.equal(formatPlanShown(lowB.lbPerAc, "B"), "16");
  const lowZn = fact("Zn", "Low", "tissue");
  assert.equal(lowZn.lbPerAc, 4.5);
  assert.equal(lowZn.level, "Low");
  assert.equal(lowZn.basis, "Petiole says Low · neutral Zn 4.5 lb/ac");
  const lowMn = fact("Mn", "Low", "tissue");
  assert.equal(lowMn.lbPerAc, 2.5);
  assert.match(lowMn.basis, /manganese sulfate 2\.5 lb\/100 gal/);
  assert.match(lowMn.sentence, /number of sprays is not sourced/);
  const soilZn = fact("Zn", "Low", "soil");
  assert.equal(soilZn.lbPerAc, 4.5);
  assert.equal(soilZn.unit, "lb/ac");
  assert.equal(soilZn.basis, "Soil says Low · neutral Zn 4.5 lb/ac");
  assert.notEqual(soilZn.basis, "Skip");
  const soilMn = fact("Mn", "Low", "soil");
  assert.equal(soilMn.lbPerAc, 2.5);
  assert.equal(soilMn.unit, "lb/100 gal");
  assert.match(soilMn.basis, /^Soil says Low/);
  assert.equal(fact("Mn", "Low", "tissue").unit, "lb/100 gal");
  assert.equal(fact("Fe", "Low", "soil").basis, "No sourced rate");
  assert.equal(fact("B", "Low", "soil").basis, "No sourced rate");
});

test("formatPlanShown uses one decimal from 1 and two significant digits below", () => {
  assert.equal(formatPlanShown(10, "N"), "10");
  assert.equal(formatPlanShown(18, "K"), "18");
  assert.equal(formatPlanShown(1.8, "P"), "1.8");
  assert.equal(formatPlanShown(0.6, "Mg"), "0.6");
  assert.equal(formatPlanShown(18.2, "N"), "18.2");
  assert.equal(formatPlanShown(28.94, "N"), "28.9");
  assert.equal(formatPlanShown(0.756456, "P"), "0.76");
  assert.equal(formatShownNumber(0.653544), "0.65");
  assert.equal(formatShownNumber(0.602282), "0.6");
  assert.equal(formatShownNumber(0.12), "0.12");
  assert.equal(formatPlanShown(0, "Zn"), "0");
  assert.equal(formatPlanShown(0.04375, "Zn"), "0.044");
  assert.equal(formatPlanShown(null, "K"), "—");
  assert.equal(formatMass(1.8, "lb"), "1.8");
  assert.equal(formatMass(18, "lb"), "18");
  assert.equal(formatMass(0.6, "lb"), "0.6");
});

test("only published classifiers assign a class, and soil tests stay unclassified", () => {
  const rows = classesFromReports([
    report({ kind: "tissue", results: [{ nutrient: "K", value: "0.8", unit: "%" }] }),
    report({ kind: "tissue", results: [{ nutrient: "P", value: "0.4", unit: "%" }] }),
    report({ kind: "tissue", results: [{ nutrient: "K", value: "1.2", unit: "%" }], date: "2026-05-01" }),
    report({ kind: "tissue", timing: "", results: [{ nutrient: "Zn", value: "10", unit: "ppm" }] }),
    report({ kind: "tissue", timing: "veraison", results: [{ nutrient: "B", value: "10", unit: "ppm" }] }),
    report({ kind: "tissue", results: [{ nutrient: "Zn", value: "10", unit: "ppm" }] }),
    report({ kind: "tissue", results: [{ nutrient: "N", value: "2500", unit: "ppm" }] }),
    report({ kind: "tissue", results: [{ nutrient: "Fe", value: "40", unit: "ppm" }] }),
    report({ kind: "tissue", results: [{ nutrient: "Ca", value: "1", unit: "%" }] }),
    report({ kind: "soil", timing: "", results: [{ nutrient: "K", value: "40", unit: "ppm" }, { nutrient: "P", value: "5", unit: "ppm" }] }),
  ], 2026, 33.4);
  const level = (nutrient: string) => rows.find((row) => row.nutrient === nutrient)?.level ?? null;
  assert.equal(level("K"), "Low");
  assert.equal(rows.find((row) => row.nutrient === "K")?.from, "tissue");
  assert.equal(level("P"), "Fine");
  assert.equal(level("Zn"), "Low");
  assert.equal(level("N"), "High");
  assert.equal(level("B"), null);
  assert.equal(level("Fe"), null);
  assert.equal(level("Ca"), null);
  assert.equal(rows.some((row) => row.from === "soil"), false);
  assert.equal(fact("P", "High", "soil").lbPerAc, 0);
});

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

function bareField(): FieldDoc {
  const doc = blankField({
    id: "f", name: "Block", rows: 1, vinesPerRow: 1, vineFt: 6, rowFt: 10, headlandFt: 0,
    lat: 33.4, lon: -112, weatherZip: "85001", now: "2026-11-08T12:00:00.000Z",
  });
  doc.acresOverride = 1;
  return doc;
}

function wineBlock(): FieldDoc {
  const doc = blankField({
    id: "f", name: "Block", rows: 1, vinesPerRow: 2, vineFt: 6, rowFt: 10, headlandFt: 0,
    lat: 33.4, lon: -112, weatherZip: "85001", now: "2026-11-08T12:00:00.000Z",
  });
  doc.varietals = [
    freshVarietal({ id: "cab", name: "Cabernet", color: "#7a1f2b" }),
    freshVarietal({ id: "mer", name: "Merlot", color: "#5a2a38" }),
  ];
  doc.varietalIds = ["cab", "mer"];
  doc.states = ["live", "live"];
  return doc;
}

function rowPlan(doc: FieldDoc, scopeId: string, nutrient: Nutrient = "K") {
  return seasonTable(doc, scopeId, 2026).find((row) => row.nutrient === nutrient)!;
}

function harvest(id: string, varietalId: string, tons: number, plantedAcres = 1): HarvestRecord {
  return { id, date: "2025-09-15", varietalId, tons, plantedAcres, plantedVines: 100 };
}

function laborLine(id: string, varietalId: string, note: string): LaborEntry {
  return { id, date: "2025-10-01", task: "Pick", crew: 1, workers: "", hours: 8, category: "harvest", varietalId, note };
}

test("veraison, untimed, and wrong-unit petioles stay saved and name the reason", () => {
  memory();
  const doc = bareField();
  saveReport(report({ id: "ver", kind: "tissue", tissue: "petiole", timing: "veraison", results: [{ nutrient: "B", value: "10", unit: "ppm" }] }));
  assert.match(rowPlan(doc, "field", "B").plan.sentence, /Petiole saved · not used \(veraison\)/);
  assert.doesNotMatch(rowPlan(doc, "field", "B").plan.basis, /Petiole saved/);
  assert.equal(/no stage|\(unit\)/.test(rowPlan(doc, "field", "B").plan.sentence), false);

  memory();
  saveReport(report({ id: "stage", kind: "tissue", tissue: "petiole", timing: "", results: [{ nutrient: "Zn", value: "10", unit: "ppm" }] }));
  assert.match(rowPlan(doc, "field", "Zn").plan.sentence, /Petiole saved · not used \(no stage\)/);
  assert.doesNotMatch(rowPlan(doc, "field", "Zn").plan.basis, /Petiole saved/);

  memory();
  saveReport(report({ id: "unit", kind: "tissue", tissue: "petiole", timing: "bloom", results: [{ nutrient: "K", value: "0.8", unit: "ppm" }] }));
  const unit = rowPlan(doc, "field", "K");
  assert.match(unit.plan.sentence, /Petiole saved · not used \(unit\)/);
  assert.doesNotMatch(unit.plan.basis, /Petiole saved/);
  assert.notEqual(unit.plan.lbPerAc, 100);

  memory();
  saveReport(report({ id: "fe", kind: "tissue", tissue: "petiole", timing: "bloom", results: [{ nutrient: "Fe", value: "40", unit: "ppm" }] }));
  assert.equal(/not used/.test(rowPlan(doc, "field", "Fe").plan.sentence), false);

  memory();
  saveReport(report({ id: "ca", kind: "tissue", tissue: "petiole", timing: "veraison", results: [{ nutrient: "Ca", value: "1", unit: "%" }] }));
  const ca = rowPlan(doc, "field", "Ca").plan.sentence;
  assert.match(ca, /Petiole saved · not used \(veraison\)/);
  assert.equal(/\(unit\)/.test(ca), false);
  assert.doesNotMatch(rowPlan(doc, "field", "Ca").plan.basis, /Petiole saved/);

  memory();
  saveReport(report({ id: "bloom", kind: "tissue", tissue: "petiole", timing: "bloom", date: "2026-05-20", results: [{ nutrient: "K", value: "0.8", unit: "%" }] }));
  saveReport(report({ id: "later", kind: "tissue", tissue: "petiole", timing: "veraison", date: "2026-08-01", results: [{ nutrient: "K", value: "2", unit: "%" }] }));
  const used = rowPlan(doc, "field", "K");
  assert.equal(used.plan.lbPerAc, 100);
  assert.equal(used.plan.from, "tissue");
  assert.equal(/not used/.test(used.plan.sentence), false);

  memory();
  saveReport(report({ id: "vera", kind: "tissue", tissue: "petiole", timing: "veraison", results: [{ nutrient: "K", value: "0.8", unit: "%" }] }));
  saveReport(report({ id: "bad", kind: "tissue", tissue: "petiole", timing: "bloom", results: [{ nutrient: "K", value: "0.8", unit: "ppm" }] }));
  assert.match(rowPlan(doc, "field", "K").plan.sentence, /Petiole saved · not used \(veraison \/ unit\)/);
  assert.doesNotMatch(rowPlan(doc, "field", "K").plan.basis, /Petiole saved/);
});

test("a varietal veraison petiole does not block a usable field bloom", () => {
  memory();
  const doc = wineBlock();
  saveReport(report({ id: "field-bloom", scopeId: "field", kind: "tissue", tissue: "petiole", timing: "bloom", results: [{ nutrient: "K", value: "0.8", unit: "%" }] }));
  saveReport(report({ id: "cab-ver", scopeId: "cab", kind: "tissue", tissue: "petiole", timing: "veraison", results: [{ nutrient: "K", value: "2", unit: "%" }] }));
  const cab = rowPlan(doc, "cab");
  assert.equal(cab.plan.lbPerAc, 100);
  assert.equal(cab.plan.from, "tissue");
  assert.match(cab.plan.sentence, /Petiole saved · not used \(veraison\)/);
  assert.doesNotMatch(cab.plan.basis, /Petiole saved/);
});

test("last season yield stays on the varietal that earned it", () => {
  memory();
  const doc = wineBlock();
  doc.harvests = [harvest("cab-h", "cab", 2)];
  const cab = rowPlan(doc, "cab");
  const mer = rowPlan(doc, "mer");
  assert.equal(cab.plan.yieldLabel, "from 2025 harvest");
  assert.equal(cab.plan.yieldTons, 2);
  assert.equal(/Enter last season/.test(cab.plan.basis), false);
  assert.equal(mer.plan.yieldTons, null); // QF-6: missing yield is not the old 3 t/ac guess
  assert.notEqual(mer.plan.yieldTons, 2);
  assert.equal(planYieldLine(doc, "mer", 2026).prompt, "Enter last season's tons/ac for Merlot");
  assert.doesNotMatch(mer.plan.basis, /Enter last season/);

  doc.harvests = [harvest("block", "", 10, 2)];
  assert.equal(rowPlan(doc, "mer").plan.yieldTons, null); // QF-6
  assert.equal(rowPlan(doc, "cab").plan.yieldTons, null); // QF-6
  assert.equal(planYieldLine(doc, "cab", 2026).prompt, "Enter last season's tons/ac for Cabernet");
  assert.doesNotMatch(rowPlan(doc, "cab").plan.basis, /Enter last season/);

  doc.labor = [laborLine("block-labor", "", "6 t/ac")];
  assert.equal(rowPlan(doc, "mer").plan.yieldTons, null); // QF-6: field labor does not fill a varietal, and missing is not 3 t/ac

  doc.harvests = [harvest("cab-h", "cab", 2), harvest("mer-h", "mer", 4)];
  doc.labor = [];
  const field = rowPlan(doc, "field");
  const cabAc = scopeSummary(doc, "cab").acres;
  const merAc = scopeSummary(doc, "mer").acres;
  assert.ok(cabAc > 0 && merAc > 0);
  assert.ok(Math.abs((field.plan.yieldTons ?? NaN) - ((2 * cabAc + 4 * merAc) / (cabAc + merAc))) < 1e-9);
  assert.equal(field.plan.yieldLabel, "from 2025 harvest");
  assert.equal(/Enter last season/.test(field.plan.basis), false);

  doc.harvests = [harvest("cab-only", "cab", 2)];
  const partial = rowPlan(doc, "field");
  assert.equal(partial.plan.yieldTons, null); // QF-6
  assert.equal(partial.plan.basis, "Crop says · fruit upkeep"); // QF-6: missing Merlot is not a guessed rate, so the field is not Mixed
  assert.equal(partial.plan.sentence, "Crop says: put back the potassium the fruit carries away.");
  assert.equal(planYieldLine(doc, "mer", 2026).prompt, "Enter last season's tons/ac for Merlot");
  assert.equal(planYieldLine(doc, "cab", 2026).prompt, null);
  assert.doesNotMatch(partial.plan.basis, /Enter last season/);
});

test("a zero yield counts only when it was entered, and a missing harvest is not zero", () => {
  memory();
  const doc = wineBlock();
  assert.equal(rowPlan(doc, "mer").plan.yieldTons, null); // QF-6: a missing harvest is not the old 3 t/ac guess
  assert.notEqual(rowPlan(doc, "mer").plan.yieldTons, 0);

  saveSeasonYieldEntry(doc.id, 2026, "mer", 0);
  const typed = rowPlan(doc, "mer");
  assert.equal(typed.plan.yieldTons, 0);
  assert.equal(seasonYieldEntry(doc.id, 2026, "mer"), 0);
  assert.equal(/Enter last season/.test(typed.plan.basis), false);

  doc.harvests = [harvest("zero", "cab", 0)];
  saveSeasonYieldEntry(doc.id, 2026, "cab", 9);
  const picked = rowPlan(doc, "cab");
  assert.equal(picked.plan.yieldTons, 0);
  assert.equal(picked.plan.yieldLabel, "from 2025 harvest");

  const cabAc = scopeSummary(doc, "cab").acres;
  const merAc = scopeSummary(doc, "mer").acres;
  const field = rowPlan(doc, "field");
  assert.ok(Math.abs((field.plan.yieldTons ?? NaN) - ((0 * cabAc + 0 * merAc) / (cabAc + merAc))) < 1e-9);
  assert.match(field.plan.yieldLabel, /acre-weighted/);
});

test("harvest labor supplies tonnage only from a written number", () => {
  memory();
  const doc = wineBlock();
  doc.labor = [laborLine("hours", "cab", "8 hours")];
  assert.equal(rowPlan(doc, "cab").plan.yieldTons, null); // QF-6
  assert.match(planYieldLine(doc, "cab", 2026).prompt ?? "", /Enter last season's tons\/ac for Cabernet/);
  assert.doesNotMatch(rowPlan(doc, "cab").plan.basis, /Enter last season/);

  doc.labor = [laborLine("rate", "cab", "1.5 t/ac")];
  const rate = rowPlan(doc, "cab");
  assert.equal(rate.plan.yieldTons, 1.5);
  assert.equal(rate.plan.yieldLabel, "from 2025 harvest");

  doc.labor = [laborLine("zero", "mer", "0 t/ac")];
  const zero = rowPlan(doc, "mer");
  assert.equal(zero.plan.yieldTons, 0);
  assert.equal(zero.plan.yieldLabel, "from 2025 harvest");

  doc.labor = [laborLine("cab-tons", "cab", "4 t")];
  assert.equal(rowPlan(doc, "mer").plan.yieldTons, null); // QF-6: Cabernet's written tons do not fill Merlot
  assert.notEqual(rowPlan(doc, "cab").plan.yieldTons, 3);
});

test("the plan season is the calendar year north of the equator", () => {
  assert.equal(seasonRunsNote(33.4), "Season runs Jan 1 – Dec 31.");
  assert.equal(seasonRunsNote(0), "Season runs Jan 1 – Dec 31.");
  assert.equal(seasonRunsNote(null), "Season runs Jan 1 – Dec 31.");
  assert.equal(seasonRunsNote(-33.4), null);
});

test("petiole N High plans 0", () => {
  memory();
  const doc = bareField();
  saveReport(report({ id: "nhigh", kind: "tissue", tissue: "petiole", timing: "bloom", results: [{ nutrient: "N", value: "2500", unit: "ppm" }] }));
  const row = rowPlan(doc, "field", "N");
  assert.equal(row.plan.lbPerAc, 0);
  assert.equal(row.plannedLb, 0);
  assert.equal(row.plan.basis, "Petiole says High · no N planned");
  assert.equal(formatPlanShown(row.plan.lbPerAc, "N"), "0");
});

test("the yield strip counts wine varietals and the row stays one source phrase", () => {
  memory();
  const doc = wineBlock();
  assert.equal(yieldAskLabel(missingYields(doc, "field", 2026)), "Add last season's yield · 2 varietals");
  assert.equal(yieldAskLabel(missingYields(doc, "cab", 2026)), "Add last season's yield · Cabernet");
  saveSeasonYieldEntry(doc.id, 2026, "cab", 4);
  const left = missingYields(doc, "field", 2026);
  assert.equal(left.length, 1);
  assert.equal(yieldAskLabel(left), `Add last season's yield · ${left[0]!.name}`);
  saveSeasonYieldEntry(doc.id, 2026, left[0]!.id, 4);
  assert.equal(yieldAskLabel(missingYields(doc, "field", 2026)), null);
  const row = rowPlan(doc, "field", "N");
  assert.equal(row.plan.basis, "Crop says · fruit removal");
  assert.ok(row.plan.lbPerAc != null && Math.abs(row.plan.lbPerAc - 11.2) < 1e-9);
  assert.doesNotMatch(row.plan.basis, /Enter last season|Soil nitrate|Applied/);
  assert.equal(seasonAcreLines(doc, "soil", "field", 2026).find((item) => item.nutrient === "K")?.basis, "Crop says · fruit upkeep");
  assert.equal(seasonAcreLines(doc, "foliar", "field", 2026).find((item) => item.nutrient === "N")?.basis, "");
  saveSeasonYieldEntry(doc.id, 2026, "cab", 2);
  assert.equal(rowPlan(doc, "field", "K").plan.basis, "Mixed");
  const plan = readFileSync(new URL("../../components/field/plan-screen.tsx", import.meta.url), "utf8");
  const apply = readFileSync(new URL("../../components/apply/FoliarBudget.tsx", import.meta.url), "utf8");
  const css = readFileSync(new URL("../../foliar-budget.css", import.meta.url), "utf8");
  assert.doesNotMatch(plan, /EST = crop estimate|<sup>EST<\/sup>/);
  assert.match(plan, /sp-num is-est/);
  assert.match(plan, /className=\{estimate \? "is-est" : undefined\}/);
  assert.doesNotMatch(apply, /· Applied |\/ Planned /);
  assert.match(css, /\.fb-sub \{[^}]*white-space: nowrap;/s);
});
