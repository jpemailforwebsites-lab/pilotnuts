import assert from "node:assert/strict";
import test from "node:test";
import { looksLikeSoilReport, normalizeLabRead, PETIOLE_IN_SOIL_WARNING, SOIL_IN_PETIOLE_WARNING } from "./lab-read.ts";

test("looksLikeSoilReport is true for soil indicators and false for petiole/blade wording", () => {
  const soilText = "CEC 12.4 meq/100g Organic matter 2.1% buffer pH 6.8 lbs/acre N 12";
  assert.equal(looksLikeSoilReport(soilText), true);

  const petioleText = "Petiole Nitrate-N 1200 ppm Blade sample K 1.4 %";
  assert.equal(looksLikeSoilReport(petioleText), false);

  const waypoint = "Waypoint Analytical Petiole Sample N 0.75 % K 1.45 % soil footnote lbs/acre note";
  assert.equal(looksLikeSoilReport(waypoint), false);
});

test("tissue payload with lbs/acre units has zero rows after the guard", () => {
  const read = normalizeLabRead({
    samples: [{
      nutrients: [
        { field: "N", value: "12", unit: "lbs/acre" },
        { field: "P", value: "35", unit: "lbs/acre" },
        { field: "K", value: "420", unit: "lbs/acre" },
      ],
    }],
  }, "tissue");
  assert.equal(read.samples[0]?.fields.length, 0);
});

test("tissue payload with ppm and % survives unchanged", () => {
  const read = normalizeLabRead({
    samples: [{
      nutrients: [
        { field: "Nitrate-N", value: "1200", unit: "ppm" },
        { field: "K", value: "1.4", unit: "%" },
      ],
    }],
  }, "tissue");
  assert.equal(read.samples[0]?.fields.length, 2);
  assert.equal(read.samples[0]?.fields.find((r) => r.nutrient === "N")?.value, "1200");
  assert.equal(read.samples[0]?.fields.find((r) => r.nutrient === "K")?.value, "1.4");
});

test("soil payload with lbs/acre rows is untouched", () => {
  const read = normalizeLabRead({
    samples: [{
      nutrients: [
        { field: "N", value: "12", unit: "lbs/acre" },
        { field: "P", value: "35", unit: "lb/ac" },
      ],
    }],
  }, "soil");
  assert.equal(read.samples[0]?.fields.length, 2);
  assert.equal(read.samples[0]?.fields[0]?.unit, "lbs/acre");
  assert.equal(read.samples[0]?.fields[1]?.unit, "lb/ac");
});

test("approved warning strings are exact", () => {
  assert.equal(SOIL_IN_PETIOLE_WARNING, "This looks like a soil report, not a petiole report. Add it under Soil.");
  assert.equal(PETIOLE_IN_SOIL_WARNING, "This looks like a petiole report. Add it under Petiole.");
});
