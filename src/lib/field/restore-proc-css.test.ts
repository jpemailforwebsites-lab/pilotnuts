import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";

const sha = (path: string) => createHash("sha256").update(readFileSync(new URL(path, import.meta.url))).digest("hex");
const FILE = "../../restore-proc.css";
const FILE_SHA = "90942dcfe6086ad20bc17a5ef3f7d1d6992d2e83b0fede30a856d4de9d20b9d8";
const LOCKS: Record<string, string> = {
  "../../styles.css": "b407f1fc525e5a5fdb6848778707acd2fa6c99be5b2bb4e4266124cfe5686a1c",
  "../../styles.shipped.css": "ba6374552717e9803a051261189c5989876bc910ac9de67df94e8072e90214a0",
  "../../restore-data.css": "51a2f930e238e42a7d6e62b1da0a4b5df5739b7812cc0bd1cf61ed113910f402",
  "../../restore-stock.css": "c61245172211a9a5dd2934786a95272922cdc6fe32b916bb9fec6628f0f452b3",
  "../../restore-scroll.css": "bdceddc1dc8b2a99a42e2d7b67bd00a901285a91b95f55d604ebce60cebd2578",
  "../../restore-soil.css": "d7aefbe7f0eabb210865509dda5c6f7bdadcc4c14291900cc542a725a52d9379",
  "../../restore-data-shared.css": "3782f7440b28d90a72199214f557e39afac212243b623aea6d28dbbe5769c919",
  "../../restore-sheets.css": "da89047dc0ea3aed020b83bc0c10897763c6c335432c26b8547fe743a8cc1f93",
  "../../s9-soil-style.css": "003e4119f0146a74724ba02447461d4ebf45480bac1bd80f46f40d997fb71ef9",
  "../../s10-soil-tap.css": "f368b946f19ecb180168de142cbd3926a4cf00c845071725995b614cfd9c2cf6",
};

test("restore-proc.css is the attached file byte for byte", () => {
  assert.equal(sha(FILE), FILE_SHA);
});

test("restore-proc.css makes the procedure page a fixed full-screen layer and styles only procedure classes", () => {
  const css = readFileSync(new URL(FILE, import.meta.url), "utf8");
  for (const s of [".sl-proc-page{position:fixed;inset:0;z-index:50;overflow-y:auto;", ".sl-back{", ".sl-proc-card{", ".sl-steps>div[data-state=now]", ".sl-gold{", ".sl-ghost{", ".sl-proc-actions,.sl-save-row{", ".sl-help{"]) assert.equal(css.includes(s), true, s);
  assert.equal(css.split("{").length, css.split("}").length);
  const rules = css.replace(/\/\*[\s\S]*?\*\//g, "");
  const selectors = [...rules.matchAll(/([^{}]+)\{/g)].flatMap((m) => m[1].split(",")).map((s) => s.trim());
  for (const s of selectors) assert.match(s, /^\.sl-(proc-page|back|proc-switch|zone-select|proc-cap|proc-card|steps|proc-actions|save-row|gold|ghost|help)\b/, s);
  for (const s of ["overflow:hidden", "overflow:clip", ".tab-scroll", ".sl-form", ".scope-chip", ".hb-soil", ".dt-year", ".sl-tile", ".sl-start", ".sl-build", ".sl-check"]) assert.equal(rules.includes(s), false, s);
});

test("restore-proc.css is imported and inlined after s10-soil-tap.css", () => {
  const root = readFileSync(new URL("../../routes/__root.tsx", import.meta.url), "utf8");
  assert.equal(root.split('import "../restore-proc.css";').length - 1, 1);
  assert.match(root, /import restoreProcInline from "\.\.\/restore-proc\.css\?inline";/);
  assert.match(root, /String\(appCssInline[^)]*\bs10SoilTapInline\b[^)]*\brestoreProcInline\b[^)]*\)/);
  assert.equal(root.includes("restore-proc.css?url"), false);
});

test("styles.css, styles.shipped.css, the restore files, s9-soil-style.css and s10-soil-tap.css are unchanged", () => {
  for (const [path, expected] of Object.entries(LOCKS)) assert.equal(sha(path), expected, path);
});
