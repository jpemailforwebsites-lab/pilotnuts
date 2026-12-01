import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const css = readFileSync(new URL("../../styles.css", import.meta.url), "utf8");

const homeSelectors = [
  ".fx-wx-dot",
  ".hb-board",
  ".hb-issue-row",
  ".hb-issue-line",
  ".hb-soil",
  ".fx-proj-grid",
  ".fx-plus-pop",
  ".fv-pick",
  ".scope-chip",
  ".vn-sheet",
  ".vn-flag",
  ".vn-hist",
  ".vn-chips",
  ".vn-water",
  ".fx-home .hub-brand:before",
  ".home-cal",
  ".cal-week",
  ".cal-upnext",
  ".plan-sheet",
  ".wx-hero",
  ".wx-hero-top",
  ".wx-hero-temp",
  ".wx-freeze-pill",
  ".hub-pin",
];

const r8Selectors = [".sl-head", ".sl-ov", ".sl-ov .sl-rows", ".sl-ov .sl-legend", ".sl-link"];

test("home board and vine sheet selectors are present", () => {
  for (const selector of homeSelectors) assert.equal(css.includes(selector), true, selector);
});

test("soil overview selectors are present", () => {
  for (const selector of r8Selectors) assert.equal(css.includes(selector), true, selector);
});

test("the R8 comment appears once and the out-of-scope font is gone", () => {
  const marker = "/* SOIL-OVERVIEW-R8 */";
  assert.equal(css.split(marker).length - 1, 1);
  for (const line of css.split("\n")) assert.equal(line.includes("font: 650 17px/24px"), false);
});

test("braces balance", () => {
  const open = css.split("{").length - 1;
  const close = css.split("}").length - 1;
  assert.equal(open, close);
});
