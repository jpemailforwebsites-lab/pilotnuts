import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";

const sha = (path: string) => createHash("sha256").update(readFileSync(new URL(path, import.meta.url))).digest("hex");
const FILE = "../../restore-data-shared.css";
const FILE_SHA = "3782f7440b28d90a72199214f557e39afac212243b623aea6d28dbbe5769c919";
const LOCKS: Record<string, string> = {
  "../../styles.css": "b407f1fc525e5a5fdb6848778707acd2fa6c99be5b2bb4e4266124cfe5686a1c",
  "../../styles.shipped.css": "ba6374552717e9803a051261189c5989876bc910ac9de67df94e8072e90214a0",
  "../../restore-data.css": "51a2f930e238e42a7d6e62b1da0a4b5df5739b7812cc0bd1cf61ed113910f402",
  "../../restore-stock.css": "c61245172211a9a5dd2934786a95272922cdc6fe32b916bb9fec6628f0f452b3",
  "../../restore-scroll.css": "bdceddc1dc8b2a99a42e2d7b67bd00a901285a91b95f55d604ebce60cebd2578",
  "../../restore-soil.css": "d7aefbe7f0eabb210865509dda5c6f7bdadcc4c14291900cc542a725a52d9379",
};

test("restore-data-shared.css is the attached file byte for byte", () => {
  assert.equal(sha(FILE), FILE_SHA);
});

test("restore-data-shared.css keeps its key rules and no conflicting selector", () => {
  const css = readFileSync(new URL(FILE, import.meta.url), "utf8");
  for (const s of [".fv-sheet.is-hug {", ".fv-pop.is-vartest .menu-row {", ".fx-labor-sum {", ".fx-sum-step {", ".fx-labor-sum .fx-cat-legend {", ".fx-park {", ".fx-avatars i {", ".fx-me {", ".dt-switch {", ".dt-menu button {", ":where(.el-mark) {", ":where(.el-group) {"]) assert.equal(css.includes(s), true, s);
  assert.equal(css.split("{").length, css.split("}").length);
  const rules = css.replace(/\/\*[\s\S]*?\*\//g, "");
  for (const s of ["\n.el-mark {", "\n.el-group {", ".fk-", ".sl-", ".info-", ".lbl-", ".bld-"]) assert.equal(rules.includes(s), false, s);
});

test("restore-data-shared.css is imported and inlined after the other restore files", () => {
  const root = readFileSync(new URL("../../routes/__root.tsx", import.meta.url), "utf8");
  assert.equal(root.split('import "../restore-data-shared.css";').length - 1, 1);
  assert.match(root, /import restoreDataSharedInline from "\.\.\/restore-data-shared\.css\?inline";/);
  assert.match(root, /String\(appCssInline[^)]*\brestoreSoilInline\b[^)]*\brestoreDataSharedInline\b[^)]*\)/);
  assert.equal(root.includes("restore-data-shared.css?url"), false);
});

test("styles.css, styles.shipped.css and the earlier restore files are unchanged", () => {
  for (const [path, expected] of Object.entries(LOCKS)) assert.equal(sha(path), expected, path);
});
