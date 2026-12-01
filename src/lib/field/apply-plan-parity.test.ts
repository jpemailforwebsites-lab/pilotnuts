import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { blankField } from "./doc.ts";
import { applyOp } from "./ops.ts";
import { freshVarietal } from "./season.ts";
import { acreFigures, formatMass, seasonAcreLines } from "./nutrient-ledger.ts";
import { appliedRead } from "./nutrient-ledger.ts";
import { formatPlanShown, formatScopeTotal, planFact, scopeSummary, seasonTable } from "./season-plan.ts";
import type { FieldDoc, Op } from "./types.ts";

function step(doc: FieldDoc | null, op: Op): FieldDoc {
  const next = applyOp(doc, op);
  if (!next.ok) throw new Error(`${op.type}: ${next.reason}`);
  return next.doc;
}

function block(): FieldDoc {
  const seed = blankField({
    id: "f", name: "Block", rows: 2, vinesPerRow: 2, vineFt: 6, rowFt: 10, headlandFt: 0,
    lat: 34, lon: -120, elevationFt: 100, weatherZip: "93446", timezone: "America/Los_Angeles", property: "Ranch", now: "2026-03-01T12:00:00.000Z",
  });
  seed.acresOverride = 1.82;
  let doc = step(null, { id: "create", fieldId: "f", type: "field.create", doc: seed, baseVersion: 0 });
  doc = step(doc, {
    id: "cab", fieldId: "f", type: "varietal.create", baseVersion: 0,
    varietal: freshVarietal({ id: "cab", name: "Cabernet", color: "#7a1f2b" }),
    cells: [{ r: 1, v: 1, before: "" }, { r: 1, v: 2, before: "" }],
  });
  doc = step(doc, {
    id: "mer", fieldId: "f", type: "varietal.create", baseVersion: 0,
    varietal: freshVarietal({ id: "mer", name: "Merlot", color: "#5a2a44" }),
    cells: [{ r: 2, v: 1, before: "" }],
  });
  for (let i = 0; i < doc.states.length; i += 1) if (doc.states[i] !== "black") doc.states[i] = "live";
  doc.fertilizers = [{
    id: "compost", date: "2026-05-01", product: "Compost", lbNPerAcre: 10, varietalId: "", note: "",
    nutrients: { N: 18.2 },
  }];
  doc.sprays = [{
    id: "kelp", date: "2026-06-01", product: "Kelp", target: "", phiDays: 0, reiHours: 0, varietalId: "", note: "",
    nutrients: { N: 18.2 }, time: "06:00", sentAcres: 1.82,
  }];
  return doc;
}

test("whole-field soil nitrogen matches Plan at 10 lb/ac, and phosphorus is not the placeholder cap", () => {
  const doc = block();
  const soil = seasonAcreLines(doc, "soil", "field", 2026);
  const n = soil.find((row) => row.nutrient === "N")!;
  const plan = seasonTable(doc, "field", 2026).find((row) => row.nutrient === "N")!;
  assert.equal(formatMass(n.planned, "lb"), "10");
  assert.equal(formatMass(n.applied, "lb"), "10");
  assert.equal(formatMass(n.left, "lb"), "0");
  assert.equal(n.over, null);
  assert.ok(n.plannedTotal != null && Math.abs(n.plannedTotal - 10 * scopeSummary(doc, "field").acres) < 1e-9);
  assert.equal(n.plannedTotal, plan.plannedLb);
  assert.equal(n.appliedTotal, appliedRead(doc, "soil", "field", "N", 2026).amount);
  const p = soil.find((row) => row.nutrient === "P")!;
  const planP = seasonTable(doc, "field", 2026).find((row) => row.nutrient === "P")!;
  assert.equal(formatMass(p.planned, "lb"), "—"); // QF-6: no guessed yield
  assert.equal(p.plannedTotal, planP.plannedLb);
  assert.equal(formatMass(p.left, "lb"), "—"); // QF-6
  assert.notEqual(formatMass(p.appliedTotal, "lb"), "36.4");
});

test("a varietal rate matches Plan, and several chips are the acre-weighted totals", () => {
  const doc = block();
  const cabAcres = scopeSummary(doc, "cab").acres;
  const merAcres = scopeSummary(doc, "mer").acres;
  const cabPlan = seasonTable(doc, "cab", 2026).find((row) => row.nutrient === "N")!;
  const merPlan = seasonTable(doc, "mer", 2026).find((row) => row.nutrient === "N")!;
  const cab = seasonAcreLines(doc, "soil", "cab", 2026).find((row) => row.nutrient === "N")!;
  const both = seasonAcreLines(doc, "soil", ["cab", "mer"], 2026).find((row) => row.nutrient === "N")!;
  assert.equal(cab.planned, cabPlan.plannedLb == null ? null : cabPlan.plannedLb / cabAcres);
  assert.equal(formatMass(cab.planned, "lb"), "10");
  assert.equal(cab.applied, 10);
  const planned = (cabPlan.plannedLb ?? 0) + (merPlan.plannedLb ?? 0);
  assert.ok(Math.abs((both.planned ?? 0) - planned / (cabAcres + merAcres)) < 1e-9);
  assert.ok(Math.abs((both.applied ?? 0) - 10) < 1e-9);
});

test("foliar planned is unset, applied stays on the foliar ledger, and over is not clamped", () => {
  const doc = block();
  const foliar = seasonAcreLines(doc, "foliar", "field", 2026).find((row) => row.nutrient === "N")!;
  assert.equal(foliar.planned, null);
  assert.equal(foliar.left, null);
  assert.equal(formatMass(foliar.applied, "g"), "10");
  assert.equal(foliar.appliedTotal, 18.2);
  const over = acreFigures(18.2, 20, 1.82);
  assert.equal(over.left, 0);
  assert.ok(over.over != null && over.over > 0);
  const zero = acreFigures(0, 0, 1.82);
  assert.equal(zero.planned, 0);
  assert.equal(zero.left, 0);
  assert.equal(formatMass(zero.planned, "lb"), "0");
});

test("Apply no longer reads the placeholder cap or the rail pace chart", () => {
  const apply = readFileSync(new URL("../../components/apply/FoliarBudget.tsx", import.meta.url), "utf8");
  const plan = readFileSync(new URL("../../components/field/plan-screen.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(apply, /budgetRow|capsPerAcre|paceStageAmounts|capFactor|paceFor/);
  assert.match(apply, /seasonAcreLines/);
  assert.match(apply, /fb-detail/);
  assert.doesNotMatch(apply, /not an allowance|fb-pendbar| by stage/);
  assert.match(apply, /lb\/ac/);
  assert.match(plan, /seasonScopeFigures/);
  assert.match(plan, /PACE\[props\.nutrient\]\.tap/);
  assert.doesNotMatch(plan, /Season graph|not an allowance/);
  assert.equal(plan.split("<section").length - 1, 1);
});

test("Apply and Plan soil rows print the same N, K, and boron", () => {
  const doc = block();
  const lines = seasonAcreLines(doc, "soil", "field", 2026);
  const table = seasonTable(doc, "field", 2026);
  for (const nutrient of ["N", "K", "B"] as const) {
    const line = lines.find((row) => row.nutrient === nutrient)!;
    const plan = table.find((row) => row.nutrient === nutrient)!;
    const acres = scopeSummary(doc, "field").acres;
    const perAcre = plan.plannedLb == null ? null : plan.plannedLb / acres;
    assert.equal(formatPlanShown(line.planned, nutrient), formatPlanShown(perAcre, nutrient));
    assert.equal(formatScopeTotal(line.plannedTotal, nutrient, acres), formatScopeTotal(plan.plannedLb, nutrient, acres));
  }
  assert.equal(formatPlanShown(lines.find((row) => row.nutrient === "N")!.planned, "N"), "10");
  assert.equal(formatPlanShown(lines.find((row) => row.nutrient === "K")!.planned, "K"), "—"); // QF-6
  assert.equal(formatPlanShown(lines.find((row) => row.nutrient === "B")!.planned, "B"), "0");
  const lowB = planFact({
    nutrient: "B",
    crop: "wine",
    own: null,
    level: "Low",
    from: "tissue",
    yieldTons: 3,
    yieldLabel: "3 t/ac · your starting point",
  });
  assert.equal(formatPlanShown(lowB.lbPerAc, "B"), "16");
  assert.equal(formatScopeTotal(18.2, "N", 1.82), "18.2 lb on 1.82 ac");
  const apply = readFileSync(new URL("../../components/apply/FoliarBudget.tsx", import.meta.url), "utf8");
  const planSrc = readFileSync(new URL("../../components/field/plan-screen.tsx", import.meta.url), "utf8");
  assert.match(apply, /formatPlanShown/);
  assert.match(planSrc, /formatPlanShown/);
  assert.match(apply, /formatScopeTotal/);
  assert.match(planSrc, /formatScopeTotal/);
});
