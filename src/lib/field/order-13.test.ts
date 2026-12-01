import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

function read(path: string): string {
  return readFileSync(new URL(path, import.meta.url), "utf8");
}

test("field tab setup overlay does not clip rows and opens thresholds", () => {
  const app = read("../../components/field/field-app.tsx");
  const coverAt = app.indexOf('className="fs-cover"');
  assert.ok(coverAt > 0);
  const cover = app.slice(coverAt, coverAt + 1400);
  assert.match(cover, /EditFieldScreen/);
  assert.match(cover, /setFieldSetup\(false\)/);
  assert.match(cover, /setOpenRoute\(\{ name: "thresholds", back: "field" \}\)/);
  assert.match(cover, /setHoldRoute\(true\)/);
  assert.match(cover, /setTab\("data"\)/);
  assert.match(cover, /onOpenThresholds=\{/);

  const focus = read("../../components/field/focus.tsx");
  assert.match(focus, /onOpenThresholds: \(\) => go\(\{ name: "thresholds", back: "field", data: route\.from === "data" \}\)/);
  assert.match(focus, /back: route\.back === "field" \? "‹ Field" : "‹ Weather"/);

  const css = read("../../season-ui.css");
  assert.match(css, /\.field-pane \.fs-cover\{[^}]*overflow:auto/);
  assert.match(css, /\.field-pane \.fs-cover \.fx-page,\.field-pane \.fs-cover \.fx-body\{flex:none;height:auto;min-height:auto;max-height:none;overflow:visible\}/);
  assert.match(css, /\.field-pane \.fs-cover \.fx-body>\*\{flex-shrink:0\}/);
  assert.match(css, /\.fs-card\{[^}]*overflow:hidden/);
  assert.match(css, /\.fs-setup \.fx-quiet,\.fs-setup \.fx-danger\{display:flex;align-items:center;justify-content:center;gap:8px\}/);

  const scroll = read("../../restore-scroll.css");
  assert.equal(
    scroll.includes(".tab-scroll .fx-page,.tab-scroll .fx-body{touch-action:pan-y;flex:none;height:auto;min-height:auto;max-height:none;overflow:visible}"),
    true,
  );
});
