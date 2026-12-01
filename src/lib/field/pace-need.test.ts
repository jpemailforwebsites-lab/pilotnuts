import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { blankField } from "./doc.ts";
import { saveReport, type LabReport } from "./plan-evidence.ts";
import { freshVarietal } from "./season.ts";
import { applyOp } from "./ops.ts";
import {
  applyCue,
  foliarCall,
  needOf,
  planCue,
  planFact,
  seasonTable,
  sendPaceNotes,
  timingLine,
  type SeasonRow,
} from "./season-plan.ts";
import type { FieldDoc, Op } from "./types.ts";

function memory() {
  const store = new Map<string, string>();
  Object.defineProperty(globalThis, "localStorage", {
    value: {
      getItem: (key: string) => (store.has(key) ? store.get(key)! : null),
      setItem: (key: string, value: string) => { store.set(key, String(value)); },
      removeItem: (key: string) => { store.delete(key); },
      clear: () => { store.clear(); },
      key: (index: number) => [...store.keys()][index] ?? null,
      get length() { return store.size; },
    },
    configurable: true,
  });
}

function step(doc: FieldDoc | null, op: Op): FieldDoc {
  const next = applyOp(doc, op);
  if (!next.ok) throw new Error(`${op.type}: ${next.reason}`);
  return next.doc;
}

function wineField(uses: ("wine" | "table")[] = ["wine", "wine", "wine", "wine"]): FieldDoc {
  const names = ["Cabernet", "Merlot", "Syrah", "Thompson"];
  const seed = blankField({
    id: "f", name: "Block", rows: 4, vinesPerRow: 4, vineFt: 6, rowFt: 5, headlandFt: 0,
    lat: 33.4, lon: -112, weatherZip: "85001", now: "2026-06-01T12:00:00.000Z",
  });
  seed.acresOverride = 1.82;
  let doc = step(null, { id: "create", fieldId: "f", type: "field.create", doc: seed, baseVersion: 0 });
  uses.forEach((use, index) => {
    const id = `v${index}`;
    doc = step(doc, {
      id: `va-${id}`, fieldId: "f", type: "varietal.create", baseVersion: 0,
      varietal: freshVarietal({ id, name: names[index] ?? "Vine", color: "#7a1f2b", use }),
      cells: [{ r: 1, v: index + 1, before: "" }],
    });
  });
  return doc;
}

function report(partial: Partial<LabReport> & Pick<LabReport, "kind" | "results">): LabReport {
  return {
    id: partial.id ?? "r", fieldId: "f", scopeId: "field", tissue: partial.kind === "tissue" ? "petiole" : "",
    timing: "bloom", date: "2026-05-20", lab: "Lab", method: "", depth: "", fileName: "", fileData: "",
    savedAt: "2026-05-20T00:00:00.000Z", ...partial,
  };
}

function bare(plan: SeasonRow["plan"], extra: Partial<SeasonRow> = {}): SeasonRow {
  return {
    nutrient: "Zn", uptakeLbPerAc: null, uptakeLb: null, plannedLb: 0, appliedLb: 0,
    leftLb: 0, overLb: null, uncertain: false, additionNote: plan.basis, plan, ...extra,
  };
}

test("need is the plan result, not If Low and not leftover pounds", () => {
  const skip = planFact({ nutrient: "Ca", crop: "wine", own: null, level: null, from: null, yieldTons: 3, yieldLabel: "3 t/ac" });
  assert.equal(skip.basis, "Skip");
  assert.equal(needOf(bare(skip, { nutrient: "Ca" })), "skip");
  const low = planFact({ nutrient: "Zn", crop: "wine", own: null, level: "Low", from: "tissue", yieldTons: 3, yieldLabel: "3 t/ac" });
  assert.equal(low.lbPerAc, 4.5);
  assert.equal(needOf(bare(low)), "needed");
  const soilLow = planFact({ nutrient: "Zn", crop: "wine", own: null, level: "Low", from: "soil", yieldTons: 3, yieldLabel: "3 t/ac" });
  assert.equal(needOf(bare(soilLow)), "needed");
  const appliedOut = bare(planFact({ nutrient: "N", crop: "wine", own: null, level: null, from: null, yieldTons: 3, yieldLabel: "3 t/ac" }), { leftLb: 0, appliedLb: 10 });
  assert.equal(needOf(appliedOut), "needed");
  const table = planFact({ nutrient: "N", crop: "table", own: null, level: null, from: null, yieldTons: null, yieldLabel: "" });
  const wine = planFact({ nutrient: "N", crop: "wine", own: null, level: null, from: null, yieldTons: null, yieldLabel: "" });
  assert.equal(table.lbPerAc, wine.lbPerAc);
  assert.equal(table.basis, wine.basis);
  assert.equal(needOf(bare(table, { nutrient: "N" })), "needed");
  assert.doesNotMatch(table.basis, /Table grapes/);
  const source = readFileSync(new URL("./season-plan.ts", import.meta.url), "utf8");
  assert.equal(source.includes("If Low"), false);
  assert.equal(source.includes("If a petiole reads"), false);
});

test("Apply tags follow PACE and the foliar gate", () => {
  memory();
  const doc = wineField();
  const soil = (nutrient: "N" | "P" | "K" | "Mg" | "Ca" | "Zn", stage: string) => applyCue(doc, "field", 2026, nutrient, "soil", stage);
  const foliar = (nutrient: "N" | "P" | "K" | "Mg" | "Zn", stage: string) => applyCue(doc, "field", 2026, nutrient, "foliar", stage);
  assert.equal(planCue(doc, "field", 2026, "Ca").line, "Skip");
  assert.equal(planCue(doc, "field", 2026, "N").line, "Crop says · starter 10 lb/ac");
  assert.equal(soil("Ca", "Bloom").line, "Skip");
  assert.equal(soil("Ca", "Bloom").tag, null);
  assert.equal(soil("N", "Bloom").tag?.word, "Good time");
  // QF-6: P, K, and Mg are not needed until a yield is saved, so Apply does not tag them.
  assert.equal(soil("P", "Bloom").line, "Skip");
  assert.equal(soil("P", "Bloom").tag, null);
  assert.equal(soil("Mg", "Bloom").line, "Skip");
  assert.equal(soil("Mg", "Bloom").tag, null);
  assert.equal(soil("K", "Bloom").line, "Skip");
  assert.equal(soil("K", "Bloom").tag, null);
  assert.equal(soil("N", "Budbreak").tag?.word, "Early");
  assert.equal(soil("N", "Budbreak").tag?.trail, "roots not active yet");
  assert.equal(soil("P", "Budbreak").line, "Skip");
  assert.equal(soil("P", "Budbreak").tag, null);
  assert.equal(soil("K", "Budbreak").line, "Skip");
  assert.equal(soil("K", "Budbreak").tag, null);
  assert.equal(soil("Mg", "Budbreak").line, "Skip");
  assert.equal(soil("Mg", "Budbreak").tag, null);
  assert.equal(soil("N", "Dormant").tag?.word, "Leaves off");
  assert.equal(soil("N", "Dormant").tag?.trail, "N would wash out");
  assert.equal(soil("P", "Dormant").line, "Skip");
  assert.equal(soil("P", "Dormant").tag, null);
  assert.equal(soil("K", "Dormant").line, "Skip");
  assert.equal(soil("K", "Dormant").tag, null);
  assert.equal(soil("N", "Veraison").tag?.word, "Late");
  assert.equal(soil("N", "Veraison").tag?.trail, "ripening starts");
  assert.equal(soil("P", "Veraison").line, "Skip");
  assert.equal(soil("P", "Veraison").tag, null);
  assert.equal(soil("K", "Veraison").line, "Skip");
  assert.equal(soil("K", "Veraison").tag, null);
  assert.equal(soil("N", "Harvest").tag?.trail, "wait for after harvest");
  assert.equal(soil("K", "Harvest").line, "Skip");
  assert.equal(soil("K", "Harvest").tag, null);
  assert.equal(soil("N", "Post").tag?.trail, "while leaves are green");
  assert.equal(soil("K", "Post").line, "Skip");
  assert.equal(soil("K", "Post").tag, null);
  assert.equal(timingLine(soil("N", "Budbreak").tag!), "Early · roots not active yet · WSU · AWRI · UC");
  for (const stage of ["Dormant", "Budbreak", "Shoot", "Bloom", "Set", "Lag", "Veraison", "Harvest", "Post"]) {
    assert.equal(foliar("Mg", stage).line, "Skip", stage);
    assert.equal(foliar("Zn", stage).line, "Skip", stage);
    if (stage !== "Veraison") assert.equal(foliar("N", stage).line, "Skip", stage);
  }
  assert.equal(foliar("N", "Veraison").tag?.word, "Spray now");
  assert.equal(foliar("N", "Veraison").tag?.trail, "urea spray can lift juice N");
  assert.equal(foliar("N", "Veraison").source, "Crop says · starter 10 lb/ac");
  const table = wineField(["table"]);
  assert.equal(applyCue(table, "field", 2026, "N", "foliar", "Veraison").line, foliar("N", "Veraison").line);
  assert.equal(applyCue(table, "v0", 2026, "N", "foliar", "Veraison").tag?.word, "Spray now");

  saveReport(report({ id: "zn", kind: "tissue", results: [{ nutrient: "Zn", value: "10", unit: "ppm" }] }));
  assert.equal(planCue(doc, "field", 2026, "Zn").line, "Petiole says Low · neutral Zn 4.5 lb/ac");
  assert.equal(foliar("Zn", "Shoot").tag?.word, "Spray now");
  assert.equal(foliar("Zn", "Shoot").tag?.trail, "2 weeks before bloom");
  assert.equal(foliar("Zn", "Dormant").tag?.word, "Leaves off");
  assert.equal(foliar("Zn", "Dormant").tag?.trail, "no leaves to take it up");
  assert.equal(foliar("Zn", "Post").tag, null);
  assert.equal(foliar("Zn", "Post").line, "Petiole says Low · neutral Zn 4.5 lb/ac");
  const row = seasonTable(doc, "v0", 2026).find((item) => item.nutrient === "Zn")!;
  assert.equal(foliarCall(row, "Zn", "Shoot", "wine"), true);
  assert.equal(foliarCall({ ...row, plan: { ...row.plan, from: "soil" } }, "Zn", "Shoot", "wine"), false);
  memory();
  const cleared = wineField();
  saveReport(report({ id: "soil-zn", kind: "soil", results: [{ nutrient: "Zn", value: "0.1", unit: "ppm" }] }));
  assert.equal(applyCue(cleared, "field", 2026, "Zn", "foliar", "Shoot").line, "Skip");
});

test("the Send note uses the Now stage and never a preview", () => {
  memory();
  const doc = wineField();
  assert.deepEqual(sendPaceNotes(doc, "field", 2026, "soil", "Budbreak", { N: 1 }), ["Early for N · roots not active yet"]);
  assert.deepEqual(sendPaceNotes(doc, "field", 2026, "soil", "Harvest", { K: 2 }), []); // QF-6: K is not needed without a yield
  assert.deepEqual(sendPaceNotes(doc, "field", 2026, "soil", "Bloom", { N: 1, K: 1 }), []);
  assert.deepEqual(sendPaceNotes(doc, "field", 2026, "soil", "Dormant", { N: 1 }), ["Leaves off · N would wash out"]);
  assert.deepEqual(sendPaceNotes(doc, "field", 2026, "foliar", "Dormant", { N: 1, Zn: 1, P: 1 }), ["Leaves off · no leaves to take it up"]);
  assert.deepEqual(sendPaceNotes(doc, "field", 2026, "soil", "Bloom", {}), []);
});
