import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const SRC = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

test("Old upgrade panel is removed from Plan and Apply", () => {
  const plan = readFileSync(join(SRC, "components", "field", "plan-screen.tsx"), "utf8");
  const apply = readFileSync(join(SRC, "components", "apply", "ApplyComposer.tsx"), "utf8");
  assert.ok(!plan.includes("SneakCard"));
  assert.ok(!plan.includes("Your vineyard's nutrient plan"));
  assert.ok(!apply.includes("SneakCard"));
  assert.ok(!apply.includes("Log every spray against your plan"));
});

test("New Insight lock card remains and is conditional on unlocked", () => {
  const plan = readFileSync(join(SRC, "components", "field", "plan-screen.tsx"), "utf8");
  const foliar = readFileSync(join(SRC, "components", "apply", "FoliarBudget.tsx"), "utf8");
  assert.ok(plan.includes("<InsightLockCard"));
  assert.ok(plan.includes("insightUnlocked === false"));
  assert.ok(foliar.includes("<InsightLockCard"));
  assert.ok(foliar.includes("insightUnlocked === false"));
});

test("Insight switch clears the lock", () => {
  const app = readFileSync(join(SRC, "components", "field", "field-app.tsx"), "utf8");
  assert.ok(app.includes("writeInsightUnlocked(userId, true)"));
  assert.ok(app.includes("setInsightUnlocked(true)"));
});
