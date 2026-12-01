import assert from "node:assert/strict";
import test from "node:test";
import { budgetBlocks, reportQuery } from "./data-reports.ts";
import { blankField } from "./doc.ts";
import { appliedAcreRate, seasonScopeFigures } from "./nutrient-ledger.ts";
import { appliedElemental, applyBudgetAcres, buildApplicationRecords, formatPlanShown, nutrientEffect, scopeSummary, seasonTable } from "./season-plan.ts";
import { freshVarietal } from "./season.ts";
import { planAcres } from "./math.ts";

test("whole-field send: lb/ac = product lb / total varietal acres", () => {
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
  ];
  const fieldAcres = scopeSummary(doc, "field").acres;
  const cabAcres = scopeSummary(doc, "cab").acres;
  const zinAcres = scopeSummary(doc, "zin").acres;
  const varietalAcres = cabAcres + zinAcres;
  assert.ok(Math.abs(varietalAcres - 0.16) < 1e-9, `varietal acres ${varietalAcres}`);
  assert.ok(fieldAcres - varietalAcres > 0.3, "acres outside the varietals");
  const effect = nutrientEffect({
    form: "dry", unit: "lb", amount: 1.5, density: null, analysis: { N: 12 }, pkBasis: "elemental", route: "soil",
  });
  assert.ok(Math.abs((effect.nutrients.N ?? 0) - 0.18) < 1e-9);
  const rate = 0.18 / 0.16;
  assert.ok(Math.abs(rate - 1.125) < 1e-9);
  for (const method of ["broadcast", "foliar", "fertigation"] as const) {
    assert.equal(applyBudgetAcres(doc, method, true, true), planAcres(doc), method);
  }
  const preview = (effect.nutrients.N ?? 0) / applyBudgetAcres(doc, "broadcast", true, true);
  assert.equal(formatPlanShown(preview, "N"), "0.38");
  const built = buildApplicationRecords({
    eventId: "evt-var-acres",
    doc,
    route: "soil",
    date: "2026-05-01",
    varietalIds: [],
    lines: [{ id: "l", productId: "mix", product: "QA Mix 12-0-0", nutrients: effect.nutrients, containers: 1, quantity: 1.5, reiHours: 0, phiDays: 0 }],
  });
  assert.equal(built.ok, true);
  if (!built.ok) return;
  assert.equal(built.fertilizers.length, 2);
  assert.equal(built.fertilizers.some((row) => !row.varietalId), false);
  assert.equal(built.fertilizers[0]?.lbNPerAcre, built.fertilizers[1]?.lbNPerAcre);
  assert.equal(built.fertilizers[0]?.lbNPerAcre, Math.round(rate * 100) / 100);
  assert.ok(Math.abs(built.fertilizers.reduce((sum, row) => sum + (row.nutrients?.N ?? 0), 0) - 0.18) < 1e-9);
  const saved = { ...doc, fertilizers: built.fertilizers };
  const shown = "1.1";
  for (const id of ["field", "cab", "zin"] as const) {
    const got = appliedAcreRate(saved, "soil", id, "N", 2026).rate;
    assert.ok(got != null && Math.abs(got - rate) < 1e-6, `${id} apply ${got}`);
    assert.equal(formatPlanShown(got, "N"), shown);
    if (id !== "field") {
      const acres = scopeSummary(saved, id).acres;
      const lb = appliedElemental(saved, id, "N", 2026).lb;
      assert.ok(Math.abs(lb / acres - rate) < 1e-6, `${id} plan ${lb}`);
      const row = seasonTable(saved, id, 2026).find((item) => item.nutrient === "N")!;
      assert.equal(formatPlanShown(row.appliedLb / acres, "N"), shown);
    }
    const row = seasonTable(saved, id === "field" ? "cab" : id, 2026).find((item) => item.nutrient === "N")!;
    const figures = seasonScopeFigures(saved, "soil", id, 2026, row.plannedLb, row.plan.lbPerAc, "N");
    assert.equal(formatPlanShown(figures.applied, "N"), shown, `${id} apply line`);
  }
  const blocks = budgetBlocks(reportQuery({ doc: saved, scopeId: "field", season: 2026, today: "2026-06-01" }));
  assert.deepEqual(blocks.map((block) => block.id), ["cab", "zin"]);
  for (const block of blocks) assert.equal(block.rows.find((row) => row.nutrient === "N")!.applied, shown);
});
