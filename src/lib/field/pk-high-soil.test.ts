import assert from "node:assert/strict";
import test from "node:test";
import { planFact } from "./season-plan.ts";

test("high soil K sets the budget to 0 even without a yield", () => {
  const fact = planFact({
    nutrient: "K",
    crop: "wine",
    own: null,
    level: null,
    from: "soil",
    yieldTons: null,
    soilPpm: 320,
    yieldKnown: false,
    yieldLabel: "not saved",
  });
  assert.equal(fact.lbPerAc, 0);
  assert.equal(fact.source, "test");
  assert.match(fact.basis, /×0/);
});
