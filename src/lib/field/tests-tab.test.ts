import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { ageText, labAge } from "./plan-evidence.ts";

test("soil age chip and retest due at 3 years", () => {
  assert.equal(ageText(labAge("2025-06-02", "2026-12-01")), "1 yr 6 mo");
  assert.equal(labAge("2022-03-04", "2026-12-01").due, true);
  assert.equal(labAge("2025-06-02", "2026-12-01").due, false);
});

test("Tests tab has x, Archive, and + Add", () => {
  const source = readFileSync(new URL("../../components/field/book-pages.tsx", import.meta.url), "utf8");
  const block = source.slice(source.indexOf("function TestsBlock"), source.indexOf("function yieldTonsFace"));
  assert.match(block, /\+ Add/);
  assert.match(block, /aria-label="Remove"/);
  assert.match(block, /aria-label="Archive"/);
  assert.match(block, /Remove this .* test\?/);
  assert.match(block, /deleteReport/);
  assert.match(block, /archiveReport/);
});
