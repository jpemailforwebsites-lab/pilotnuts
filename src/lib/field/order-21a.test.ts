import assert from "node:assert/strict";
import test from "node:test";
import { firstFitKey, fitScale, shouldFirstFit } from "./map-view.ts";

test("a saved field whose size differs from fields[0] fits to the container", () => {
  const box = { width: 390, height: 700 };
  const alphabetical = firstFitKey({ id: "big-mark", rows: 70, cols: 66 }, box);
  const saved = firstFitKey({ id: "stress-farm", rows: 20, cols: 30 }, box);
  assert.equal(shouldFirstFit(null, alphabetical), true);
  assert.equal(shouldFirstFit(alphabetical, alphabetical), false);
  assert.equal(shouldFirstFit(alphabetical, saved), true);
  const savedScale = fitScale(saved.width, saved.height, saved.cols, saved.rows);
  const bigScale = fitScale(alphabetical.width, alphabetical.height, alphabetical.cols, alphabetical.rows);
  assert.ok(savedScale > bigScale);
  assert.equal(fitScale(box.width, box.height, 30, 20), savedScale);
  const tray = firstFitKey({ id: saved.id, rows: saved.rows, cols: saved.cols }, { width: box.width, height: 420 });
  assert.equal(shouldFirstFit(saved, tray), false);
});
