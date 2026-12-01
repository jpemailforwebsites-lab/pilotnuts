import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { blankField } from "./doc.ts";
import { applyOp } from "./ops.ts";
import { saveReport, type LabReport } from "./plan-evidence.ts";
import { applyCue, seasonTable, stageLine, withSeasonYield, type RowCue } from "./season-plan.ts";
import type { Nutrient } from "./budget.ts";
import type { FieldDoc, Op } from "./types.ts";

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

function step(doc: FieldDoc | null, op: Op): FieldDoc {
  const next = applyOp(doc, op);
  if (!next.ok) throw new Error(`${op.type}: ${next.reason}`);
  return next.doc;
}

test("Plan and Apply show the same status words for Mg at Dormant", () => {
  memory();
  const seed = blankField({
    id: "f", name: "Block", rows: 2, vinesPerRow: 2, vineFt: 6, rowFt: 10, headlandFt: 0,
    lat: 33.4, lon: -112, weatherZip: "85001", now: "2026-06-01T12:00:00.000Z",
  });
  const created = step(null, { id: "create", fieldId: "f", type: "field.create", doc: seed, baseVersion: 0 });
  const doc = withSeasonYield(created, "field", 2026, 4, "2026-01-01T00:00:00.000Z");
  const soil: LabReport = {
    id: "mg", fieldId: "f", scopeId: "field", kind: "soil", tissue: "",
    date: "2026-03-01", lab: "Lab", method: "Ammonium acetate", depth: "",
    fileName: "", fileData: "", savedAt: "2026-03-01T00:00:00.000Z",
    results: [{ nutrient: "Mg", value: "80", unit: "ppm", method: "Ammonium acetate" }],
  };
  saveReport(soil);
  const row = seasonTable(doc, "field", 2026).find((item) => item.nutrient === "Mg")!;
  const plan = stageLine(doc, "field", 2026, "Dormant", "Mg")!.memo;
  const apply = applyCue(doc, "field", 2026, "Mg", "soil", "Dormant");
  assert.equal(plan, "Needed · next Budbreak");
  assert.equal(apply.line, plan);
  assert.equal(apply.tag, null);
  assert.equal(row.plan.basis, "Soil says enough · upkeep");
  assert.equal(row.plan.lbPerAc, 0.8);
});

/** The Apply row text after the Good time / Spray now prefix. */
function applyShown(cue: RowCue): string {
  if (!cue.tag) return cue.line;
  const head = cue.tag.word === "Good time" || cue.tag.word === "Spray now" ? `Needed · ${cue.tag.word}` : cue.tag.word;
  return cue.tag.trail ? `${head} · ${cue.tag.trail}` : head;
}

test("Plan and Apply show the same full words, including Needed ·", () => {
  memory();
  const screen = readFileSync(new URL("../../components/apply/FoliarBudget.tsx", import.meta.url), "utf8");
  assert.match(screen, /cue\.tag\.word === "Good time" \|\| cue\.tag\.word === "Spray now" \? "Needed · " : null/);
  const seed = blankField({
    id: "f", name: "Block", rows: 2, vinesPerRow: 2, vineFt: 6, rowFt: 10, headlandFt: 0,
    lat: 33.4, lon: -112, weatherZip: "85001", now: "2026-06-01T12:00:00.000Z",
  });
  const created = step(null, { id: "create", fieldId: "f", type: "field.create", doc: seed, baseVersion: 0 });
  const doc = withSeasonYield(created, "field", 2026, 4, "2026-01-01T00:00:00.000Z");
  saveReport({
    id: "mg", fieldId: "f", scopeId: "field", kind: "soil", tissue: "",
    date: "2026-03-01", lab: "Lab", method: "Ammonium acetate", depth: "",
    fileName: "", fileData: "", savedAt: "2026-03-01T00:00:00.000Z",
    results: [{ nutrient: "Mg", value: "80", unit: "ppm", method: "Ammonium acetate" }],
  });
  saveReport({
    id: "b", fieldId: "f", scopeId: "field", kind: "tissue", tissue: "petiole", timing: "bloom",
    date: "2026-05-20", lab: "Lab", method: "", depth: "", fileName: "", fileData: "",
    savedAt: "2026-05-20T00:00:00.000Z",
    results: [{ nutrient: "B", value: "10", unit: "ppm" }],
  });
  const cases: { nutrient: Nutrient; stage: "Dormant" | "Budbreak"; words: string; lb: number }[] = [
    { nutrient: "P", stage: "Dormant", words: "Needed · Good time", lb: 2.4 },
    { nutrient: "B", stage: "Dormant", words: "Needed · Good time · soluble B, before budbreak", lb: 1 },
    { nutrient: "Mg", stage: "Budbreak", words: "Needed · Good time", lb: 0.8 },
  ];
  for (const item of cases) {
    const row = seasonTable(doc, "field", 2026).find((line) => line.nutrient === item.nutrient)!;
    const plan = stageLine(doc, "field", 2026, item.stage, item.nutrient)!.memo;
    const apply = applyCue(doc, "field", 2026, item.nutrient, "soil", item.stage);
    assert.equal(plan, item.words, item.nutrient);
    assert.equal(applyShown(apply), plan, item.nutrient);
    assert.equal(row.plan.lbPerAc, item.lb, item.nutrient);
  }
});

