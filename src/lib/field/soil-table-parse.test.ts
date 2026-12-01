import assert from "node:assert/strict";
import test from "node:test";
import { parseSoilTables } from "./lab-read.ts";

const GREAT_LAKES = `
| Sample ID | Lab Number | Organic Matter % | Bray-1 Equiv ppm-P | Bray P2 ppm-P | Potassium K ppm | Magnesium Mg ppm | Calcium Ca ppm | Sodium Na ppm | Soil pH | Buffer pH | CEC meq/100g |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | 36088 | 2.6 | 6 VL |  | 61 L | 260 H | 1050 M | 84 M | 6.4 | 6.9 | 8.8 |
| 2 | 36089 | 3.3 | 6 VL |  | 84 M | 330 VH | 1250 M |  | 6.8 |  | 9.5 |
| Sample ID | Sulfur S ppm | Zinc Zn ppm | Manganese Mn ppm | Iron Fe ppm | Copper Cu ppm | Boron B ppm |
| --- | --- | --- | --- | --- | --- | --- |
| 1 |  |  |  |  |  |  |
| 2 |  |  |  |  |  |  |
`;

const AGVISE = `
| Nutrient | Depth | Value |
| --- | --- | --- |
| Nitrate | 0-6" | 17 lb/acre |
|  | 6-24" | 12 lb/acre |
|  | 0-24" | 29 lb/acre |
| Phosphorus | Olsen | 11 ppm |
| Potassium |  | 247 ppm |
| Chloride | 0-24" | 52 lb/acre |
| Sulfur | 0-6" | 34 lb/acre |
|  | 6-24" | 204 lb/acre |
| Boron |  | 1.9 ppm |
| Zinc |  | 0.49 ppm |
| Organic Matter |  | 4.5 % |
| Soil pH | 0-6" | 8.3 |
|  | 6-24" | 8.6 |
| Buffer pH |  |  |
| Soluble salts | 0-6" | 0.41 mmho/cm |
|  | 6-24" | 0.36 mmho/cm |
`;

test("Great Lakes: pH stays with its column, blanks stay blank", () => {
  const read = parseSoilTables(GREAT_LAKES, "soil");
  assert.ok(read);
  const one = read!.samples.find((s) => s.label === "1")!;
  const two = read!.samples.find((s) => s.label === "2")!;
  assert.equal(one.fields.find((f) => f.field === "pH")?.value, "6.4");
  assert.equal(one.fields.find((f) => f.field === "Buffer pH")?.value, "6.9");
  assert.equal(two.fields.find((f) => f.field === "pH")?.value, "6.8");
  assert.equal(two.fields.find((f) => f.field === "Buffer pH"), undefined);
  for (const sample of [one, two]) {
    for (const field of ["S", "B", "Mn", "Fe", "Cu", "Zn"]) {
      assert.equal(sample.fields.find((f) => f.field === field), undefined, field);
    }
  }
  assert.equal(one.fields.find((f) => f.field === "OM")?.value, "2.6");
  assert.notEqual(one.fields.find((f) => f.field === "Zn")?.value, "2.6");
});

test("Agvise: one sample with layers, deeper do not get 0-6 values, buffer blank", () => {
  const read = parseSoilTables(AGVISE, "soil");
  assert.ok(read);
  assert.equal(read!.samples.length, 1);
  const sample = read!.samples[0]!;
  assert.ok(sample.layers);
  const layer = (d: string) => sample.layers!.find((l) => l.depth.startsWith(d));
  const top = layer("0-6")!;
  const deep = layer("6-24")!;
  const full = layer("0-24")!;
  assert.ok(top && deep && full);
  assert.equal(top.fields.find((f) => f.field === "Nitrate-N")?.value, "17");
  assert.equal(deep.fields.find((f) => f.field === "Nitrate-N")?.value, "12");
  assert.equal(top.fields.find((f) => f.field === "pH")?.value, "8.3");
  assert.equal(deep.fields.find((f) => f.field === "pH")?.value, "8.6");
  assert.equal(full.fields.find((f) => f.field === "Nitrate-N")?.value, "29");
  assert.equal(full.fields.find((f) => f.field === "Cl")?.value, "52");
  // Never copy 0-6 values into deeper layers
  assert.equal(deep.fields.find((f) => f.field === "P"), undefined);
  assert.equal(deep.fields.find((f) => f.field === "K"), undefined);
  assert.equal(deep.fields.find((f) => f.field === "OM"), undefined);
  for (const l of sample.layers!) {
    assert.equal(l.fields.find((f) => f.field === "Buffer pH"), undefined);
  }
});
