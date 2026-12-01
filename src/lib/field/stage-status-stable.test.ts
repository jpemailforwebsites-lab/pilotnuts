import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { blankField } from "./doc.ts";
import { applyOp } from "./ops.ts";
import { fieldStage } from "./phenology.ts";
import { saveReport, type LabReport } from "./plan-evidence.ts";
import { planCue, rowMemo, seasonTable, stageLine, withSeasonYield } from "./season-plan.ts";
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
}

function step(doc: FieldDoc | null, op: Op): FieldDoc {
  const next = applyOp(doc, op);
  if (!next.ok) throw new Error(`${op.type}: ${next.reason}`);
  return next.doc;
}

function wineField(): FieldDoc {
  const seed = blankField({
    id: "f", name: "Block", rows: 2, vinesPerRow: 2, vineFt: 6, rowFt: 10, headlandFt: 0,
    lat: 33.4, lon: -112, weatherZip: "85001", now: "2026-06-01T12:00:00.000Z",
  });
  let doc = step(null, { id: "create", fieldId: "f", type: "field.create", doc: seed, baseVersion: 0 });
  return doc;
}

function mark(doc: FieldDoc, stage: string, setAt: string): FieldDoc {
  return step(doc, {
    id: `stage-${setAt}`, fieldId: doc.id, type: "stage.set", baseVersion: doc.version,
    season: 2026, stage, setAt,
  });
}

/** The Plan row words. A missing mark uses Dormant, the same stage the chip shows. */
function statusLine(doc: FieldDoc, nutrient: "P"): string {
  const stageName = fieldStage(doc, 2026) ?? "Dormant";
  const row = seasonTable(doc, "field", 2026).find((item) => item.nutrient === nutrient)!;
  const staged = stageLine(doc, "field", 2026, stageName, nutrient);
  const baseLine = staged?.memo || planCue(doc, "field", 2026, nutrient).line;
  return rowMemo(row, baseLine);
}

test("Dormant status is the same with or without a stage mark", () => {
  memory();
  const screen = readFileSync(new URL("../../components/field/plan-screen.tsx", import.meta.url), "utf8");
  assert.match(screen, /const stageName = fieldStage\(doc, season\) \?\? "Dormant";/);
  const petiole: LabReport = {
    id: "p", fieldId: "f", scopeId: "field", kind: "tissue", tissue: "petiole", timing: "bloom",
    date: "2026-05-20", lab: "Lab", method: "", depth: "", fileName: "", fileData: "",
    savedAt: "2026-05-20T00:00:00.000Z",
    results: [{ nutrient: "P", value: "0.4", unit: "%" }],
  };
  saveReport(petiole);
  const bare = withSeasonYield(wineField(), "field", 2026, 4.5, "2026-06-01T12:00:00.000Z");
  assert.equal(fieldStage(bare, 2026), null);
  const row = seasonTable(bare, "field", 2026).find((item) => item.nutrient === "P")!;
  assert.equal(row.plan.basis, "Petiole says enough · upkeep");
  const unmarked = statusLine(bare, "P");
  assert.equal(unmarked, "Needed · Good time");
  assert.notEqual(unmarked, planCue(bare, "field", 2026, "P").line);

  const forth = mark(bare, "Budbreak", "2026-04-01T12:00:00.000Z");
  assert.equal(fieldStage(forth, 2026), "Budbreak");
  const back = mark(forth, "Dormant", "2026-04-02T12:00:00.000Z");
  assert.equal(fieldStage(back, 2026), "Dormant");
  assert.equal(statusLine(back, "P"), unmarked);
  const after = seasonTable(back, "field", 2026).find((item) => item.nutrient === "P")!;
  assert.equal(after.plannedLb, row.plannedLb);
  assert.equal(after.plan.lbPerAc, row.plan.lbPerAc);
});
