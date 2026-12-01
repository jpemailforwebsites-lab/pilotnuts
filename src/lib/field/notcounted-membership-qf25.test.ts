import assert from "node:assert/strict";
import test from "node:test";
import { blankField } from "./doc.ts";
import { applyOp, invertOp } from "./ops.ts";
import { freshVarietal } from "./season.ts";
import { MAP_COLORS, type FieldDoc, type Op } from "./types.ts";

const NOW = "2026-05-20T12:00:00.000Z";

function field(): FieldDoc {
  return blankField({
    id: "qa-f", name: "QA Otter", rows: 2, vinesPerRow: 4, vineFt: 6, rowFt: 10, headlandFt: 0,
    lat: null, lon: null, weatherZip: null, now: NOW,
  });
}

function count(ids: string[], want: string) {
  return ids.filter((id) => id === want).length;
}

test("QF-25 Not counted clears varietal + valve membership", () => {
  let doc = field();
  const cells = [{ r: 1, v: 1, before: "" }, { r: 1, v: 2, before: "" }, { r: 1, v: 3, before: "" }, { r: 1, v: 4, before: "" }];
  let result = applyOp(doc, {
    id: "vc", fieldId: doc.id, type: "varietal.create", baseVersion: 0, cells,
    varietal: freshVarietal({ id: "V", name: "QA Varietal B", color: "#9caf88" }),
  });
  assert.equal(result.ok, true);
  if (!result.ok) return;
  doc = result.doc;
  result = applyOp(doc, {
    id: "wc", fieldId: doc.id, type: "valve.create", baseVersion: doc.version, cells,
    valve: { id: "W", name: "Valve W", color: MAP_COLORS[0]!, notes: "", deletedAt: null, settings: [{ emitters: 2, gph: 0.5, from: "2020-01-01" }] },
  });
  assert.equal(result.ok, true);
  if (!result.ok) return;
  doc = result.doc;
  assert.equal(count(doc.varietalIds, "V"), 4);
  assert.equal(count(doc.valveIds, "W"), 4);
  const black: Op = {
    id: "pblack", fieldId: doc.id, type: "paint", baseVersion: doc.version,
    cells: [
      { r: 1, v: 1, state: "black", before: "vacant" },
      { r: 1, v: 2, state: "black", before: "vacant" },
    ],
  };
  result = applyOp(doc, black);
  assert.equal(result.ok, true);
  if (!result.ok) return;
  doc = result.doc;
  assert.equal(doc.varietalIds[0], "");
  assert.equal(doc.varietalIds[1], "");
  assert.equal(doc.valveIds[0], "");
  assert.equal(doc.valveIds[1], "");
  assert.equal(count(doc.varietalIds, "V"), 2);
  assert.equal(count(doc.valveIds, "W"), 2);
  result = applyOp(doc, {
    id: "plive", fieldId: doc.id, type: "paint", baseVersion: doc.version,
    cells: [
      { r: 1, v: 1, state: "live", before: "black" },
      { r: 1, v: 2, state: "live", before: "black" },
    ],
  });
  assert.equal(result.ok, true);
  if (!result.ok) return;
  doc = result.doc;
  assert.equal(doc.varietalIds[0], "");
  assert.equal(count(doc.varietalIds, "V"), 2);
  const undo = invertOp(black);
  assert.ok(undo);
  result = applyOp(doc, undo!);
  assert.equal(result.ok, true);
  if (!result.ok) return;
  doc = result.doc;
  assert.equal(doc.states[0], "vacant");
  assert.equal(doc.varietalIds[0], "");
  result = applyOp(doc, {
    id: "pdead", fieldId: doc.id, type: "paint", baseVersion: doc.version,
    cells: [{ r: 1, v: 3, state: "dead", before: "vacant" }],
  });
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(result.doc.varietalIds[2], "V");
  assert.equal(result.doc.valveIds[2], "W");
});
