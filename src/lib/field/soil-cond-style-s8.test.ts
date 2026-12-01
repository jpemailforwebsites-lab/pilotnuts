import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";

const sha = (path: string) => createHash("sha256").update(readFileSync(new URL(path, import.meta.url))).digest("hex");
const css = readFileSync(new URL("../../styles.css", import.meta.url), "utf8");
const MARKER = "\n/* S8 SOIL-COND-STYLE */";
const PREFIX = "56e582a35fad54bcbc22a030efaa90333f9798df8bba0f4a21a87656247899fd";
const LOCKS: Record<string, string> = {
  "../../components/field/soil-screen.tsx": "730be2dcb66c200dce72bc7ca888281e12ee14dc59b7c5d75d199e681007fcc4",
  "./soil-status.ts": "34d925c8739f537d1f42c7fdd184fe3465edfc45654b626863423bdffb8c8790",
  "./conditioning.ts": "4a88c5231169da4d65290ae8f6416264c2721e04bf1b947ec92483d76e2eb804",
  "./soil-unit.ts": "876b4aedc0dc5eece1323d5edf405dc9a77f812e30a2ee47b431df524dcfbcfa",
  "./crop-pack.ts": "119cfea86f7fece94c28fae341ee2b5c565ead639dd5395586f634e9ed377b83",
  "./croppack-rules.json": "1d09cfe44b1e2095f8feed79c252d6f6235129d5bb9032b0e506205a3588eae0",
  "./budget.ts": "bd75d070688a2f8b5a555a4c3ed71a62675cf12a9e70a0547c4c59653c392c5e",
  "./sends.ts": "2d86d3fec6c40ba8a74bb72fa9c32143e5cb3a635aa76bb2f97da3ffbfae81b7",
  "./budget-stage.ts": "85d0232fc550ce9215aae78583d3addcd5a4f133785a576fbaec7dc604458136",
  "./stock.ts": "3856bd17932a5f2de1546f496cfa8f06b149d78751e7f70a181582c6cb038663",
  "./soil-sources.ts": "64a3650c13db07225b59b3941e493553621fa170d1930215d650c97dfb413953",
  "./soil-fit.ts": "8225770a43c1f443b188277ea10e022c465e1372196e0047b4727122a2ecb8d9",
  "./soil-overview.ts": "f3d99984e83927f6e292f050360354046be40a5a812a33b7c63186fa03791e3b",
  "./units.ts": "5634ca3da82b0866ca5f7beb376ecfa79269fd987be4ebf19edab4e7aa293a81",
  "./cond-notes.ts": "30176582133869822065bf448d3391c88aa946d3cccb26687af386c8793b14cc",
};

test("styles.css keeps the S7a file and ends with one balanced S8 block", () => {
  const i = css.indexOf(MARKER);
  assert.equal(i > 0, true);
  assert.equal(createHash("sha256").update(css.slice(0, i)).digest("hex"), PREFIX);
  assert.equal(css.split("/* S8 SOIL-COND-STYLE */").length - 1, 1);
  assert.equal(css.indexOf("/* S7a COND-COUNT */") < i, true);
  assert.equal(css.split("{").length, css.split("}").length);
  const block = css.slice(i);
  assert.equal(block.includes("Rate"), false);
  for (const sel of [".sl-unit {", ".sl-unit header em {", ".sl-unit header em.is-ready {", ".sl-unit p span {", ".sl-unit p b {", ".sl-unit p small {", ".sl-gate {", ".sl-gate > i {", ".sl-gate h3 {", ".sl-gate p {", ".sl-gate > button {", ".sl-good {", ".sl-good b {", ".sl-foot {"]) {
    assert.equal(block.includes("\n" + sel), true, sel);
  }
  const sizes = [...block.matchAll(/font:\s*\d+\s+(\d+)px/g)].map((m) => Number(m[1]));
  assert.equal(sizes.length > 0, true);
  for (const size of sizes) assert.equal([11, 12, 13, 14].includes(size), true, String(size));
  assert.equal(/\b700\b/.test(block), false);
});

test("Start Jar test is a 44px gold pill at weight 600", () => {
  const block = css.slice(css.indexOf(MARKER));
  const rule = block.slice(block.indexOf(".sl-gate > button {"), block.indexOf("}", block.indexOf(".sl-gate > button {")));
  assert.match(rule, /min-height: 44px;/);
  assert.match(rule, /background: #e0b84c;/);
  assert.match(rule, /border: 1px solid #e0b84c;/);
  assert.match(rule, /border-radius: 999px;/);
  assert.match(rule, /color: #1a1408;/);
  assert.match(rule, /font: 600 14px\/1 var\(--font-ui\);/);
  assert.equal(rule.includes("700"), false);
});

test("TSX, calc, rule and engine files are unchanged", () => {
  for (const [path, expected] of Object.entries(LOCKS)) assert.equal(sha(path), expected, path);
});
