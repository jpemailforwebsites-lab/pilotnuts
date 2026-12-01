import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";

const sha = (path: string) => createHash("sha256").update(readFileSync(new URL(path, import.meta.url))).digest("hex");
const FILE = "../../s9-soil-style.css";
const FILE_SHA = "003e4119f0146a74724ba02447461d4ebf45480bac1bd80f46f40d997fb71ef9";
const LOCKS: Record<string, string> = {
  "../../styles.css": "b407f1fc525e5a5fdb6848778707acd2fa6c99be5b2bb4e4266124cfe5686a1c",
  "../../styles.shipped.css": "ba6374552717e9803a051261189c5989876bc910ac9de67df94e8072e90214a0",
  "../../restore-data.css": "51a2f930e238e42a7d6e62b1da0a4b5df5739b7812cc0bd1cf61ed113910f402",
  "../../restore-stock.css": "c61245172211a9a5dd2934786a95272922cdc6fe32b916bb9fec6628f0f452b3",
  "../../restore-scroll.css": "bdceddc1dc8b2a99a42e2d7b67bd00a901285a91b95f55d604ebce60cebd2578",
  "../../restore-soil.css": "d7aefbe7f0eabb210865509dda5c6f7bdadcc4c14291900cc542a725a52d9379",
  "../../restore-data-shared.css": "3782f7440b28d90a72199214f557e39afac212243b623aea6d28dbbe5769c919",
  "../../restore-sheets.css": "da89047dc0ea3aed020b83bc0c10897763c6c335432c26b8547fe743a8cc1f93",
};

test("s9-soil-style.css is the attached file byte for byte", () => {
  assert.equal(sha(FILE), FILE_SHA);
});

test("s9-soil-style.css styles only the still-unstyled sl-build and sl-check", () => {
  const css = readFileSync(new URL(FILE, import.meta.url), "utf8");
  for (const s of [".sl-build {", ".sl-build h3 {", ".sl-build > span {", ".sl-form .sl-check {", ".sl-check input {"]) assert.equal(css.includes(s), true, s);
  assert.equal(css.split("{").length, css.split("}").length);
  const rules = css.replace(/\/\*[\s\S]*?\*\//g, "");
  const selectors = [...rules.matchAll(/([^{}]+)\{/g)].map((m) => m[1].trim());
  assert.equal(selectors.length, 5);
  for (const s of selectors) assert.match(s, /\.sl-(build|check)\b/, s);
  for (const s of ["\n.sl-form {", ".sl-form input", ".sl-form label", ".sl-form >", ".sl-sec", ".sl-top", ".sl-tile", ".sl-rail", ".sl-rec", ".sl-start", ".sl-zone", ".sl-values", ".sl-lab", ".scope-chip", ".sl-tabs", ".dt-add-pill", ".sl-link", ".sl-good", ".sl-cov", ".sl-ov", ".el-mark", ".fk-", "font-weight"]) assert.equal(rules.includes(s), false, s);
});

test("s9-soil-style.css is imported and inlined after restore-sheets.css", () => {
  const root = readFileSync(new URL("../../routes/__root.tsx", import.meta.url), "utf8");
  assert.equal(root.split('import "../s9-soil-style.css";').length - 1, 1);
  assert.match(root, /import s9SoilStyleInline from "\.\.\/s9-soil-style\.css\?inline";/);
  assert.match(root, /String\(appCssInline[^)]*\brestoreSheetsInline\b[^)]*\bs9SoilStyleInline\b[^)]*\)/);
  assert.equal(root.includes("s9-soil-style.css?url"), false);
});

test("styles.css, styles.shipped.css and the restore files are unchanged", () => {
  for (const [path, expected] of Object.entries(LOCKS)) assert.equal(sha(path), expected, path);
});
