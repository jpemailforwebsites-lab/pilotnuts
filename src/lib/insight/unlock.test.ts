import { test } from "node:test";
import assert from "node:assert/strict";
import { readInsightUnlocked, writeInsightUnlocked } from "./unlock.ts";

const store = new Map<string, string>();
globalThis.localStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => { store.set(k, v); },
  removeItem: (k: string) => { store.delete(k); },
} as Storage;

test("insight unlock round-trips per userId", () => {
  const uid = "user-abc";
  assert.equal(readInsightUnlocked(uid), false);
  writeInsightUnlocked(uid, true);
  assert.equal(readInsightUnlocked(uid), true);
  writeInsightUnlocked(uid, false);
  assert.equal(readInsightUnlocked(uid), false);
  assert.equal(readInsightUnlocked("other"), false);
});

test("insight unlock persists for signed-out (no userId)", () => {
  assert.equal(readInsightUnlocked(null), false);
  writeInsightUnlocked(null, true);
  assert.equal(readInsightUnlocked(null), true);
  assert.equal(readInsightUnlocked(undefined), true);
  writeInsightUnlocked(null, false);
  assert.equal(readInsightUnlocked(null), false);
});
