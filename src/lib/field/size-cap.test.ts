import assert from "node:assert/strict";
import test from "node:test";
import { blankField, expandField, FIELD_SIZE_CAP, checkFieldShape } from "./doc.ts";

const now = "2026-03-01T12:00:00.000Z";

function makeField(rows: number, vines: number) {
  return blankField({
    id: "f",
    name: "Block",
    rows,
    vinesPerRow: vines,
    vineFt: 6,
    rowFt: 10,
    headlandFt: 0,
    lat: 33,
    lon: -112,
    weatherZip: "85611",
    now,
  });
}

test("expand rejects going past 120 rows or vines", () => {
  const under = makeField(100, 100);
  const ok = expandField(under, { top: 0, bottom: 20, start: 0, end: 0 });
  assert.equal(ok.ok, true);
  if (ok.ok) assert.equal(ok.doc.rows, 120);

  const overRows = expandField(under, { top: 0, bottom: 21, start: 0, end: 0 });
  assert.equal(overRows.ok, false);
  if (!overRows.ok) assert.match(overRows.reason, /120/);

  const overVines = expandField(under, { top: 0, bottom: 0, start: 0, end: 21 });
  assert.equal(overVines.ok, false);

  // Existing over the cap cannot be expanded further
  const already = makeField(150, 80);
  const further = expandField(already, { top: 0, bottom: 1, start: 0, end: 0 });
  assert.equal(further.ok, false);

  // But the existing field itself is still valid
  assert.equal(checkFieldShape(already).ok, true);
});

test("FIELD_SIZE_CAP is 120", () => {
  assert.equal(FIELD_SIZE_CAP, 120);
});
