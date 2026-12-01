import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { budgetBlocks, reportQuery } from "./data-reports.ts";
import { activeVarietals, blankField } from "./doc.ts";
import { appliedAcreRate, seasonScopeFigures } from "./nutrient-ledger.ts";
import { buildApplicationRecords, formatPlanShown, nutrientEffect, scopeSummary, seasonTable } from "./season-plan.ts";
import { freshVarietal } from "./season.ts";
import { basisForProduct } from "./stock.ts";

function read(path: string): string {
  return readFileSync(new URL(path, import.meta.url), "utf8");
}

function needsBasis(analysis: { P?: number; K?: number }, pkBasis: string | undefined): boolean {
  return basisForProduct(pkBasis as "elemental" | "oxide" | "unknown" | undefined) === "unknown" && !((analysis.P ?? 0) > 0 || (analysis.K ?? 0) > 0);
}

test("Set P and K basis hides when P or K values are entered", () => {
  const apply = read("../../components/apply/ApplyComposer.tsx");
  const lots = read("../../components/stock/ProductLotsSheet.tsx");
  const line = /basisForProduct\(bottle\.pkBasis\) === "unknown" && !\(\(bottle\.analysis\.P \?\? 0\) > 0 \|\| \(bottle\.analysis\.K \?\? 0\) > 0\)/;
  assert.match(apply, line);
  assert.match(lots, line);
  assert.match(apply, />Set P and K basis</);
  assert.match(lots, />Set P and K</);
  assert.equal(needsBasis({ P: 4, K: 8 }, "unknown"), false);
  assert.equal(needsBasis({ P: 4, K: 8 }, undefined), false);
  assert.equal(needsBasis({ P: 4 }, "unknown"), false);
  assert.equal(needsBasis({ K: 8 }, "unknown"), false);
  assert.equal(needsBasis({ P: 0, K: 0 }, "unknown"), true);
  assert.equal(needsBasis({ P: 4, K: 8 }, "elemental"), false);
  assert.equal(needsBasis({ P: 4, K: 8 }, "oxide"), false);
});

test("Whole field chip shows lb/ac over varietal acres", () => {
  const plan = read("../../components/field/plan-screen.tsx");
  assert.match(plan, /let totalAcres = 0/);
  assert.match(plan, /totalAcres \+= entry\.acres/);
  assert.match(plan, /const rate = totalAcres > 0 \? 1 \/ totalAcres : 0/);
  assert.match(plan, /const planned = plannedLb \* rate/);
  assert.match(plan, /const applied = appliedLb \* rate/);
  assert.match(plan, /const left = row\.leftLb != null && summary\.acres > 0 \? Math\.max\(0, row\.leftLb \/ summary\.acres\) : Math\.max\(0, planned - applied\)/);
  assert.match(plan, /return \{ figures: \{ planned, applied, left, over: planned - applied < 0 \? applied - planned : null \}, tags \}/);
  assert.doesNotMatch(plan, /planned: plannedLb, applied: appliedLb/);

  const doc = blankField({
    id: "f", name: "Block", rows: 5, vinesPerRow: 19, vineFt: 6, rowFt: 10, headlandFt: 0,
    lat: 33.4, lon: -112, weatherZip: "85001", now: "2026-06-01T12:00:00.000Z",
  });
  doc.acresOverride = 0.475;
  doc.states = Array.from({ length: 95 }, () => "live" as const);
  doc.varietalIds = Array.from({ length: 95 }, (_, index) => (index < 8 ? "cab" : index < 32 ? "zin" : ""));
  doc.varietals = [
    freshVarietal({ id: "cab", name: "QA Cab", color: "#7a1f2b", use: "wine" }),
    freshVarietal({ id: "zin", name: "QA Zin", color: "#5a2a44", use: "wine" }),
    { ...freshVarietal({ id: "old", name: "Gone", color: "#333", use: "wine" }), deletedAt: "2026-01-01T00:00:00.000Z" },
  ];
  const effect = nutrientEffect({
    form: "dry", unit: "lb", amount: 1.5, density: null, analysis: { N: 12 }, pkBasis: "elemental", route: "soil",
  });
  const built = buildApplicationRecords({
    eventId: "evt-chip",
    doc,
    route: "soil",
    date: "2026-05-01",
    varietalIds: [],
    lines: [{ id: "l", productId: "mix", product: "QA Mix", nutrients: effect.nutrients, containers: 1, quantity: 1.5, reiHours: 0, phiDays: 0 }],
  });
  assert.equal(built.ok, true);
  if (!built.ok) return;
  const saved = { ...doc, fertilizers: built.fertilizers };
  const fieldAcres = scopeSummary(saved, "field").acres;
  let plannedLb = 0;
  let appliedLb = 0;
  let totalAcres = 0;
  for (const item of activeVarietals(saved)) {
    const acres = scopeSummary(saved, item.id).acres;
    const vRow = seasonTable(saved, item.id, 2026).find((row) => row.nutrient === "N");
    if (!vRow) continue;
    const figures = seasonScopeFigures(saved, "soil", item.id, 2026, vRow.plannedLb, vRow.nHold?.recordId ? 0 : vRow.plan.lbPerAc, "N");
    plannedLb += (figures.planned ?? 0) * acres;
    appliedLb += (figures.applied ?? 0) * acres;
    totalAcres += acres;
  }
  assert.ok(Math.abs(totalAcres - 0.16) < 1e-9, `varietal acres ${totalAcres}`);
  assert.ok(fieldAcres > totalAcres);
  assert.equal(activeVarietals(saved).some((item) => item.id === "old"), false);
  const rate = totalAcres > 0 ? 1 / totalAcres : 0;
  const chip = appliedLb * rate;
  assert.equal(formatPlanShown(chip, "N"), "1.1");
  for (const id of ["cab", "zin"] as const) {
    const got = seasonScopeFigures(saved, "soil", id, 2026, null, null, "N").applied;
    assert.equal(formatPlanShown(got, "N"), "1.1");
  }
  assert.equal(formatPlanShown(appliedAcreRate(saved, "soil", "field", "N", 2026).rate, "N"), "1.1");
  assert.notEqual(formatPlanShown(appliedLb / fieldAcres, "N"), "1.1");
  const blocks = budgetBlocks(reportQuery({ doc: saved, scopeId: "field", season: 2026, today: "2026-06-01" }));
  assert.deepEqual(blocks.map((block) => block.id), ["cab", "zin"]);
  for (const block of blocks) assert.equal(block.rows.find((row) => row.nutrient === "N")!.applied, "1.1");
  const cabRow = seasonTable(saved, "cab", 2026).find((row) => row.nutrient === "N")!;
  const cabPlan = seasonScopeFigures(saved, "soil", "cab", 2026, cabRow.plannedLb, cabRow.nHold?.recordId ? 0 : cabRow.plan.lbPerAc, "N");
  assert.equal(formatPlanShown(plannedLb * rate, "N"), formatPlanShown(cabPlan.planned, "N"));
  const chipPlanned = plannedLb * rate;
  const chipApplied = appliedLb * rate;
  assert.equal(formatPlanShown(Math.max(0, chipPlanned - chipApplied), "N"), formatPlanShown(cabPlan.left, "N"));
});
