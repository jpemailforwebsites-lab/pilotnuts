import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const SRC = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

test("Insight lock card text matches the approved mock", () => {
  const card = readFileSync(join(SRC, "components", "insight", "InsightLockCard.tsx"), "utf8");
  assert.ok(card.includes("Unlock Insight to see everything."));
  assert.ok(card.includes("Tap here to unlock"));
  assert.ok(card.includes("insight-lock-btn"));
});

test("Apply and Plan blur only rows after Nitrogen when locked", () => {
  const foliar = readFileSync(join(SRC, "components", "apply", "FoliarBudget.tsx"), "utf8");
  assert.ok(foliar.includes("insight-blur-rows"));
  assert.ok(foliar.includes("insightUnlocked === false"));
  assert.ok(foliar.includes('r.nutrient !== "N"'));
  assert.ok(foliar.includes("<InsightLockCard"));

  const plan = readFileSync(join(SRC, "components", "field", "plan-screen.tsx"), "utf8");
  assert.ok(plan.includes("insightLocked"));
  assert.ok(plan.includes("insight-blur-rows"));
  assert.ok(plan.includes("<InsightLockCard"));
});

test("Unlock button writes the existing Insight flag", () => {
  const app = readFileSync(join(SRC, "components", "field", "field-app.tsx"), "utf8");
  assert.ok(app.includes("writeInsightUnlocked(userId, true)"));
  assert.ok(app.includes("insightUnlocked={insightUnlocked}"));
  assert.ok(app.includes("onUnlock={onUnlock}"));
});
