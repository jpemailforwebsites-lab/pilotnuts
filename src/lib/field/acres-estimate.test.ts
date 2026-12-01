import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { blankField } from "./doc.ts";
import { displayAcres, fieldAcres, fieldAcresPreview, laneBandAcres, SQ_FT_PER_ACRE } from "./math.ts";

function gridPlusLane(rows: number, vines: number, vineFt: number, rowFt: number, headlandFt: number, about: number) {
  const grid = (rows * rowFt * vines * vineFt) / SQ_FT_PER_ACRE;
  const lane = laneBandAcres({ rows, vinesPerRow: vines, vineFt, rowFt, headlandFt });
  const preview = fieldAcresPreview(rows, vines, rowFt, vineFt, headlandFt);
  assert.ok(Math.abs(preview - (grid + lane)) < 1e-9, "preview is grid plus lane");
  assert.ok(Math.abs(preview - about) < 0.01, `${preview} about ${about}`);
  const doc = blankField({
    id: "est",
    name: "Estimate",
    rows,
    vinesPerRow: vines,
    vineFt,
    rowFt,
    headlandFt,
    lat: null,
    lon: null,
    weatherZip: null,
    now: "2026-01-01T00:00:00.000Z",
  });
  const shown = displayAcres(doc);
  assert.equal(shown.override, false);
  assert.ok(Math.abs(shown.acres - preview) < 1e-9);
  assert.ok(Math.abs(shown.acres - (fieldAcres(doc) + lane)) < 1e-9);
  doc.acresOverride = 2.5;
  assert.deepEqual(displayAcres(doc), { acres: 2.5, override: true });
}

test("12 rows x 20 vines at 6 ft x 10 ft is grid plus lane", () => {
  gridPlusLane(12, 20, 6, 10, 12, 0.48);
  const plan = readFileSync(new URL("../../components/field/plan-screen.tsx", import.meta.url), "utf8");
  assert.match(plan, /est\./);
});

test("14 rows x 21 vines at 6 ft x 10 ft is grid plus lane", () => {
  gridPlusLane(14, 21, 6, 10, 12, 0.56);
});
