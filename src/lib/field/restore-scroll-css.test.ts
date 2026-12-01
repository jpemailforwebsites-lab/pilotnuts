import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";

const sha = (path: string) => createHash("sha256").update(readFileSync(new URL(path, import.meta.url))).digest("hex");
const FILE_SHA = "bdceddc1dc8b2a99a42e2d7b67bd00a901285a91b95f55d604ebce60cebd2578";
const LOCKS: Record<string, string> = {
  "../../styles.css": "b407f1fc525e5a5fdb6848778707acd2fa6c99be5b2bb4e4266124cfe5686a1c",
  "../../styles.shipped.css": "ba6374552717e9803a051261189c5989876bc910ac9de67df94e8072e90214a0",
  "../../restore-data.css": "51a2f930e238e42a7d6e62b1da0a4b5df5739b7812cc0bd1cf61ed113910f402",
  "../../restore-stock.css": "c61245172211a9a5dd2934786a95272922cdc6fe32b916bb9fec6628f0f452b3",
};

test("restore-scroll.css is the attached file byte for byte", () => {
  assert.equal(sha("../../restore-scroll.css"), FILE_SHA);
});

test("restore-scroll.css keeps the three tab-scroll rules", () => {
  const css = readFileSync(new URL("../../restore-scroll.css", import.meta.url), "utf8");
  assert.equal(css.includes(".tab-scroll{"), true);
  assert.equal(css.includes("overflow:clip auto"), true);
  assert.equal(css.includes("touch-action:pan-y"), true);
  assert.equal(css.includes(".tab-scroll.is-off{display:none}"), true);
  assert.equal(css.includes(".tab-scroll .fx-page,.tab-scroll .fx-body{"), true);
});

test("restore-scroll.css is imported and inlined next to the other restores", () => {
  const root = readFileSync(new URL("../../routes/__root.tsx", import.meta.url), "utf8");
  assert.equal(root.split('import "../restore-scroll.css";').length - 1, 1);
  assert.match(root, /import restoreScrollInline from "\.\.\/restore-scroll\.css\?inline";/);
  assert.match(root, /String\(appCssInline[^)]*\brestoreScrollInline\b[^)]*\)/);
});

test("styles and earlier restore files are unchanged", () => {
  for (const [path, expected] of Object.entries(LOCKS)) assert.equal(sha(path), expected, path);
});
