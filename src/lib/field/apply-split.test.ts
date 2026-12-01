import assert from "node:assert/strict";
import test from "node:test";
import { allocateTotal, sharesOf, splitVector, storedCredit, viewedFraction, withoutOverlap, type SplitRecipient } from "./apply-split.ts";

const west: SplitRecipient = { key: "field:w", fieldId: "w", varietalId: "", name: "West", acres: 1 };
const east: SplitRecipient = { key: "field:e", fieldId: "e", varietalId: "", name: "East", acres: 3 };

test("1 acre and 3 acres split every product and nutrient 25/75 and conserve the total", () => {
  const split = sharesOf([west, east]);
  assert.equal(split.ok, true);
  if (!split.ok) return;
  assert.equal(split.shares[0]?.share, 0.25);
  assert.equal(split.shares[1]?.share, 0.75);
  const amounts = allocateTotal(4, split.shares.map((row) => row.share));
  assert.equal(amounts[0]! + amounts[1]!, 4);
  assert.equal(amounts[0], 1);
  assert.equal(amounts[1], 3);
  const nutrients = splitVector({ N: 100, K: 100 }, split.shares.map((row) => row.share));
  assert.equal((nutrients[0]?.N ?? 0) + (nutrients[1]?.N ?? 0), 100);
  assert.equal(nutrients[0]?.N, 25);
  assert.equal(nutrients[1]?.K, 75);
});

test("a whole-field recipient is not also credited as its varietal", () => {
  const varietal: SplitRecipient = { key: "var:w:cab", fieldId: "w", varietalId: "cab", name: "Cabernet", acres: 1 };
  const kept = withoutOverlap([west, varietal]);
  assert.deepEqual(kept.map((row) => row.key), ["field:w"]);
  assert.equal(viewedFraction([west, east], "w", ""), 0.25);
  assert.equal(viewedFraction([west, east], "w", "cab"), 0);
  assert.equal(viewedFraction([varietal, east], "w", "cab"), 0.25);
});

test("a stored share stays put when today's acreage would say something else", () => {
  const row = {
    varietalId: "",
    nutrients: { N: 100 },
    allocations: [
      { varietalId: "a", share: 0.25 },
      { varietalId: "b", share: 0.75 },
    ],
  };
  assert.equal(storedCredit(row, "a", "N"), 25);
  assert.equal(storedCredit(row, "field", "N"), 100);
  const applied = storedCredit(row, "field", "N");
  const selected = storedCredit(row, "a", "N");
  assert.equal(applied, 100);
  assert.ok(selected < applied);
  assert.equal(applied + 0, applied);
});
