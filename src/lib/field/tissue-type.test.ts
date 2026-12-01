import assert from "node:assert/strict";
import test from "node:test";
import { detectTissueType } from "./lab-read.ts";

test("detectTissueType reads petiole or blade/leaf from report wording, defaults to petiole", () => {
  assert.equal(detectTissueType("Sample type: Petiole. Nitrate-N 450 ppm"), "petiole");
  assert.equal(detectTissueType("Leaf Blade analysis. Ear-leaf collected at bloom."), "blade");
  assert.equal(detectTissueType("Tissue: leaf-blade. Zn 28 ppm"), "blade");
  assert.equal(detectTissueType("PETIOLES from Field 3"), "petiole");
  assert.equal(detectTissueType("No tissue type mentioned. Just numbers."), "petiole");
  assert.equal(detectTissueType(""), "petiole");
  assert.equal(detectTissueType("ear leaf sample"), "blade");
  assert.equal(detectTissueType("Leaf tissue report for the block"), "blade");
  assert.equal(detectTissueType("Plant tissue - petiole"), "petiole");
});
