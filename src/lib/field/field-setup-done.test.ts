import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const setup = readFileSync(new URL("../../components/field/book-pages.tsx", import.meta.url), "utf8");
const map = readFileSync(new URL("../../components/field/map-canvas.tsx", import.meta.url), "utf8");

test("Done is enabled when the setup name is valid", () => {
  assert.match(setup, /className="fs-done" disabled=\{!name\.trim\(\)\} onClick=\{save\}>Done/);
  assert.doesNotMatch(setup, /disabled=\{!editor \|\| !name\.trim\(\)\}/);
});

test("row numbers have a gap from the first vine", () => {
  assert.match(map, /text\(String\(r\), 16, y\)/);
  assert.match(map, /pill\(10, y, String\(n\)/);
  assert.doesNotMatch(map, /text\(String\(r\), 24, y\)/);
  assert.doesNotMatch(map, /pill\(18, y, String\(n\)/);
});
