import assert from "node:assert/strict";
import test from "node:test";
import { capMultiplierForClass, classifyPublished, GRAPE_PACK, kclAllowed, KCL_MAX_SOIL_CL_PPM } from "./crop-pack.ts";
import { capFactor } from "./soil-status.ts";
import type { Nutrient } from "./budget.ts";

const cls = (n: Nutrient, v: number) => classifyPublished(GRAPE_PACK, n, v);
const mult = (n: Nutrient, v: number) => capMultiplierForClass(n, cls(n, v));
const today = "2026-11-01";

test("CB1 CA grape bands hold only the cleared rows", () => {
  const bands = GRAPE_PACK.cap.category_bands;
  assert.deepEqual(Object.keys(bands).sort(), ["B", "Mn", "N", "Zn"]);
  assert.equal(cls("N", 349), "VL");
  assert.equal(cls("N", 350), "L");
  assert.equal(cls("N", 500), "M");
  assert.equal(cls("N", 1200), "H");
  assert.equal(cls("N", 2000), "VH");
  assert.equal(cls("Zn", 14.9), "VL");
  assert.equal(cls("Zn", 15), "L");
  assert.equal(cls("Zn", 26), "M");
  assert.equal(cls("Zn", 5000), "M");
  assert.equal(cls("Mn", 20), "L");
  assert.equal(cls("Mn", 25), "M");
  assert.equal(cls("Mn", 299), "M");
  assert.equal(cls("Mn", 300), "VH");
  assert.equal(cls("B", 24), "VL");
  assert.equal(cls("B", 25), "L");
  assert.equal(cls("B", 30), "M");
  assert.equal(cls("B", 79.9), "M");
  assert.equal(cls("B", 80), "VH");
  for (const n of ["P", "K", "Mg", "Ca", "S", "Fe", "Cu"] as Nutrient[]) assert.equal(bands[n], undefined);
  const meta = GRAPE_PACK.cap.category_meta;
  assert.ok(meta.N?.source.includes("[U1]"));
  assert.ok(meta.N?.source.includes("[U2]"));
  assert.ok(meta.B?.source.includes("T07"));
});

test("CB2 Cap 0 at VH", () => {
  assert.equal(mult("B", 80), 0);
  assert.equal(mult("B", 150), 0);
  assert.equal(mult("B", 79.9), 1);
  assert.equal(mult("B", 30), 1);
  assert.equal(mult("Mn", 300), 0);
  assert.equal(mult("N", 2000), 0);
  assert.equal(mult("N", 1999), 1);
  assert.equal(capMultiplierForClass("B", "Excess"), 0);
  assert.equal(capMultiplierForClass("Cu", "VH"), 0);
});

test("CB3 B and Cu with no band get no allowance", () => {
  assert.equal(capMultiplierForClass("B", null), 0);
  assert.equal(capMultiplierForClass("Cu", null), 0);
  assert.equal(mult("Cu", 0.3), 0);
  assert.equal(capFactor("f", "soil", "", "B", today), 0);
  assert.equal(capFactor("f", "foliar", "", "Cu", today), 0);
  assert.equal(capMultiplierForClass("Zn", null), 1);
  assert.equal(capMultiplierForClass("Fe", null), 1);
  assert.equal(capFactor("f", "soil", "", "Fe", today), 1);
});

test("CB4 confidence per element", () => {
  const meta = GRAPE_PACK.cap.category_meta;
  assert.equal(meta.Cu?.confidence, "LOW");
  assert.equal(meta.N?.confidence, "HIGH");
  assert.equal(meta.B?.confidence, "MED");
});

test("CB5 KCl chloride guard", () => {
  assert.equal(KCL_MAX_SOIL_CL_PPM, 20);
  assert.equal(kclAllowed(0), true);
  assert.equal(kclAllowed(19.9), true);
  assert.equal(kclAllowed(20), false);
  assert.equal(kclAllowed(21), false);
  assert.equal(kclAllowed(60), false);
  assert.equal(kclAllowed(null), false);
  assert.equal(kclAllowed(Number.NaN), false);
});
