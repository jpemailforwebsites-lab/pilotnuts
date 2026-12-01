import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { blankField } from "./doc.ts";
import { allReports, saveReport, type LabReport } from "./plan-evidence.ts";
import { namedUndo, stripNamedUndo, withNamedUndo } from "./quiet-toast.ts";
import { soilPicture } from "./season-plan.ts";
import { classifySoil, soilReportMethod, soilResultMethod, soilResultText } from "./soil-class.ts";
import type { Op } from "./types.ts";
import { acceptWaterSave, formAfterRunDeleted, formAfterRunSaved, type WaterDraft } from "./water-form.ts";
import { allocateSend } from "../stock/fefo.ts";
import { forgetSendStock, onHand, readStoredLedger, recordReceived, restoreRememberedStock, restoreSendStock, sendStockMovements, writeStoredLedger } from "../stock/ledger.ts";

function read(path: string): string {
  return readFileSync(new URL(path, import.meta.url), "utf8");
}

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
  Object.defineProperty(globalThis, "window", { value: { localStorage, dispatchEvent: () => true }, configurable: true });
}

test("send undo puts the same 0.1 lb stock deduction back", () => {
  memory();
  const product = "calcium-nitrate";
  const S = 99.8;
  const opening = recordReceived(product, S, "lb");
  writeStoredLedger([opening]);
  assert.equal(onHand(readStoredLedger(), product), S);
  const draw = allocateSend(product, 0.1, "lb", "evt-1", [], [opening]);
  assert.equal(draw.short, 0);
  assert.equal(draw.movements[0]?.quantity, -0.1);
  writeStoredLedger([opening, ...draw.movements]);
  assert.equal(onHand(readStoredLedger(), product), S - 0.1);
  assert.equal(onHand(readStoredLedger(), product), 99.7);
  const ids = ["evt-1", "row-1"];
  const captured = sendStockMovements(ids);
  assert.equal(captured.length, draw.movements.length);
  forgetSendStock(ids);
  assert.equal(onHand(readStoredLedger(), product), S);
  restoreRememberedStock("row-1");
  assert.equal(onHand(readStoredLedger(), product), S - 0.1);
  restoreRememberedStock("row-1");
  assert.equal(onHand(readStoredLedger(), product), 99.7);
  forgetSendStock(ids);
  assert.equal(onHand(readStoredLedger(), product), S);
  assert.equal(onHand(readStoredLedger(), product), 99.8);
  writeStoredLedger([opening, ...draw.movements]);
  forgetSendStock(ids);
  restoreSendStock(captured);
  assert.equal(onHand(readStoredLedger(), product), 99.7);
  restoreRememberedStock("evt-1");
  assert.equal(onHand(readStoredLedger(), product), 99.7);
  const book = read("../../components/field/use-book.ts");
  assert.match(book, /restoreRememberedStock\(stockId\)/);
});

test("water save run then footer save is one run, and delete then footer save is none", () => {
  let runs: { id: string }[] = [];
  let draft: WaterDraft = { dirty: true, minutes: "60", note: "", editId: null };
  let n = 0;
  const footerSave = () => {
    if (!acceptWaterSave(draft.dirty)) return runs.length;
    if (!draft.minutes.trim()) return runs.length;
    n += 1;
    runs = [...runs, { id: `r${n}` }];
    draft = formAfterRunSaved();
    return runs.length;
  };
  assert.equal(footerSave(), 1);
  assert.equal(footerSave(), 1);
  const id = runs[0]!.id;
  runs = runs.filter((run) => run.id !== id);
  draft = formAfterRunDeleted({ dirty: true, minutes: "60", note: "stale", editId: null }, id);
  assert.equal(runs.length, 0);
  assert.equal(footerSave(), 0);
  assert.equal(draft.dirty, false);
  assert.equal(draft.minutes, "");
  const panel = read("../../components/field/water-panel.tsx");
  assert.match(panel, /acceptWaterSave\(dirty\)/);
  assert.match(panel, /formAfterRunSaved\(\)/);
  assert.match(panel, /formAfterRunDeleted\(/);
});

test("a soil lab stores Ammonium acetate and depth, and the classifier reads them", () => {
  memory();
  const method = soilReportMethod("", ["Ammonium acetate"]);
  const resultMethod = soilResultMethod(method, "Ammonium acetate");
  assert.equal(method, "Ammonium acetate");
  assert.equal(resultMethod, "Ammonium acetate");
  assert.equal(soilResultMethod("Ammonium acetate", ""), "Ammonium acetate");
  const report: LabReport = {
    id: "lab-aa",
    fieldId: "f",
    scopeId: "field",
    kind: "soil",
    tissue: "",
    timing: "",
    date: "2026-05-01",
    lab: "Valley lab",
    method,
    depth: "1 ft",
    fileName: "",
    fileData: "",
    results: [{ nutrient: "K", value: "60", unit: "ppm", method: resultMethod }],
    savedAt: "2026-11-11T00:00:00.000Z",
  };
  saveReport(report);
  const again = allReports().find((row) => row.id === "lab-aa");
  assert.equal(again?.method, "Ammonium acetate");
  assert.equal(again?.depth, "1 ft");
  assert.equal(again?.results[0]?.method, "Ammonium acetate");
  const judged = classifySoil({ nutrient: "K", value: 60, unit: "ppm", method: again?.results[0]?.method || again?.method || "" });
  assert.equal(judged.level, "Low");
  const doc = blankField({
    id: "f",
    name: "Block",
    rows: 4,
    vinesPerRow: 4,
    vineFt: 6,
    rowFt: 10,
    headlandFt: 12,
    lat: 33.4,
    lon: -112,
    weatherZip: "85001",
    timezone: "America/Phoenix",
    now: "2026-11-11T15:04:00.000Z",
  });
  assert.equal(soilPicture(doc, "field", again ? [again] : []).level.K, "Low");
  const plan = read("../../components/field/plan-screen.tsx");
  assert.match(plan, /soilReportMethod\(method/);
  assert.match(plan, /soilResultMethod\(reportMethod/);
  assert.match(plan, /Method · \{shownMethod/);
  assert.match(plan, /Depth · \{shownDepth/);
});

test("a saved soil lab record shows the classifier band and no invented cutoff", () => {
  memory();
  const report: LabReport = {
    id: "lab-k15",
    fieldId: "f",
    scopeId: "field",
    kind: "soil",
    tissue: "",
    timing: "",
    date: "2026-05-01",
    lab: "Valley lab",
    method: "Ammonium acetate",
    depth: "0-12 in",
    fileName: "",
    fileData: "",
    results: [{ nutrient: "K", value: "15", unit: "ppm", method: "Ammonium acetate" }],
    savedAt: "2026-11-11T00:00:00.000Z",
  };
  saveReport(report);
  const again = allReports().find((row) => row.id === "lab-k15");
  if (!again) throw new Error("report did not reload");
  const row = again.results[0];
  if (!row) throw new Error("result missing");
  const line = soilResultText({ nutrient: row.nutrient, value: row.value, unit: row.unit, method: row.method || again.method });
  assert.equal(line, "K 15 ppm · Low");
  assert.equal(soilResultText({ nutrient: "N", value: "15", unit: "ppm", method: "Ammonium acetate" }), "N 15 ppm");
  assert.equal(soilResultText({ nutrient: "P", value: "12", unit: "ppm", method: "Mehlich-3" }), "P 12 ppm");
  const plan = read("../../components/field/plan-screen.tsx");
  assert.match(plan, /page === "soilreview"/);
  assert.match(plan, /LabResults/);
  assert.doesNotMatch(plan, /SoilSampleReview/);
  assert.match(plan, /soilResultText\(\{ nutrient: row\.nutrient, value: row\.value, unit: row\.unit, method: soilResultMethod\(shownMethod, row\.method\), missingUnit: true \}\)/);
});

test("multi-sample soil keeps rows separate and applies average or worst", () => {
  memory();
  const report: LabReport = {
    id: "multi",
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
    results: [
      { nutrient: "K", value: "100", unit: "ppm", method: "Ammonium acetate", sampleId: "R1" },
      { nutrient: "K", value: "200", unit: "ppm", method: "Ammonium acetate", sampleId: "R2" },
      { nutrient: "B", value: "0.3", unit: "ppm", method: "Hot water", sampleId: "R1" },
      { nutrient: "B", value: "1.5", unit: "ppm", method: "Hot water", sampleId: "R2" },
    ],
    savedAt: "2026-11-11T00:00:00.000Z",
  };
  saveReport(report);
  const again = allReports().find((r) => r.id === "multi");
  assert.equal(again?.results.length, 4);
  assert.equal(again?.results.filter((r) => r.nutrient === "K").length, 2);
  const doc = blankField({ id: "f", name: "Block", rows: 4, vinesPerRow: 4, vineFt: 6, rowFt: 10, headlandFt: 12, lat: 33.4, lon: -112, weatherZip: "85001", timezone: "America/Phoenix", now: "2026-11-11T15:04:00.000Z" });
  const pic = soilPicture(doc, "field", [again!]);
  assert.ok(pic.level.K === "Fine" || pic.level.K === "Low");
  assert.equal(pic.level.B, "High");
});

test("a named delete shows one undo, and Data waits until the book is loaded", () => {
  const op: Op = { id: "d", fieldId: "f", type: "fert.delete", entryId: "row-1", baseVersion: 0 };
  const wrapped = withNamedUndo(op);
  assert.equal(namedUndo(wrapped), true);
  assert.equal(namedUndo(stripNamedUndo(wrapped)), false);
  assert.equal("quietToast" in stripNamedUndo(wrapped), false);
  const app = read("../../components/field/field-app.tsx");
  assert.match(app, /const skipRemoved = namedUndo\(op\)/);
  assert.match(app, /!skipRemoved && \(op\.type\.endsWith\("delete"\)/);
  assert.match(app, /hydrated=\{book\.hydrated\}/);
  assert.match(read("../../components/field/send-sheet.tsx"), /withNamedUndo\(op\)/);
  assert.match(read("../../components/field/focus.tsx"), /withNamedUndo\(op\)/);
  assert.match(read("../../components/field/water-panel.tsx"), /withNamedUndo\(/);
  assert.match(read("../../components/field/labor-sheet.tsx"), /withNamedUndo\(/);
  const focus = read("../../components/field/focus.tsx");
  assert.match(focus, /props\.hydrated === false \? "Loading…"/);
  assert.match(focus, /SetupFieldCard/);
  const setup = read("../../components/field/setup-field-card.tsx");
  assert.match(setup, /No field yet/);
  assert.match(setup, /Set up field/);
  assert.match(read("../../components/home/FinishToast.tsx"), /UNDO/);
  assert.match(read("../../components/field/send-sheet.tsx"), /deleted/);
});
