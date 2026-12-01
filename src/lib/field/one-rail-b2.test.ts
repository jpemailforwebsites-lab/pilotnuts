import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import test from "node:test";
import { BUDGET, budgetRow, MACRO, MICRO } from "./budget.ts";
import * as stageApi from "./budget-stage.ts";
import { GRAPE_RAIL, paceFor, paceOf, railIssue, stageNames, type RailPack } from "./rail.ts";

const BERRY: RailPack = {
  id: "test-berry-pace",
  stages: [
    { name: "Rest", bbchFrom: 0, bbchTo: 9 },
    { name: "Leaf", bbchFrom: 10, bbchTo: 59 },
    { name: "Flower", bbchFrom: 60, bbchTo: 69 },
    { name: "Fruit", bbchFrom: 70, bbchTo: 89 },
  ],
  aliases: {},
  pace: { N: [0.1, 0.4, 0.7, 1], K: [0, 0.2, 0.6, 1] },
};

test("B2 grape rail has no pace table; a pack that brings its own pace still validates", () => {
  assert.equal(railIssue(GRAPE_RAIL), null);
  assert.equal(GRAPE_RAIL.pace, undefined);
  for (const nutrient of [...MACRO, ...MICRO]) {
    for (const stage of stageNames(GRAPE_RAIL)) assert.equal(paceOf(GRAPE_RAIL, stage, nutrient), null, `${nutrient} ${stage}`);
  }
  assert.equal(paceOf(GRAPE_RAIL, "Lag", "N"), null);
});

test("B2 per-route Left is the cap minus applied; grape pace is not a limit", () => {
  for (const kind of ["foliar", "soil"] as const) {
    for (const nutrient of [...MACRO, ...MICRO]) {
      const cap = BUDGET[kind].capsPerAcre[nutrient] * 2;
      const supplied = budgetRow(kind, 1, nutrient, 2, 1);
      assert.equal(supplied.expected, cap, `${kind} ${nutrient}`);
      for (const stage of stageNames(GRAPE_RAIL)) {
        const row = budgetRow(kind, paceOf(GRAPE_RAIL, stage, nutrient), nutrient, 2, 1);
        assert.equal(row.expected, null, `${kind} ${nutrient} ${stage}`);
        assert.equal(row.left, cap - 1, `${kind} ${nutrient} ${stage}`);
        assert.equal(row.cap, cap);
      }
    }
  }
});

test("B2 a non-grape pack with a different stage list budgets on its own pace", () => {
  assert.equal(railIssue(BERRY), null);
  assert.equal(budgetRow("soil", paceOf(BERRY, "Flower", "N"), "N", 1).expected, 0.7 * BUDGET.soil.capsPerAcre.N);
  assert.equal(paceOf(BERRY, "Bloom", "N"), null);
  assert.equal(paceOf(BERRY, "Leaf", "Zn"), null);
  assert.equal(paceFor(BERRY, [{ stage: "Rest", acres: 1 }, { stage: "Fruit", acres: 3 }], "K"), 0.75);
  assert.match(railIssue({ ...BERRY, pace: { N: [0, 1] } }) ?? "", /one value per stage/);
  assert.match(railIssue({ ...BERRY, pace: { N: [0.5, 0.4, 0.7, 1] } }) ?? "", /climb/);
});

test("B2 a field view is the acre-weighted pace of its varietals (Section 9a)", () => {
  assert.equal(paceFor(GRAPE_RAIL, [{ stage: "Bloom", acres: 1 }, { stage: "Set", acres: 3 }], "N"), null);
  assert.equal(paceFor(GRAPE_RAIL, [{ stage: "Bloom", acres: 1 }, { stage: "Set", acres: 1 }], "Fe"), null);
  assert.equal(paceFor(GRAPE_RAIL, [], "N"), null);
});

test("B2 the stage is read only from the varietal; the old per-field reader is gone", () => {
  assert.equal("readBudgetStage" in stageApi, false);
  assert.equal("writeBudgetStage" in stageApi, false);
  const dir = new URL("../../components/field/", import.meta.url);
  const writers: string[] = [];
  for (const name of readdirSync(dir)) {
    if (!/\.tsx?$/.test(name)) continue;
    const text = readFileSync(new URL(name, dir), "utf8");
    assert.equal(text.includes("BudgetStage("), false, name);
    if (/import \{[^}]*\bsetStage\b[^}]*\} from "@\/lib\/field\/budget-stage"/.test(text)) writers.push(name);
  }
  assert.deepEqual(writers, []);
  const unit = readFileSync(new URL("./soil-unit.ts", import.meta.url), "utf8");
  assert.equal(unit.includes("    stage: stagesText(doc, ids),"), true);
});
