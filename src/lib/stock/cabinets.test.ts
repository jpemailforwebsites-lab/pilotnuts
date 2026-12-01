import test from "node:test";
import assert from "node:assert/strict";
import { exampleCabinetId, placedCabinetId } from "./cabinets.ts";

test("sample products land in the live example cabinets", () => {
  assert.equal(exampleCabinetId("Kelp extract"), "ex-foliar");
  assert.equal(exampleCabinetId("Fish hydrolysate"), "ex-foliar");
  assert.equal(exampleCabinetId("Solubor"), "ex-foliar");
  assert.equal(exampleCabinetId("Gypsum"), "ex-soil");
  assert.equal(exampleCabinetId("Calcium nitrate"), "ex-soil");
  assert.equal(exampleCabinetId("Mystery jug"), null);
});

test("a saved placement wins over the example guess", () => {
  assert.equal(placedCabinetId("p1", "Kelp extract", { p1: "cab-custom" }, true), "cab-custom");
  assert.equal(placedCabinetId("p1", "Kelp extract", {}, true), "ex-foliar");
  assert.equal(placedCabinetId("p1", "Kelp extract", {}, false), "unsorted");
});
