import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { budgetBlocks, reportQuery } from "./data-reports.ts";
import { blankField } from "./doc.ts";
import { appliedAcreRate, seasonScopeFigures } from "./nutrient-ledger.ts";
import { appliedElemental, formatPlanShown, planFact, scopeSummary, seasonTable } from "./season-plan.ts";
import { freshVarietal } from "./season.ts";
import type { FieldDoc } from "./types.ts";

function field(acres: number): FieldDoc {
  const doc = blankField({
    id: "f", name: "Block", rows: 2, vinesPerRow: 2, vineFt: 6, rowFt: 10, headlandFt: 0,
    lat: 33.4, lon: -112, weatherZip: "85001", now: "2026-06-01T12:00:00.000Z",
  });
  doc.acresOverride = acres;
  return doc;
}

test("whole-field send: same lb/ac on field and varietal scopes", () => {
  const doc = field(0.475);
  doc.varietals = [freshVarietal({ id: "cab", name: "QA Cab", color: "#7a1f2b", use: "wine" })];
  doc.fertilizers = [{
    id: "send", date: "2026-05-01", product: "QA Mix 12-4-8", lbNPerAcre: 0, varietalId: "", note: "",
    nutrients: { N: 0.3 },
  }];
  const expectRate = 0.3 / 0.475;
  const fieldRate = appliedAcreRate(doc, "soil", "field", "N", 2026).rate;
  const cabRate = appliedAcreRate(doc, "soil", "cab", "N", 2026).rate;
  assert.ok(fieldRate != null && Math.abs(fieldRate - expectRate) < 1e-9);
  assert.ok(cabRate != null && Math.abs(cabRate - expectRate) < 1e-9);
  const n = seasonTable(doc, "field", 2026).find((row) => row.nutrient === "N")!;
  const shown = seasonScopeFigures(doc, "soil", "cab", 2026, n.plannedLb, n.plan.lbPerAc, "N").applied;
  assert.ok(shown != null && Math.abs(shown - expectRate) < 1e-9);
});

test("no-varietal field: Plan and Apply share seasonTable planned numbers", () => {
  const doc = field(0.48);
  const screen = readFileSync(new URL("../../components/field/plan-screen.tsx", import.meta.url), "utf8");
  assert.match(screen, /isWhole && varietalTables\.length > 0/);
  const table = seasonTable(doc, "field", 2026);
  const row = (nutrient: "N" | "P" | "K" | "Mg") => table.find((item) => item.nutrient === nutrient)!;
  assert.equal(row("N").plan.lbPerAc, 10);
  assert.match(row("N").plan.basis, /starter 10 lb\/ac/);
  assert.equal(row("P").plan.lbPerAc, null);
  assert.equal(row("K").plan.lbPerAc, null);
  assert.equal(row("Mg").plan.lbPerAc, null);
  const plan = seasonScopeFigures(doc, "soil", "field", 2026, row("N").plannedLb, row("N").plan.lbPerAc, "N").planned;
  assert.equal(plan, row("N").plan.lbPerAc);
  const planP = seasonScopeFigures(doc, "soil", "field", 2026, row("P").plannedLb, row("P").plan.lbPerAc, "P").planned;
  assert.equal(planP, null);
});

test("a low petiole plans 100 even when soil K is high", () => {
  const high = planFact({
    nutrient: "K", crop: "wine", own: null, level: "Low", from: "tissue",
    yieldTons: 4, yieldKnown: true, yieldLabel: "4 t/ac", soilPpm: 320,
  });
  assert.equal(high.lbPerAc, 100);
  assert.equal(high.basis, "Petiole says Low · 100 lb/ac");
  assert.equal(high.from, "tissue");
  assert.notEqual(high.sentence, "uptake problem, not supply");
  const optimum = planFact({
    nutrient: "K", crop: "wine", own: null, level: "Low", from: "tissue",
    yieldTons: 4, yieldKnown: true, yieldLabel: "4 t/ac", soilPpm: 150,
  });
  assert.equal(optimum.lbPerAc, 100);
  assert.match(optimum.basis, /Petiole says Low/);
});

test("whole-field send: Plan and Data show the field rate, not the varietal rate", () => {
  const doc = field(0.475);
  doc.states = ["live", "live", "live", "live"];
  doc.varietalIds = ["cab", "cab", "", ""];
  doc.varietals = [freshVarietal({ id: "cab", name: "QA Cab", color: "#7a1f2b", use: "wine" })];
  doc.fertilizers = [{
    id: "send", date: "2026-05-01", product: "QA Mix 12-4-8", lbNPerAcre: 0, varietalId: "", note: "",
    nutrients: { N: 0.3 },
    allocations: [{ varietalId: "cab", share: 1, acres: 0.05, nutrients: { N: 0.3 } }],
  }];
  const rate = 0.3 / 0.475;
  const cabAcres = scopeSummary(doc, "cab").acres;
  const fieldAcres = scopeSummary(doc, "field").acres;
  assert.ok(cabAcres > 0 && cabAcres < fieldAcres);
  const cabLb = appliedElemental(doc, "cab", "N", 2026).lb;
  const fieldLb = appliedElemental(doc, "field", "N", 2026).lb;
  assert.ok(Math.abs(cabLb / cabAcres - rate) < 1e-9);
  assert.ok(Math.abs(fieldLb / fieldAcres - rate) < 1e-9);
  assert.ok(Math.abs(cabLb - 0.3) > 1e-6);
  const cabRow = seasonTable(doc, "cab", 2026).find((row) => row.nutrient === "N")!;
  const fieldRow = seasonTable(doc, "field", 2026).find((row) => row.nutrient === "N")!;
  assert.equal(formatPlanShown(cabRow.appliedLb / cabAcres, "N"), formatPlanShown(rate, "N"));
  assert.equal(formatPlanShown(fieldRow.appliedLb / fieldAcres, "N"), formatPlanShown(rate, "N"));
  const query = { doc, season: 2026, today: "2026-06-01" };
  const cabBlock = budgetBlocks(reportQuery({ ...query, scopeId: "cab" }))[0]!;
  const fieldBlocks = budgetBlocks(reportQuery({ ...query, scopeId: "field" }));
  assert.equal(fieldBlocks.map((block) => block.id).join(","), "cab");
  const shown = formatPlanShown(rate, "N");
  assert.equal(cabBlock.rows.find((row) => row.nutrient === "N")!.applied, shown);
  assert.equal(fieldBlocks[0]!.rows.find((row) => row.nutrient === "N")!.applied, shown);
  const apply = appliedAcreRate(doc, "soil", "cab", "N", 2026).rate;
  assert.ok(apply != null && Math.abs(apply - rate) < 1e-9);
});

test("no-varietal field: Data shows the field numbers, not an empty list", () => {
  const doc = field(0.48);
  const blocks = budgetBlocks(reportQuery({ doc, scopeId: "field", season: 2026, today: "2026-06-01" }));
  assert.equal(blocks.length, 1);
  assert.equal(blocks[0]!.id, "field");
  assert.equal(blocks[0]!.name, "Block");
  const row = (nutrient: string) => blocks[0]!.rows.find((item) => item.nutrient === nutrient)!;
  assert.equal(row("N").budget, "10");
  assert.equal(row("P").budget, "—");
  assert.equal(row("K").budget, "—");
  assert.equal(row("Mg").budget, "—");
  const planted = field(0.48);
  planted.states = ["live", "live", "live", "live"];
  planted.varietalIds = ["cab", "cab", "cab", "cab"];
  planted.varietals = [freshVarietal({ id: "cab", name: "QA Cab", color: "#7a1f2b", use: "wine" })];
  const listed = budgetBlocks(reportQuery({ doc: planted, scopeId: "field", season: 2026, today: "2026-06-01" }));
  assert.deepEqual(listed.map((block) => block.id), ["cab"]);
});
