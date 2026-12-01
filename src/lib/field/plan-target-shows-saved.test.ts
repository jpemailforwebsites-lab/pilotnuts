import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { saveSeasonTarget, seasonTarget } from "./season-plan.ts";

const store = new Map<string, string>();
globalThis.localStorage = {
  getItem: (key: string) => store.get(key) ?? null,
  setItem: (key: string, value: string) => { store.set(key, value); },
  removeItem: (key: string) => { store.delete(key); },
} as Storage;

test("Set my own target shows the saved value when opened", () => {
  saveSeasonTarget("field-n", 2026, "field", "N", 25);
  assert.equal(seasonTarget("field-n", 2026, "field", "N"), 25);
  const src = readFileSync(new URL("../../components/field/plan-screen.tsx", import.meta.url), "utf8");
  const body = src.slice(src.indexOf("function TargetLine"), src.indexOf("function TestsHub"));
  assert.match(body, /const saved = seasonTarget\(props\.docId, props\.season, props\.scopeId, props\.nutrient\)/);
  assert.match(body, /useState\(saved == null \? "" : String\(saved\)\)/);
  assert.match(body, /setText\(value == null \? "" : String\(value\)\)/);
  assert.doesNotMatch(body, /setText\(""\)/);
  saveSeasonTarget("field-n", 2026, "field", "N", null);
  assert.equal(seasonTarget("field-n", 2026, "field", "N"), null);
});
