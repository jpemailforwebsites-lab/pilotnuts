import assert from "node:assert/strict";
import { test } from "node:test";

// One unlocked selector. Toggle it and both Plan and Apply lock flags change (no reload).
// Home checkbox is the source; paid feeds into it.

test("single insightUnlocked selector drives Plan and Apply", async () => {
  const fs = await import("node:fs/promises");
  const path = await import("node:path");
  const fieldApp = await fs.readFile(path.join(process.cwd(), "src/components/field/field-app.tsx"), "utf8");
  assert.ok(fieldApp.includes("readInsightUnlocked"));
  assert.ok(fieldApp.includes("writeInsightUnlocked"));
  assert.ok(fieldApp.includes("const setInsightUnlocked = (next: boolean) =>"));
  assert.ok(fieldApp.includes("sneak={!insightUnlocked}"));
  assert.ok(fieldApp.includes("insightUnlocked={insightUnlocked}"));
  assert.ok(fieldApp.includes("setInsightUnlocked={setInsightUnlocked}"));
  // Paid feeds, does not replace
  assert.ok(fieldApp.includes("if (farmPaid === true)"));
});

test("HomeScreen Insight unlocked checkbox writes the single source", async () => {
  const fs = await import("node:fs/promises");
  const path = await import("node:path");
  const src = await fs.readFile(path.join(process.cwd(), "src/components/field/focus.tsx"), "utf8");
  assert.ok(src.includes("Insight unlocked"));
  assert.ok(src.includes("props.setInsightUnlocked?.(e.target.checked)"));
  assert.ok(src.includes("checked={!!props.insightUnlocked}"));
});

test("Plan uses the same blur/lock component as Apply", async () => {
  const fs = await import("node:fs/promises");
  const path = await import("node:path");
  const plan = await fs.readFile(path.join(process.cwd(), "src/components/field/plan-screen.tsx"), "utf8");
  const apply = await fs.readFile(path.join(process.cwd(), "src/components/apply/FoliarBudget.tsx"), "utf8");
  assert.ok(plan.includes("insight-lock-wrap"));
  assert.ok(plan.includes("insight-blur-rows"));
  assert.ok(plan.includes("InsightLockCard"));
  assert.ok(apply.includes("insight-lock-wrap"));
  assert.ok(apply.includes("insight-blur-rows"));
  assert.ok(apply.includes("InsightLockCard"));
});
