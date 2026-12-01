import assert from "node:assert/strict";
import { test } from "node:test";
import { blankField } from "./doc.ts";
import { displayAcres, fieldAcres, fieldAcresPreview, laneBandAcres, plantedAcres } from "./math.ts";

test("wizard preview equals map displayAcres for audit case", () => {
  const rows = 15;
  const vinesPerRow = 25;
  const vineFt = 6;
  const rowFt = 8;
  const headlandFt = 12;
  const fullGrid = (rows * vinesPerRow * vineFt * rowFt) / 43560;
  const doc = blankField({
    id: "qa",
    name: "QA audit",
    rows,
    vinesPerRow,
    vineFt,
    rowFt,
    headlandFt,
    lat: null,
    lon: null,
    weatherZip: null,
    now: "2026-11-27T00:00:00Z",
  });
  const preview = fieldAcresPreview(rows, vinesPerRow, rowFt, vineFt, headlandFt);
  const mapAcres = displayAcres(doc).acres;
  assert.ok(
    Math.abs(preview - mapAcres) < 0.005,
    `preview ${preview.toFixed(2)} vs map ${mapAcres.toFixed(2)} (old full-grid ${fullGrid.toFixed(2)})`,
  );
});

test("3x3 grid at 8 ft x 6 ft, headland 12: preview equals grid + lane; headland 0 same amount", () => {
  const rows = 3;
  const vinesPerRow = 3;
  const vineFt = 6;
  const rowFt = 8;
  const headlandFt = 12;
  const doc = blankField({
    id: "t",
    name: "t",
    rows,
    vinesPerRow,
    vineFt,
    rowFt,
    headlandFt,
    lat: null,
    lon: null,
    weatherZip: null,
    now: "2026-01-01T00:00:00Z",
  });
  const grid = fieldAcres(doc);
  const en = laneBandAcres(doc);
  const preview = fieldAcresPreview(rows, vinesPerRow, rowFt, vineFt, headlandFt);
  assert.ok(Math.abs(preview - (grid + en)) < 1e-9, "preview equals grid + lane");
  const preview0 = fieldAcresPreview(rows, vinesPerRow, rowFt, vineFt, 0);
  const doc0 = blankField({ ...doc, headlandFt: 0, id: "t0", name: "t0", now: "2026-01-01T00:00:00Z" });
  const en0 = laneBandAcres(doc0);
  assert.ok(Math.abs((preview - preview0) - (en - en0)) < 1e-9, "headland 0 moves both the same");
});

test("Mark 5 of 9 vines vacant: Qt is the field grid plus the lane", () => {
  const rows = 3;
  const vinesPerRow = 3;
  const vineFt = 6;
  const rowFt = 8;
  const headlandFt = 12;
  const doc = blankField({
    id: "t",
    name: "t",
    rows,
    vinesPerRow,
    vineFt,
    rowFt,
    headlandFt,
    lat: null,
    lon: null,
    weatherZip: null,
    now: "2026-01-01T00:00:00Z",
  });
  // 9 spots, mark 4 live (5 vacant)
  for (let i = 0; i < 4; i += 1) doc.states[i] = "live";
  const qt = displayAcres(doc).acres;
  const fullGrid = (rows * vinesPerRow * vineFt * rowFt) / 43560;
  const planted = plantedAcres(doc);
  const lane = laneBandAcres(doc);
  const grid = fieldAcres(doc);
  assert.ok(Math.abs(qt - (grid + lane)) < 1e-9, "Qt is the field grid plus the lane");
  assert.ok(grid - planted > 1e-6, "vacant spots stay in the grid");
  assert.ok(Math.abs(qt - fullGrid) > 0.01, `Qt ${qt} should not equal the bare grid ${fullGrid}`);
});
