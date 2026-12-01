import assert from "node:assert/strict";
import test from "node:test";
import { blankField } from "./doc.ts";
import { applyOp } from "./ops.ts";
import { saveReport, type LabReport } from "./plan-evidence.ts";
import { freshVarietal } from "./season.ts";
import { planFact, rowMemo, seasonTable, shownMet, stageCard, stageLine, stripModel, foliarBoronLb, appliedElemental, type SeasonRow } from "./season-plan.ts";
import type { Nutrient } from "./budget.ts";
import type { FieldDoc, Op } from "./types.ts";
import type { PlanLevel } from "./season-plan.ts";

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

function row(nutrient: Nutrient, planned: number, applied: number, level: PlanLevel | null = null, from: "tissue" | "soil" | null = null): SeasonRow {
  const plan = planFact({ nutrient, crop: "wine", own: null, level, from, yieldTons: 3, yieldLabel: "3 t/ac" });
  const over = applied > planned + 1e-9 ? applied - planned : null;
  return {
    nutrient,
    uptakeLbPerAc: null,
    uptakeLb: null,
    plannedLb: planned,
    appliedLb: applied,
    leftLb: over ? 0 : Math.max(0, planned - applied),
    overLb: over,
    uncertain: false,
    additionNote: plan.basis,
    plan: { ...plan, level, from, lbPerAc: planned },
  };
}

test("season strips follow the plan, and wrong time hatches", () => {
  const p = row("P", 1.8, 0);
  const bloom = stripModel(p, "Bloom", "wine");
  assert.ok(bloom);
  assert.equal(bloom.fill, 0);
  assert.equal(bloom.hatch, false);
  assert.equal(bloom.covered, false);
  assert.equal(stripModel(row("K", 18, 0), "Dormant", "wine")?.hatch, true);
  assert.equal(stripModel(row("Mg", 0.6, 0), "Dormant", "wine")?.hatch, true);
  assert.equal(stripModel(p, "Dormant", "wine")?.hatch, false);
  assert.equal(stripModel(row("N", 10, 0), "Budbreak", "wine")?.hatch, true);
  assert.equal(stripModel(row("P", 1.8, 0), "Budbreak", "wine")?.hatch, true);
  assert.equal(stripModel(row("K", 18, 0), "Budbreak", "wine")?.hatch, true);
  assert.equal(stripModel(row("Mg", 0.6, 0), "Budbreak", "wine")?.hatch, false);
  assert.equal(stripModel(row("K", 18, 0), "Veraison", "wine")?.hatch, true);
  assert.equal(stripModel(row("Mg", 0.6, 0), "Veraison", "wine")?.hatch, true);
  const nVer = stripModel(row("N", 10, 0), "Veraison", "wine");
  assert.equal(nVer?.hatch, true);
  const half = stripModel(row("P", 4, 2), "Harvest", "wine");
  assert.equal(half?.fill, 0.5);
  assert.equal(half?.hatch, true);
  const covered = stripModel(row("N", 10, 10), "Bloom", "wine");
  assert.equal(covered?.fill, 1);
  assert.equal(covered?.covered, true);
  assert.equal(covered?.met, true);
  assert.equal(covered?.hatch, false);
  assert.equal(rowMemo(row("N", 10, 10), "Crop says · starter 10 lb/ac"), "Skip");
  assert.equal(shownMet(10, 0, "N"), true);
  assert.equal(shownMet(10, 1e-8, "N"), true);
  assert.equal(shownMet(10, 0.4, "N"), false);
  assert.equal(shownMet(0, 0, "N"), false);
  const dust = stripModel(row("N", 10, 10 - 1e-8), "Bloom", "wine");
  assert.equal(dust?.met, true);
  assert.equal(dust?.fill, 1);
  const over = stripModel(row("K", 18, 24), "Bloom", "wine");
  assert.equal(over?.fill, 1);
  assert.equal(over?.met, false);
  assert.equal(over?.covered, false);
  assert.ok(over && over.over > 0 && over.over <= 0.35);
  assert.equal(rowMemo(row("K", 18, 24), "Crop says · fruit upkeep"), "over plan");
  assert.equal(shownMet(10, 0, "N", 12), false);
});

test("a build strip exists only while a sourced fix is still owed", () => {
  const boron = row("B", 1.82, 0, "Low", "tissue");
  const built = stripModel(boron, "Bloom", "wine");
  assert.equal(built?.build, true);
  assert.equal(built?.hatch, false);
  assert.equal(stripModel(row("B", 1.82, 0.91, "Low", "tissue"), "Post", "wine")?.fill, 0.5);
  assert.equal(stripModel(row("B", 1.82, 0.91, "Low", "tissue"), "Dormant", "wine")?.hatch, false);
  const doneB = stripModel(row("B", 1.82, 1.82, "Low", "tissue"), "Bloom", "wine");
  assert.equal(doneB?.met, true);
  assert.equal(doneB?.fill, 1);
  assert.equal(doneB?.build, true);
  assert.equal(doneB?.hatch, false);
  assert.equal(rowMemo(row("B", 1.82, 1.82, "Low", "tissue"), "Needed · Petiole says Low"), "Skip");
  assert.equal(stripModel(row("Zn", 0, 0, "Low", "tissue"), "Bloom", "wine"), null);
  assert.equal(stripModel(row("Ca", 0, 0, "Low", "soil"), "Bloom", "wine"), null);
  assert.equal(stripModel(row("Fe", 2, 0, "Low", "tissue"), "Bloom", "wine"), null);
  assert.equal(stripModel(row("B", 1, 0, "Fine", "tissue"), "Bloom", "wine"), null);
});

test("the stage card carries the same strips and skips a row with none", () => {
  memory();
  const seed = blankField({
    id: "f", name: "Block", rows: 2, vinesPerRow: 2, vineFt: 6, rowFt: 10, headlandFt: 0,
    lat: 33.4, lon: -112, weatherZip: "85001", now: "2026-06-01T12:00:00.000Z",
  });
  seed.acresOverride = 1.82;
  let doc = step(null, { id: "create", fieldId: "f", type: "field.create", doc: seed, baseVersion: 0 });
  doc = step(doc, {
    id: "va", fieldId: "f", type: "varietal.create", baseVersion: 0,
    varietal: freshVarietal({ id: "v0", name: "Cabernet", color: "#7a1f2b", use: "wine" }),
    cells: [{ r: 1, v: 1, before: "" }],
  });
  const card = stageCard(doc, 2026, "Bloom");
  assert.ok(card);
  const by = (nutrient: string) => card.rows.find((item) => item.nutrient === nutrient);
  assert.equal(by("N")?.strip?.hatch, false);
  assert.equal(by("N")?.strip?.fill, 0);
  // QF-6: P, K, and Mg have no removal amount until a yield is saved.
  for (const nutrient of ["P", "K", "Mg"] as const) {
    assert.equal(by(nutrient)?.strip ?? null, null, nutrient);
  }
  assert.equal(by("K")?.memo, "Skip");
  assert.equal(by("Ca")?.strip ?? null, null);
  assert.equal(by("Zn")?.strip ?? null, null);
  const micro = card.rows.find((item) => item.key === "micros");
  assert.equal(micro?.strip, null);
  const report: LabReport = {
    id: "b", fieldId: "f", scopeId: "field", kind: "tissue", tissue: "petiole", timing: "bloom",
    date: "2026-05-20", lab: "Lab", method: "", depth: "", fileName: "", fileData: "",
    savedAt: "2026-05-20T00:00:00.000Z", results: [{ nutrient: "B", value: "10", unit: "ppm" }],
  };
  saveReport(report);
  const withB = stageCard(doc, 2026, "Bloom");
  const boron = withB?.rows.find((item) => item.nutrient === "B");
  assert.equal(boron?.strip?.build, true);
  assert.equal(boron?.strip?.hatch, false);
  assert.match(boron?.memo ?? "", /Spray now/);
  const fieldB = seasonTable(doc, "field", 2026).find((item) => item.nutrient === "B");
  assert.ok(fieldB && (fieldB.plannedLb ?? 0) > 0);
  const before = appliedElemental(doc, "field", "B", 2026).lb;
  doc.sprays = [{
    id: "spray-b", date: "2026-05-21", time: "06:00", product: "Solubor", target: "Spray", phiDays: 0, reiHours: 0, varietalId: "", note: "",
    nutrients: { B: 453.59237 }, sentAcres: 1.82,
  }];
  assert.ok(Math.abs(foliarBoronLb(doc, "field", 2026) - 1) < 0.01);
  assert.ok(Math.abs(appliedElemental(doc, "field", "B", 2026).lb - before - 1) < 0.01);
  doc.sprays = [{
    id: "spray-n", date: "2026-05-21", time: "06:00", product: "Urea", target: "Spray", phiDays: 0, reiHours: 0, varietalId: "", note: "",
    nutrients: { N: 453.59237 }, sentAcres: 1.82,
  }];
  assert.equal(appliedElemental(doc, "field", "N", 2026).lb, 0);
  const bloom = stageLine(doc, "field", 2026, "Bloom", "B");
  assert.match(bloom?.memo ?? "", /Spray now/);
});
