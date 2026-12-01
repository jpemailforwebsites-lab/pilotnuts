import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import { CONDITIONING_RULES } from "./conditioning.ts";
import { SOURCE_SHOWN, linkFor, sourceFor } from "./soil-sources.ts";

const YES = [
  "COND-ACID-LIME",
  "COND-ALKALINE-SKIP-LIME",
  "COND-BIOCHAR-OPT",
  "COND-CLAY-OM",
  "COND-LOAM-MAINTAIN",
  "COND-MULCH-INROW",
  "COND-SALINE-COVER",
  "COND-SILT-OM",
  "FERT-MACRO-NEED",
];

test("allowlist is the nine verified rules", () => {
  assert.deepEqual(Object.keys(SOURCE_SHOWN).sort(), YES);
  for (const id of YES) {
    const rule = CONDITIONING_RULES.find((item) => item.id === id);
    assert.equal(Boolean(rule?.source), true, id);
  }
  assert.equal(Object.hasOwn(SOURCE_SHOWN, "COND-SODIC-GYPSUM"), false);
  assert.equal(Object.hasOwn(SOURCE_SHOWN, "COND-ALKALINE-SULFUR"), false);
});

test("wrong and held-back rules have no link", () => {
  for (const id of ["FERT-MICRONUTRIENT", "COND-COMPACT-COVER", "COND-LOW-CEC", "COND-MANURE-OM", "COND-SODIC-GYPSUM"]) {
    assert.equal(linkFor(id), null, id);
  }
  assert.equal(sourceFor("Gypsum band on tight spots"), null);
  assert.equal(sourceFor("Cover crops"), null);
  const organic = sourceFor("Organic matter");
  const rule = CONDITIONING_RULES.find((item) => item.id === "COND-CLAY-OM");
  assert.equal(organic?.ruleId, "COND-CLAY-OM");
  assert.equal(organic?.name, "Iowa State Extension");
  assert.equal(organic?.host, "yardandgarden.extension.iastate.edu");
  assert.equal(organic?.url, rule?.source);
});

test("overview copy has a source link and no rate", () => {
  const screen = readFileSync(new URL("../../components/field/soil-screen.tsx", import.meta.url), "utf8");
  const src = readFileSync(new URL("./soil-sources.ts", import.meta.url), "utf8");
  const css = readFileSync(new URL("../../styles.css", import.meta.url), "utf8");
  const block = css.slice(css.indexOf("/* S5 SOIL-SOURCES */"));
  assert.equal(/\bRate\b/.test(screen), false);
  assert.equal(/\bRate\b/.test(src), false);
  assert.equal(block.includes("Rate"), false);
  for (const text of ["Source ▸", "sl-cov-row", "sl-src", "Open source"]) assert.equal(screen.includes(text), true, text);
  assert.equal(screen.includes("from source"), false);
});

test("rule data is unchanged", () => {
  const hash = (path: string) => createHash("sha256").update(readFileSync(new URL(path, import.meta.url))).digest("hex");
  assert.equal(hash("./croppack-rules.json"), "1d09cfe44b1e2095f8feed79c252d6f6235129d5bb9032b0e506205a3588eae0");
  assert.equal(hash("./conditioning.ts"), "4a88c5231169da4d65290ae8f6416264c2721e04bf1b947ec92483d76e2eb804");
});

test("styles.css keeps the S4 file and a balanced S5 block", () => {
  const css = readFileSync(new URL("../../styles.css", import.meta.url), "utf8");
  const marker = "\n/* S5 SOIL-SOURCES */";
  const i = css.indexOf(marker);
  assert.equal(i > 0, true);
  assert.equal(createHash("sha256").update(css.slice(0, i)).digest("hex"), "ef6ec991b1d697601ec32837dc184c6bc1af031e14246e1c4474ffe8f70ea38b");
  assert.equal(css.split("/* S5 SOIL-SOURCES */").length - 1, 1);
  assert.equal(css.indexOf("/* S4 SOIL-FIT-MERGE */") < i, true);
  assert.equal(css.split("{").length, css.split("}").length);
});
