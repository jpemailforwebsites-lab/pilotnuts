import assert from "node:assert/strict";
import test from "node:test";
import { classifyUSDA, jarRowStatus, latestMeasuredTexture } from "./soil-texture.ts";

const cases = [
  { sand: 30, silt: 35, clay: 35, expected: "Clay loam" },
  { sand: 40, silt: 40, clay: 20, expected: "Loam" },
  { sand: 90, silt: 5, clay: 5, expected: "Sand" },
  { sand: 20, silt: 20, clay: 60, expected: "Clay" },
];

for (const row of cases) {
  test(`classify ${row.sand}/${row.silt}/${row.clay} => ${row.expected}`, () => {
    assert.equal(classifyUSDA(row.sand, row.silt, row.clay), row.expected);
  });
}

test("a class name never invents sand silt clay", () => {
  assert.equal(
    latestMeasuredTexture(
      [{ fieldId: "f", zoneId: "", test: "jar", date: "2026-11-01", texture: "Clay loam" }],
      "f",
      "",
    ),
    null,
  );
});

test("latest jar layers are used as recorded", () => {
  const got = latestMeasuredTexture(
    [
      { fieldId: "f", zoneId: "", test: "jar", date: "2026-10-01", sand: 90, silt: 5, clay: 5, texture: "Sand" },
      { fieldId: "f", zoneId: "", test: "jar", date: "2026-11-01", sand: 30, silt: 35, clay: 35, texture: "Clay loam" },
    ],
    "f",
    "",
  );
  assert.deepEqual(
    got && { sand: got.sand, silt: got.silt, clay: got.clay, className: got.className },
    { sand: 30, silt: 35, clay: 35, className: "Clay loam" },
  );
});

test("sample jar still waiting on the layer read says Settle done", () => {
  assert.equal(
    jarRowStatus(
      [{ fieldId: "f", zoneId: "", test: "jar", status: "attention", step: 2 }],
      [],
      "f",
      "",
    ),
    "Settle done",
  );
});
