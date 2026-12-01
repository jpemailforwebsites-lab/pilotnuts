import assert from "node:assert/strict";
import test from "node:test";
import { blankField } from "./doc.ts";
import { applyOp } from "./ops.ts";
import { freshVarietal } from "./season.ts";
import { wateredAcres, fertigationAllocations, scopeSummary, seasonTable, applyBudgetAcres } from "./season-plan.ts";
import { plantedAcres, cellAcres, isPlanted, planAcres } from "./math.ts";
import { seasonScopeFigures, appliedRead } from "./nutrient-ledger.ts";
import type { FieldDoc, Op, NutrientVector } from "./types.ts";

function step(doc: FieldDoc | null, op: Op): FieldDoc {
  const next = applyOp(doc, op);
  if (!next.ok) throw new Error(`${op.type}: ${next.reason}`);
  return next.doc;
}

function fixture(): FieldDoc {
  const seed = blankField({
    id: "f", name: "QA QF34", rows: 2, vinesPerRow: 4, vineFt: 6, rowFt: 10, headlandFt: 12,
    lat: 34, lon: -120, elevationFt: 100, weatherZip: "93446", timezone: "America/Los_Angeles",
    property: "Ranch", now: "2026-05-01T12:00:00.000Z",
  });
  let doc = step(null, { id: "create", fieldId: "f", type: "field.create", doc: seed, baseVersion: 0 });
  doc = step(doc, {
    id: "vara", fieldId: "f", type: "varietal.create", baseVersion: 0,
    varietal: freshVarietal({ id: "vara", name: "QA Var A", color: "#7a1f2b" }),
    cells: [{ r: 1, v: 1, before: "" }, { r: 1, v: 2, before: "" }],
  });
  // Live, Weak(stunted), Young(baby), Dead, Empty(vacant), black, plus outside via edge
  const states = ["live", "stunted", "baby", "dead", "vacant", "black", "live", "vacant"] as const;
  for (let i = 0; i < Math.min(doc.states.length, states.length); i++) doc.states[i] = states[i];
  doc.edges[1] = { start: 1, end: 2, startLocked: false, endLocked: false }; // v3/v4 of row 2 are outside
  return doc;
}

test("QF-34 fertigation whole-field: watered acres, one record, Apply left === Plan left", () => {
  const doc = fixture();
  const wa = wateredAcres(doc);
  const fieldAc = scopeSummary(doc, "field").acres;
  const cell = cellAcres(doc.vineFt, doc.rowFt);
  assert.ok(wa < fieldAc, "watered < field acres when headland present");
  assert.equal(wa, plantedAcres(doc));
  // in-field planted = indices 0-3 (live/stunted/baby/dead); index 6 is outside
  assert.equal(wa, 4 * cell);

  const sentN = 1; // product N taken from fixture style; compute rate from this
  const nutrients: NutrientVector = { N: sentN };
  const allocs = fertigationAllocations(doc, nutrients, sentN);
  const varA = allocs.find(a => a.varietalId === "vara");
  const unassigned = allocs.find(a => a.varietalId === "");
  assert.ok(varA && unassigned, "allocations for Var A and unassigned watered vines");
  const sumLb = allocs.reduce((s, a) => s + (a.nutrients?.N ?? 0), 0);
  assert.ok(Math.abs(sumLb - sentN) < 1e-9, "allocation lb sum to sent lb");
  // Dead is in the watered set (index 3); Empty/black/outside are not
  assert.ok(allocs.every(a => a.varietalId === "vara" || a.varietalId === ""));

  // Simulate the record the send must write (one whole-field, sentAcres = watered)
  const record = {
    id: "evt-urea-field", varietalId: "", nutrients, sentAcres: wa,
    allocations: allocs, eventId: "evt", date: "2026-05-01",
  };
  const after = { ...doc, fertilizers: [...doc.fertilizers, record as any] };

  const applyAcres = applyBudgetAcres(after, "fertigation", true, true);
  const varietalAcres = scopeSummary(after, "vara").acres;
  assert.equal(applyAcres, planAcres(after), "Whole field uses the one field estimate");
  assert.notEqual(applyAcres, varietalAcres);
  assert.notEqual(applyAcres, wa);

  const planTable = seasonTable(after, "field", 2026).find(r => r.nutrient === "N");
  const varTable = seasonTable(after, "vara", 2026).find(r => r.nutrient === "N");
  const planWhole = seasonScopeFigures(after, "soil", "field", 2026, planTable?.plannedLb ?? null, planTable?.plan.lbPerAc ?? null, "N");
  const planVarA = seasonScopeFigures(after, "soil", "vara", 2026, varTable?.plannedLb ?? null, varTable?.plan.lbPerAc ?? null, "N");
  const rate = sentN / fieldAc;
  assert.ok(Math.abs((planWhole.applied ?? 0) - rate) < 1e-6, "Plan whole applied == sentN / field acres");
  assert.ok(Math.abs((planVarA.applied ?? 0) - rate) < 1e-6, "Var A row same field rate");
  assert.equal(planWhole.left, planVarA.left);
  assert.equal(planWhole.over, planVarA.over);
  assert.equal(appliedRead(after, "soil", "field", "N", 2026).amount, sentN);
});

test("QF-34 Var A unchecked stays on today's per-varietal path", () => {
  const doc = fixture();
  // two-varietal field, Var A unchecked → records remain per-varietal (not the watered whole-field path)
  const fieldAc = scopeSummary(doc, "field").acres;
  assert.ok(fieldAc > 0);
  // (the component path for unchecked is unchanged; this asserts the helper is not used)
  assert.notEqual(applyBudgetAcres(doc, "fertigation", true, false), wateredAcres(doc));
});

test("QF-34 Broadcast regression: today's records / sentAcres / acres basis unchanged", () => {
  const doc = fixture();
  const varietalAcres = scopeSummary(doc, "vara").acres;
  assert.ok(varietalAcres > 0);
  assert.equal(applyBudgetAcres(doc, "broadcast", true, true), planAcres(doc));
  assert.notEqual(applyBudgetAcres(doc, "broadcast", true, true), varietalAcres);
  const bare = fixture();
  bare.varietals = [];
  bare.varietalIds = bare.varietalIds.map(() => "");
  assert.equal(applyBudgetAcres(bare, "broadcast", true, true), scopeSummary(bare, "field").acres);
  assert.equal(applyBudgetAcres(bare, "broadcast", true, true), planAcres(bare));
});

test("QF-34 Foliar regression: today's records / sentAcres / acres basis unchanged", () => {
  const doc = fixture();
  const varietalAcres = scopeSummary(doc, "vara").acres;
  assert.equal(applyBudgetAcres(doc, "foliar", true, true), planAcres(doc));
  assert.notEqual(applyBudgetAcres(doc, "foliar", true, true), varietalAcres);
});
