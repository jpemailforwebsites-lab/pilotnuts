import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import { budgetRow, type Nutrient } from "./budget.ts";
import { GRAPE_RAIL, paceOf } from "./rail.ts";

function showNum(n: number | null): string {
  if (n == null || !Number.isFinite(n)) return "–";
  const rounded = Math.round((n + Number.EPSILON) * 10) / 10;
  const text = Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
  const [whole, frac] = text.split(".");
  const commas = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return frac ? `${commas}.${frac}` : commas;
}

const EXPECTED: Record<Nutrient, [string, string]> = {
  N: ["4.9", "19.5"],
  P: ["3.3", "13"],
  K: ["6.5", "26"],
  Ca: ["4.1", "16.3"],
  Mg: ["1.6", "6.5"],
  S: ["1.3", "5.2"],
  Zn: ["0.3", "1.3"],
  B: ["0.2", "0.7"],
  Mn: ["0.5", "2"],
  Fe: ["0.7", "2.6"],
  Cu: ["0.1", "0.3"],
};

const LOCKS: Record<string, string> = {
  "./soil-status.ts": "34d925c8739f537d1f42c7fdd184fe3465edfc45654b626863423bdffb8c8790",
  "./conditioning.ts": "4a88c5231169da4d65290ae8f6416264c2721e04bf1b947ec92483d76e2eb804",
  "./soil-unit.ts": "876b4aedc0dc5eece1323d5edf405dc9a77f812e30a2ee47b431df524dcfbcfa",
  "./crop-pack.ts": "119cfea86f7fece94c28fae341ee2b5c565ead639dd5395586f634e9ed377b83",
  "./croppack-rules.json": "1d09cfe44b1e2095f8feed79c252d6f6235129d5bb9032b0e506205a3588eae0",
  "./budget.ts": "bd75d070688a2f8b5a555a4c3ed71a62675cf12a9e70a0547c4c59653c392c5e",
  "./sends.ts": "2d86d3fec6c40ba8a74bb72fa9c32143e5cb3a635aa76bb2f97da3ffbfae81b7",
  "./budget-stage.ts": "85d0232fc550ce9215aae78583d3addcd5a4f133785a576fbaec7dc604458136",
  "./stock.ts": "3856bd17932a5f2de1546f496cfa8f06b149d78751e7f70a181582c6cb038663",
};

const STYLES_BEFORE = "0170a6595e4406ad80332ae32b92aca44466c4ff33e165e1f2bdd9a5c1a7b377";

function hash(path: string): string {
  return createHash("sha256").update(readFileSync(new URL(path, import.meta.url))).digest("hex");
}

test("engine values stay the soil budget at 0.65 ac; Expected at Post is the whole cap", () => {
  for (const nutrient of Object.keys(EXPECTED) as Nutrient[]) {
    const [, cap] = EXPECTED[nutrient];
    const post = budgetRow("soil", nutrient === "Fe" ? null : 1, nutrient, 0.65, 0, 1);
    assert.equal(showNum(post.cap), cap, nutrient);
    assert.equal(showNum(post.expected), nutrient === "Fe" ? "–" : cap, nutrient);
    assert.equal(paceOf(GRAPE_RAIL, "Post", nutrient), null, nutrient);
    const dormant = budgetRow("soil", paceOf(GRAPE_RAIL, "Dormant", nutrient), nutrient, 0.65, 0, 1);
    assert.equal(showNum(dormant.left), cap, nutrient);
  }
});

test("Was and Raised are not part of the soil budget row", () => {
  assert.deepEqual(Object.keys(budgetRow("soil", 0, "P", 0.65)).sort(), ["applied", "cap", "expected", "inTank", "left"]);
});

test("a soil row tap still opens Apply", () => {
  const app = readFileSync(new URL("../../components/field/field-app.tsx", import.meta.url), "utf8");
  assert.equal(app.includes("<PlanScreen "), true);
  assert.equal(app.includes('onGap={(nutrient) => { setApplyFocus({ nutrient, nonce: Date.now() }); setTab("apply"); }}'), true);
  assert.equal(app.includes("nutrient-screen"), false);
});

test("styles.css no longer carries the old Apply soil table", () => {
  const css = readFileSync(new URL("../../styles.css", import.meta.url), "utf8");
  assert.equal(css.includes("/* S6 APPLY-SOIL-TABLE */"), false);
  assert.equal(css.includes(".fk-card"), false);
  const marker = "\n/* S7a COND-COUNT */";
  const i = css.indexOf(marker);
  assert.equal(i > 0, true);
  assert.equal(createHash("sha256").update(css.slice(0, i)).digest("hex"), STYLES_BEFORE);
  assert.equal(css.indexOf("/* S5 SOIL-SOURCES */") < i, true);
  assert.equal(css.split("{").length, css.split("}").length);
});

test("calc locks are unchanged", () => {
  for (const [path, expected] of Object.entries(LOCKS)) assert.equal(hash(path), expected, path);
});
