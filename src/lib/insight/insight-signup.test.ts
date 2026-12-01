import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const SRC = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

test("Tap here to unlock opens the sign-up sheet instead of unlocking immediately", () => {
  const card = readFileSync(join(SRC, "components", "insight", "InsightLockCard.tsx"), "utf8");
  assert.ok(card.includes("setSheetOpen(true)"));
  assert.ok(!card.includes("onClick={props.onUnlock}"));
  assert.ok(card.includes("<InsightSignupSheet"));
});

test("Sign-up sheet matches the approved mock text and pricing", () => {
  const sheet = readFileSync(join(SRC, "components", "insight", "InsightSignupSheet.tsx"), "utf8");
  assert.ok(sheet.includes("Insight"));
  assert.ok(sheet.includes("See every nutrient on Apply and Plan."));
  assert.ok(sheet.includes("Full season"));
  assert.ok(sheet.includes("Whole season"));
  assert.ok(sheet.includes("$500"));
  assert.ok(sheet.includes("Mid-season"));
  assert.ok(sheet.includes("Join mid-season"));
  assert.ok(sheet.includes("$300"));
  assert.ok(sheet.includes("Sign up"));
});

test("Sign up calls the existing unlock so blur and card disappear", () => {
  const card = readFileSync(join(SRC, "components", "insight", "InsightLockCard.tsx"), "utf8");
  assert.ok(card.includes("props.onUnlock()"));
  const app = readFileSync(join(SRC, "components", "field", "field-app.tsx"), "utf8");
  assert.ok(app.includes("writeInsightUnlocked(userId, true)"));
});
