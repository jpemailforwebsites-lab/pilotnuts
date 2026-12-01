import assert from "node:assert/strict";
import test from "node:test";
import { planFact, PK_BUILD_OXIDE_PER_PPM, PK_REMOVAL_LB_PER_TON } from "./season-plan.ts";

const YIELD = { yieldLabel: "5 t/ac", yieldKnown: true as const };

test("5 t/ac with K 320 gives K 0 (high soil ×0)", () => {
  const fact = planFact({ nutrient: "K", crop: "wine", own: null, level: "High", from: "soil", yieldTons: 5, soilPpm: 320, ...YIELD });
  assert.equal(fact.lbPerAc, 0);
  assert.match(fact.basis, /×0/);
});

test("optimum soil gives removal × yield", () => {
  const p = planFact({ nutrient: "P", crop: "wine", own: null, level: "Fine", from: "soil", yieldTons: 5, soilPpm: 7, ...YIELD });
  assert.ok(p.lbPerAc != null && Math.abs(p.lbPerAc - 5 * PK_REMOVAL_LB_PER_TON.P) < 1e-9);
  assert.match(p.basis, /optimum/);
  const k = planFact({ nutrient: "K", crop: "wine", own: null, level: "Fine", from: "soil", yieldTons: 5, soilPpm: 150, ...YIELD });
  assert.ok(k.lbPerAc != null && Math.abs(k.lbPerAc - 5 * PK_REMOVAL_LB_PER_TON.K) < 1e-9);
  assert.match(k.basis, /optimum/);
});

test("low soil adds build-up to the removal", () => {
  const p = planFact({ nutrient: "P", crop: "wine", own: null, level: "Low", from: "soil", yieldTons: 5, soilPpm: 4, ...YIELD });
  const pBuild = (6 - 4) * PK_BUILD_OXIDE_PER_PPM.P;
  assert.ok(p.lbPerAc != null && Math.abs(p.lbPerAc - (5 * PK_REMOVAL_LB_PER_TON.P + pBuild)) < 1e-9);
  const k = planFact({ nutrient: "K", crop: "wine", own: null, level: "Low", from: "soil", yieldTons: 5, soilPpm: 80, ...YIELD });
  const kBuild = (100 - 80) * PK_BUILD_OXIDE_PER_PPM.K;
  assert.ok(k.lbPerAc != null && Math.abs(k.lbPerAc - (5 * PK_REMOVAL_LB_PER_TON.K + kBuild)) < 1e-9);
});

test("a Low petiole still overrides the soil class", () => {
  const p = planFact({ nutrient: "P", crop: "wine", own: null, level: "Low", from: "tissue", yieldTons: 5, soilPpm: 7, ...YIELD });
  assert.equal(p.lbPerAc, 15);
  const k = planFact({ nutrient: "K", crop: "wine", own: null, level: "Low", from: "tissue", yieldTons: 5, soilPpm: 320, ...YIELD });
  assert.equal(k.lbPerAc, 100);
  assert.equal(k.basis, "Petiole says Low · 100 lb/ac");
  assert.notEqual(k.sentence, "uptake problem, not supply");
});
