import { test } from "node:test";
import assert from "node:assert/strict";
import { canonOf, normalizeLabRead } from "./lab-read.ts";

const sulfurLong = [
  "Sulfur (S)",
  "Sulfur-S",
  "Sulfur S",
  "Sulfur, ppm",
  "Sulphur (S)",
  "S (ppm)",
  "S ppm",
  "S (mg/kg)",
];

const unitSymbols = [
  ["Zn (ppm)", "Zn"],
  ["K (ppm)", "K"],
  ["Ca (ppm)", "Ca"],
  ["Mn (ppm)", "Mn"],
  ["B (ppm)", "B"],
  ["P (ppm)", "P"],
  ["Mg (ppm)", "Mg"],
  ["Cu (ppm)", "Cu"],
  ["Fe (ppm)", "Fe"],
];

test("QF-45: sulfur long names and unit-suffixed map to S / symbol for soil and tissue", () => {
  for (const kind of ["soil", "tissue"] as const) {
    for (const label of sulfurLong) {
      const got = canonOf(kind, label);
      assert.equal(got?.field, "S", `${kind} ${label} should map to S, got ${got?.field}`);
    }
    for (const [label, expected] of unitSymbols) {
      const got = canonOf(kind, label);
      assert.equal(got?.field, expected, `${kind} ${label} should map to ${expected}`);
    }
  }
});

test("QF-45: regressions stay the same", () => {
  assert.equal(canonOf("soil", "Sulfate-S")?.field, "Sulfate-S");
  assert.equal(canonOf("soil", "SO4-S")?.field, "S");
  assert.equal(canonOf("soil", "Sulfate (SO4-S)")?.field, "S");
  assert.equal(canonOf("soil", "Nitrate-N")?.field, "Nitrate-N");
  assert.equal(canonOf("soil", "NO3-N")?.field, "Nitrate-N");
  assert.equal(canonOf("soil", "Olsen P")?.field, "Olsen P");
  assert.equal(canonOf("soil", "P (Olsen)")?.field, "P");
  assert.equal(canonOf("soil", "Soluble salts")?.field, "Soluble salts");
  assert.equal(canonOf("soil", "pH")?.field, "pH");
  assert.equal(canonOf("soil", "OM")?.field, "OM");
  assert.equal(canonOf("tissue", "SO4-S")?.field, "S");
  assert.equal(canonOf("tissue", "Sulfate (SO4-S)")?.field, "S");
  assert.equal(canonOf("tissue", "Nitrate-N")?.field, "N");
  assert.equal(canonOf("tissue", "Olsen P")?.field, "P");
  assert.equal(canonOf("tissue", "P (Olsen)")?.field, "P");
});

test("QF-45: Total Sulfur stays null, plain Sulfur is S", () => {
  for (const kind of ["soil", "tissue"] as const) {
    assert.equal(canonOf(kind, "Total Sulfur")?.field, undefined);
    assert.equal(canonOf(kind, "Sulfur")?.field, "S");
  }
});

test("QF-45: whole payload Sulfur (S) 51.3 ppm becomes S = 51.3 ppm", () => {
  const payload = {
    samples: [{
      label: "SC5",
      nutrients: [{ field: "Sulfur (S)", value: "51.3", unit: "ppm" }],
    }],
  };
  const read = normalizeLabRead(payload, "soil");
  const fields = read.samples[0]?.fields ?? [];
  const s = fields.find((f) => f.field === "S");
  assert.ok(s, "S field should be present");
  assert.equal(s!.value, "51.3");
  assert.equal(s!.unit, "ppm");
});
