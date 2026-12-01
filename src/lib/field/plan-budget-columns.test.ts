import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

function read(path: string): string {
  return readFileSync(new URL(path, import.meta.url), "utf8");
}

test("plan budget table uses fixed columns", () => {
  const plan = read("../../components/field/plan-screen.tsx");
  assert.match(plan, /sp-budget/);
  assert.match(plan, /grid-template-columns: minmax\(7\.5rem, 1fr\) 4\.25rem 4\.25rem 4\.25rem 1\.5rem/);
  assert.match(plan, /font-variant-numeric: tabular-nums/);
});
