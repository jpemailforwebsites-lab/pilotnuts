import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

test("Save target renders with the standard full-width button class", () => {
  const plan = readFileSync(new URL("../../components/field/plan-screen.tsx", import.meta.url), "utf8");
  const css = readFileSync(new URL("../../season-ui.css", import.meta.url), "utf8");
  assert.match(plan, /<button type="submit" className="sp-primary">Save target<\/button>/);
  assert.equal(plan.includes('className="sp-link">Save target'), false);
  assert.match(css, /\.sp-primary,\.ap-primary\{[^}]*min-height:48px[^}]*background:#e0b84c/);
  assert.match(css, /form\.sp-card \.sp-primary\{width:100%/);
  assert.match(css, /\.sp-fold\.sp-detail form \.sp-primary\{[^}]*width:100%/);
  assert.match(css, /\.tab-scroll \.sp-page\{padding-bottom:calc\(var\(--tabbar-h, 72px\) \+ 24px\)\}/);
});
