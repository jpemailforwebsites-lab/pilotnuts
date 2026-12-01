import { readFileSync } from "node:fs";
import { test } from "node:test";
import assert from "node:assert/strict";

const css = readFileSync(new URL("../../stock-cabinets.css", import.meta.url), "utf8");

test("QF-11: stock-look hides while a sheet is open", () => {
  assert.match(css, /body:has\(\.sheet,\s*\.fv-sheet,\s*\.sheet-back\)\s*\.stock-look\s*\{\s*display:\s*none/);
  // original fixed z-index 55 rule is still present for the no-sheet case
  assert.match(css, /\.stock-look\s*\{[^}]*z-index:\s*55/);
});
