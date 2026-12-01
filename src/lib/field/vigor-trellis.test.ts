import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const SRC = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

test("Vigor sheet asks the trellis question with the three N-linked choices", () => {
  const sheet = readFileSync(join(SRC, "components", "field", "vigor-sheet.tsx"), "utf8");
  assert.ok(sheet.includes("Last season, how well did this block fill the trellis?"));
  assert.ok(sheet.includes("Didn't fill it"));
  assert.ok(sheet.includes("Add 30-40 lb N/acre (drip)."));
  assert.ok(sheet.includes("Filled it, some sun inside"));
  assert.ok(sheet.includes("Maintenance 10-25 lb N/acre."));
  assert.ok(sheet.includes("Overgrown"));
  assert.ok(sheet.includes("Skip N."));
});

test("Vigor card shows the real stage instead of always at bloom", () => {
  const vigor = readFileSync(join(SRC, "lib", "field", "vigor.ts"), "utf8");
  assert.ok(!vigor.includes('sub: "at bloom"'));
  assert.ok(vigor.includes("varietalDisplayStage"));
});
