import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { MAP_MAX_SCALE, fitScale, gridOrigin, minMapScale, planVinePaint } from "./map-view.ts";

/** Phone canvas the live map fits into. */
const WIDTH = 390;
const HEIGHT = 700;

function paintAt(rows: number, cols: number, mode: "min" | "fit" | "max") {
  const fit = fitScale(WIDTH, HEIGHT, cols, rows);
  const scale = mode === "fit" ? fit : mode === "min" ? minMapScale(fit) : MAP_MAX_SCALE;
  const origin = gridOrigin(WIDTH, cols, scale);
  return planVinePaint({
    rows,
    cols,
    scale,
    fit,
    x: origin.x,
    y: origin.y,
    width: WIDTH,
    height: HEIGHT,
  });
}

test("vine dots, never a fill, at min, fit, and max on 46×72, 70×72, and 120×120", () => {
  const fields = [
    [46, 72],
    [70, 72],
    [120, 120],
  ] as const;
  for (const [rows, cols] of fields) {
    for (const mode of ["min", "fit", "max"] as const) {
      const paint = paintAt(rows, cols, mode);
      assert.equal(paint.mode, "dots", `${rows}×${cols} ${mode}`);
      assert.equal(paint.fills, 0, `${rows}×${cols} ${mode}`);
      assert.equal(paint.dots > 0, true, `${rows}×${cols} ${mode} dots ${paint.dots}`);
      assert.equal(paint.radius > 0, true, `${rows}×${cols} ${mode} radius`);
      assert.equal(paint.radius * 2 <= 28 * (mode === "max" ? MAP_MAX_SCALE : mode === "fit" ? fitScale(WIDTH, HEIGHT, cols, rows) : minMapScale(fitScale(WIDTH, HEIGHT, cols, rows))) * 0.92, true, `${rows}×${cols} ${mode} smear`);
    }
    const zoomedOut = paintAt(rows, cols, "min");
    assert.equal(zoomedOut.dots, rows * cols, `${rows}×${cols} min shows every vine`);
  }
  // Gigi is 72 × 70 = 5,040. Once the whole block is on screen the old heat
  // bitmap (visible > 4,500) painted one grey fill. Dots stay.
  const gigi = paintAt(70, 72, "min");
  assert.equal(gigi.dots, 5040);
  assert.equal(gigi.lod, "heat");
  assert.equal(gigi.fills, 0);
  assert.equal(gigi.mode, "dots");
});

test("the canvas paints the shared dot plan and does not draw a heat bitmap", () => {
  const map = readFileSync(new URL("../../components/field/map-canvas.tsx", import.meta.url), "utf8");
  assert.match(map, /planVinePaint\(/);
  assert.doesNotMatch(map, /buildHeat|drawImage|heatRef/);
});
