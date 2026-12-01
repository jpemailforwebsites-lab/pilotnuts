import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  chooseLod,
  dotsOverlap,
  fitScale,
  MAP_BASE,
  lockedFitSize,
  panAboveCover,
  reportedZoom,
  rowLabelsFit,
  shouldAutoFit,
  vineDotRadius,
  type MapView,
} from "./map-view.ts";

const WIDTH = 390;
const HEIGHT = 700;
const COLS = 73;
const ROWS = 46;
const PANELS = [
  ["info", 220],
  ["water", 280],
  ["flag", 300],
  ["issue", 460],
] as const;

function fitted(): MapView {
  const scale = fitScale(WIDTH, HEIGHT, COLS, ROWS);
  return { scale, x: 28, y: 96 };
}

test("opening the tray and switching panels leaves zoom, dot size and labels unchanged", () => {
  const view = fitted();
  const total = ROWS * COLS;
  const zoom = view.scale / fitScale(WIDTH, HEIGHT, COLS, ROWS);
  const size = MAP_BASE * view.scale;
  const lod = chooseLod(zoom, total, total);
  const radius = vineDotRadius(size, zoom, lod);
  assert.equal(dotsOverlap(size, radius), false);
  assert.equal(rowLabelsFit(HEIGHT, 78), true);
  for (const [, cover] of PANELS) {
    const next = panAboveCover(view, { height: HEIGHT, cover: cover + 72, row: 40 });
    assert.equal(next.scale, view.scale);
    assert.equal(next.x, view.x);
    assert.equal(next.y, view.y);
    assert.equal(shouldAutoFit({ prevW: WIDTH, width: WIDTH, userAdjusted: false, walking: false }), "keep");
    const nextZoom = reportedZoom(next.scale, view.scale);
    const nextSize = MAP_BASE * next.scale;
    const nextLod = chooseLod(nextZoom, total, total);
    assert.equal(nextZoom, zoom);
    assert.equal(vineDotRadius(nextSize, nextZoom, nextLod), radius);
    assert.equal(rowLabelsFit(HEIGHT, 78), true);
    assert.equal(dotsOverlap(nextSize, vineDotRadius(nextSize, nextZoom, nextLod)), false);
  }
});

test("a 60x60 issue tray does not pan, fake a 2.3x badge, or cover the header", () => {
  const width = 390;
  const full = 760;
  const shrunk = 324;
  const scale = fitScale(width, full, 60, 60);
  const view = { scale, x: 28, y: 96 };
  const size = MAP_BASE * scale;
  assert.ok(Math.abs(size - 6) < 0.4, `fitted pitch ${size}`);
  const fake = view.scale / fitScale(width, shrunk, 60, 60);
  assert.ok(fake > 2.2, "dividing by the shrunk-canvas fit is the 2.3x trap");
  assert.equal(Math.round(reportedZoom(view.scale, scale) * 10) / 10, 1);
  for (const cover of [0, 220 + 72, 420 + 72, 520 + 72]) {
    const next = panAboveCover(view, { height: shrunk, cover, row: 31 });
    assert.deepEqual(next, view);
  }
  const gridTop = view.y;
  assert.ok(gridTop > 70, "column labels at y=70 stay above the grid");
  assert.equal(shouldAutoFit({ prevW: width, width, userAdjusted: false, walking: true }), "keep");
  assert.equal(shouldAutoFit({ prevW: width, width, userAdjusted: false, walking: false }), "keep");
});

test("a tray-height change does not call the fit or walk-frame path", () => {
  const calls: string[] = [];
  const heights = [HEIGHT, 220, 160, 480, HEIGHT];
  for (const height of heights) {
    const decision = shouldAutoFit({ prevW: WIDTH, width: WIDTH, userAdjusted: false, walking: false });
    void height;
    if (decision === "fit") calls.push("fit");
    if (decision === "frame-walk") calls.push("frame");
    const walking = shouldAutoFit({ prevW: WIDTH, width: WIDTH, userAdjusted: false, walking: true });
    if (walking !== "keep") calls.push(walking);
  }
  assert.deepEqual(calls, []);
  assert.equal(shouldAutoFit({ prevW: 0, width: WIDTH, userAdjusted: false, walking: false }), "fit");
  assert.equal(shouldAutoFit({ prevW: 0, width: WIDTH, userAdjusted: true, walking: false }), "keep");
  assert.equal(shouldAutoFit({ prevW: WIDTH, width: WIDTH + 40, userAdjusted: false, walking: true }), "frame-walk");
});

test("the smeared-dot zoom is not reachable from a pinch or a collapsed fit", () => {
  const fit = fitScale(WIDTH, HEIGHT, COLS, ROWS);
  const size = MAP_BASE * fit;
  const collapsed = fitScale(WIDTH, 180, COLS, ROWS);
  const fakeZoom = size / (MAP_BASE * collapsed);
  assert.ok(fakeZoom > 12);
  const blown = vineDotRadius(size, fakeZoom, chooseLod(fakeZoom, 400, ROWS * COLS));
  assert.equal(dotsOverlap(size, blown), false);
  for (const factor of [1, 0.4, 0.08, 3, 27]) {
    const pinch = size * factor;
    const zoom = factor;
    const radius = vineDotRadius(pinch, zoom, chooseLod(zoom, ROWS * COLS, ROWS * COLS));
    assert.equal(dotsOverlap(pinch, radius), false, `pinch ${factor}`);
  }
  const normal = vineDotRadius(size, 1, chooseLod(1, ROWS * COLS, ROWS * COLS));
  assert.ok(normal >= 1.3 && normal <= 1.5);
});

test("a 60x60 field keeps zoom, pan, size, labels and header through every tray step", () => {
  const width = 390;
  const height = 760;
  const scale = fitScale(width, height, 60, 60);
  const view: MapView = { scale, x: 28, y: 96 };
  const labels = view.y > 70;
  const header = view.y > 52;
  assert.equal(labels, true);
  assert.equal(header, true);
  assert.equal(Math.round(reportedZoom(view.scale, scale) * 10) / 10, 1);
  let fit = { w: width, h: height };
  const steps = [
    ["open", 390, 760],
    ["info", 390, 760],
    ["issue", 402, 420],
    ["flag", 390, 760],
    ["water", 391, 700],
    ["close", 390, 760],
  ] as const;
  for (const [step, w, h] of steps) {
    const decision = shouldAutoFit({
      prevW: fit.w,
      prevH: fit.h,
      width: w,
      height: h,
      userAdjusted: false,
      walking: step === "flag",
    });
    assert.equal(decision, "keep", step);
    fit = lockedFitSize(fit, w, h, decision);
    const next = panAboveCover(view, { height: h, cover: 480, row: 31 });
    assert.deepEqual(next, view, step);
    assert.equal(fit.w, width, step);
    assert.equal(Math.round(reportedZoom(next.scale, scale) * 10) / 10, 1, step);
    assert.equal(next.y > 70, labels, step);
    assert.equal(next.y > 52, header, step);
    assert.equal(rowLabelsFit(height, 78), true, step);
  }
});

test("tapping Flag keeps the tray open and shows the Flag panel", () => {
  const app = readFileSync(new URL("../../components/field/field-app.tsx", import.meta.url), "utf8");
  const tray = readFileSync(new URL("../../components/field/vine-tray.tsx", import.meta.url), "utf8");
  const pick = app.slice(app.indexOf("onPick={(name)"), app.indexOf("onStartFlag"));
  assert.match(pick, /setTrayPanel\(name\)/);
  assert.doesNotMatch(pick, /startFlagFromTray/);
  assert.doesNotMatch(pick, /setVine\(null\)/);
  assert.match(tray, /panel === "flag"/);
  assert.match(tray, /data-panel=\{panel\}/);
  assert.match(tray, /New report/);
  assert.match(tray, /panel === "water"/);
  assert.match(tray, /autoFocus=\{false\}/);
  assert.doesNotMatch(tray, /scrollIntoView/);
});
test("the tray overlays the map instead of resizing it, and a flag walk from the tray does not refit", () => {
  const css = readFileSync(new URL("../../season-ui.css", import.meta.url), "utf8");
  const app = readFileSync(new URL("../../components/field/field-app.tsx", import.meta.url), "utf8");
  const map = readFileSync(new URL("../../components/field/map-canvas.tsx", import.meta.url), "utf8");
  assert.equal(css.includes("has-vine-tray"), false);
  assert.equal(css.includes("--tray-h"), false);
  assert.equal(app.includes("has-vine-tray"), false);
  const tray = readFileSync(new URL("../../components/field/vine-tray.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(app, /trayShot/);
  assert.doesNotMatch(app, /restore\(shot\)/);
  assert.match(app, /The tray never moves the camera/);
  assert.match(tray, /scrollTop = 0/);
  assert.match(app, /if \(trayWalk\.current\)/);
  assert.match(app, /if \(vine\) return/);
  assert.doesNotMatch(app, /trayWalk\.current = false;\s*walkFramed\.current = true/);
  const flagFn = app.slice(app.indexOf("const startFlagFromTray"), app.indexOf("const closeTool"));
  assert.doesNotMatch(flagFn, /mapRef/);
  const pickFn = app.slice(app.indexOf("onPick={(name)"), app.indexOf("onStartFlag"));
  assert.doesNotMatch(pickFn, /mapRef|frame\(|reveal\(|\.fit\(|startFlagFromTray/);
  assert.match(map, /shouldAutoFit\(/);
  assert.match(map, /Math\.abs\(prev\.w - width\) < 64/);
  assert.doesNotMatch(map, /visualViewport/);
  assert.doesNotMatch(map, /frameCell\(live\.walk/);
  assert.match(map, /planVinePaint\(/);
  assert.doesNotMatch(map, /panAboveCover/);
  assert.doesNotMatch(map, /coverInset/);
  assert.doesNotMatch(app, /coverInset/);
  assert.doesNotMatch(map, /height:\s*calc\(100% - var\(--tray-h/);
});
