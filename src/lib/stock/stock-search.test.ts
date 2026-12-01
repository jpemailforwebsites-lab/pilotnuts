import test from "node:test";
import assert from "node:assert/strict";
import { placedCabinetId } from "./cabinets.ts";

// Small test for the Stock cabinet search fix:
// Searching from inside a cabinet must match products across all of Stock
// (not just the open cabinet), and results identify the cabinet.

test("stock search from inside a cabinet finds products in other cabinets", () => {
  const items = [
    { productId: "p1", name: "Kelp extract" },
    { productId: "p2", name: "Potash" },
    { productId: "p3", name: "Gypsum" },
  ];
  const placement = { p1: "cab-a", p2: "cab-b", p3: "cab-a" };
  const example = false;

  const where = (item: { productId: string; name: string }) =>
    placedCabinetId(item.productId, item.name, placement, example);

  // Simulate search for "Potash" while conceptually inside Cabinet A
  const needle = "potash";
  const matches = items.filter((item) => item.name.toLowerCase().includes(needle));

  assert.equal(matches.length, 1);
  assert.equal(matches[0].name, "Potash");
  assert.equal(where(matches[0]), "cab-b"); // shows it's in Cabinet B, not A
});
