import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const baby = readFileSync(new URL("../../components/field/baby-plan.tsx", import.meta.url), "utf8");
const foliar = readFileSync(new URL("../../components/apply/FoliarBudget.tsx", import.meta.url), "utf8");

test("BabyRows Left cell shows met-stack only when met, Over alone when overLook", () => {
  assert.match(baby, /sp-left">{met \? \(/);
  assert.match(baby, /: overLook \? \(/);
  assert.match(baby, /<small className="sp-over">\+{ozVineText\(overOz\)} over<\/small>/);
  assert.doesNotMatch(baby, /sp-left">{met \|\| overLook \? \(/);
  assert.doesNotMatch(baby, /met-stack[\s\S]*?{overLook \? <small className="sp-over">/);
});

test("FoliarBudget baby Year 1 Left cell shows met-stack only when met, Over alone when overLook", () => {
  assert.match(foliar, /sp-left">{met \? \(/);
  assert.match(foliar, /: overLook \? \(/);
  assert.match(foliar, /<small className="sp-over">\+{ozVineText\(overOz\)} over<\/small>/);
  assert.doesNotMatch(foliar, /sp-left">{met \|\| overLook \? \(/);
  const babyBlock = foliar.slice(foliar.indexOf("if (baby && babyVarietal"), foliar.indexOf("const cold ="));
  assert.doesNotMatch(babyBlock, /met \|\| overLook \? \(/);
});

test("mature BudgetRow builds metRead only when met, and Over alone is the overLook path", () => {
  assert.match(foliar, /const metRead = met \? metParts\(line\?\.appliedTotal, props\.nutrient, props\.acres\) : null;/);
  assert.doesNotMatch(foliar, /const metRead = met \|\| overLook \?/);
  assert.match(foliar, /!props\.windowOnly && !metFace && rateOver \? <small className="fb-over">/);
  const babyBlock = foliar.slice(foliar.indexOf("if (baby && babyVarietal"), foliar.indexOf("const cold ="));
  assert.match(babyBlock, /: overLook \? \(/);
  assert.doesNotMatch(babyBlock, /met \|\| overLook \? \(/);
});
