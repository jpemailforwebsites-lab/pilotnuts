import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

function read(path: string): string {
  return readFileSync(new URL(path, import.meta.url), "utf8");
}

test("plan top has single stage card and year-1 confirm", () => {
  const bar = read("../../components/field/stage-bar.tsx");
  const plan = read("../../components/field/plan-screen.tsx");
  const baby = read("../../components/field/baby-plan.tsx");
  assert.match(bar, /sp-stage-acts-line/);
  assert.match(bar, /Advance/);
  assert.match(bar, /<StageRail/);
  assert.match(plan, /sp-tests/);
  assert.match(baby, /Change .* to Year 1/);
  assert.match(baby, /setPick\("baby1"\)/);
});
