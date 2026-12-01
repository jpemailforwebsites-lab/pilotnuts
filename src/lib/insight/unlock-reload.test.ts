import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { nextInsightUnlocked } from "../field/insight-persist-nav-qf49.ts";
import { readInsightUnlocked, writeInsightUnlocked } from "./unlock.ts";

const store = new Map<string, string>();
globalThis.localStorage = {
  getItem: (key: string) => store.get(key) ?? null,
  setItem: (key: string, value: string) => { store.set(key, value); },
  removeItem: (key: string) => { store.delete(key); },
} as Storage;

test("signed-out insight unlock survives a reload", () => {
  writeInsightUnlocked(null, true);
  assert.equal(readInsightUnlocked(null), true);
  assert.equal(readInsightUnlocked(undefined), true);
  assert.equal(nextInsightUnlocked({ userId: null, paidFlag: false, loading: false, stored: true }), true);
  writeInsightUnlocked(null, false);
  assert.equal(readInsightUnlocked(null), false);
  assert.equal(readInsightUnlocked(undefined), false);
});

test("signed-in insight unlock survives a reload", () => {
  const uid = "user-reload";
  writeInsightUnlocked(uid, true);
  assert.equal(readInsightUnlocked(uid), true);
  assert.equal(readInsightUnlocked(null), true);
  writeInsightUnlocked(uid, false);
  assert.equal(readInsightUnlocked(uid), false);
  assert.equal(readInsightUnlocked(null), false);
});

test("field-app restores the stored tick without a user id", () => {
  const app = readFileSync(new URL("../../components/field/field-app.tsx", import.meta.url), "utf8");
  const effect = app.slice(app.indexOf("if (farmPaid === true)"), app.indexOf("const onUnlock"));
  assert.match(effect, /const stored = readInsightUnlocked\(userId\)/);
  assert.match(effect, /if \(stored\) \{\s*setInsightUnlockedState\(true\);\s*return;\s*\}/);
  assert.doesNotMatch(effect, /if \(userId && stored\)/);
});
