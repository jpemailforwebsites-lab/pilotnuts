import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

test("Field setup scrolls so Valves and Alerts clear the tab bar", () => {
  const css = readFileSync(new URL("../../season-ui.css", import.meta.url), "utf8");
  assert.match(css, /\.fs-cover\{overflow-y:auto;-webkit-overflow-scrolling:touch;touch-action:pan-y;overscroll-behavior-y:contain;scrollbar-width:none\}/);
  assert.match(css, /\.fs-cover::-webkit-scrollbar\{display:none\}/);
  assert.match(css, /\.fs-cover \.fx-page\{flex:none;height:auto;min-height:100%;max-height:none;overflow:visible\}/);
  assert.match(css, /\.fs-cover \.fx-body\{flex:none;height:auto;overflow:visible;padding-bottom:calc\(var\(--tabbar-h, 64px\) \+ var\(--safe-bottom, 0px\) \+ 24px\)\}/);
});
