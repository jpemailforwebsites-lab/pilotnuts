import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

test("toast floats just above the tab bar, clear of the Menu bar", () => {
  const css = readFileSync(new URL("../../season-ui.css", import.meta.url), "utf8");
  const shipped = readFileSync(new URL("../../styles.shipped.css", import.meta.url), "utf8");
  assert.match(css, /\.toast\{bottom:calc\(var\(--tabbar-h, 64px\) \+ var\(--safe-bottom, 0px\) \+ 12px\)\}/);
  assert.match(css, /\.fx-dock\.is-flow\{margin-bottom:64px\}/);
  assert.match(shipped, /\.toast\{[^}]*position:fixed/);
  assert.match(shipped, /\.fx-dock\.is-flow\{[^}]*margin:4px 0 8px/);
  const app = readFileSync(new URL("../../components/field/field-app.tsx", import.meta.url), "utf8");
  assert.match(app, /className="toast"/);
  assert.match(app, /Hours removed/);
  assert.match(app, /"Moved to trash" : "Removed"/);
});
