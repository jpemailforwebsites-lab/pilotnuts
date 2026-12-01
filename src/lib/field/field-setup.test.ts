import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { fieldFromCsv, fieldToCsv } from "./csv.ts";
import { blankField, cleanTrellis, normalizeDoc, parseSpacingFt, trellisOf } from "./doc.ts";
import { displayAcres } from "./math.ts";
import { applyOp } from "./ops.ts";
import { fromTransfer, toTransfer } from "./transfer.ts";
import type { TrellisKind } from "./types.ts";
import { parseEfficiencyPct } from "./water.ts";

const now = "2026-03-01T12:00:00.000Z";

function field() {
  return blankField({
    id: "f",
    name: "Block",
    rows: 2,
    vinesPerRow: 4,
    vineFt: 6,
    rowFt: 10,
    headlandFt: 0,
    lat: 33,
    lon: -112,
    weatherZip: "85611",
    now,
  });
}

test("trellis absent reads as vsp and an unknown string is dropped", () => {
  const doc = field();
  assert.equal(doc.trellis, undefined);
  assert.equal(trellisOf(doc), "vsp");
  assert.equal(trellisOf(null), "vsp");
  assert.equal(cleanTrellis(undefined), undefined);
  assert.equal(cleanTrellis(""), undefined);
  assert.equal(cleanTrellis("nope"), undefined);
  assert.equal(cleanTrellis("lyre"), "lyre");
  const unknown = normalizeDoc({ ...doc, trellis: "vertical" as TrellisKind });
  assert.equal(unknown.trellis, undefined);
  assert.equal(trellisOf(unknown), "vsp");
  const kept = normalizeDoc({ ...doc, trellis: "lyre" });
  assert.equal(kept.trellis, "lyre");
  const cleared = applyOp(kept, {
    id: "clear",
    fieldId: kept.id,
    type: "field.meta",
    baseVersion: kept.version,
    patch: { trellis: null },
  });
  assert.equal(cleared.ok, true);
  if (cleared.ok) {
    assert.equal(cleared.doc.trellis, undefined);
    assert.equal(trellisOf(cleared.doc), "vsp");
  }
});

test("spacing is 1 to 30 ft with one decimal", () => {
  const five = parseSpacingFt(5);
  assert.equal(five.ok, true);
  if (five.ok) assert.equal(five.ft, 5);
  const half = parseSpacingFt("5.5");
  assert.equal(half.ok && half.ft, 5.5);
  const tenth = parseSpacingFt("5.1");
  assert.equal(tenth.ok && tenth.ft, 5.1);
  const eight = parseSpacingFt("8");
  assert.equal(eight.ok && eight.ft, 8);
  assert.equal(parseSpacingFt("8.55").ok, false);
  assert.equal(parseSpacingFt(0.4).ok, false);
  assert.equal(parseSpacingFt(0.5).ok, false);
  assert.equal(parseSpacingFt(31).ok, false);
  assert.equal(parseSpacingFt("").ok, false);
  const doc = field();
  const saved = applyOp(doc, {
    id: "space",
    fieldId: doc.id,
    type: "field.meta",
    baseVersion: doc.version,
    patch: { vineFt: 5.1, rowFt: 8 },
  });
  assert.equal(saved.ok, true);
  if (saved.ok) {
    assert.equal(saved.doc.vineFt, 5.1);
    assert.equal(saved.doc.rowFt, 8);
    const again = normalizeDoc(saved.doc);
    assert.equal(again.vineFt, 5.1);
    assert.equal(again.rowFt, 8);
  }
  const bad = applyOp(doc, {
    id: "bad-space",
    fieldId: doc.id,
    type: "field.meta",
    baseVersion: doc.version,
    patch: { rowFt: 8.55 },
  });
  assert.equal(bad.ok, false);
  const lyre = applyOp(doc, {
    id: "lyre",
    fieldId: doc.id,
    type: "field.meta",
    baseVersion: doc.version,
    patch: { trellis: "lyre" },
  });
  assert.equal(lyre.ok, true);
  if (lyre.ok) assert.equal(lyre.doc.trellis, "lyre");
  const unknown = applyOp(doc, {
    id: "vert",
    fieldId: doc.id,
    type: "field.meta",
    baseVersion: doc.version,
    patch: { trellis: "vertical" as TrellisKind },
  });
  assert.equal(unknown.ok, false);
  if (!unknown.ok) assert.equal(unknown.reason, "Pick a trellis.");
});

test("drip efficiency percent is 50 to 100", () => {
  const ok = parseEfficiencyPct("90");
  assert.equal(ok.ok, true);
  if (ok.ok) assert.equal(ok.efficiency, 0.9);
  const full = parseEfficiencyPct("100");
  assert.equal(full.ok, true);
  if (full.ok) assert.equal(full.efficiency, 1);
  const low = parseEfficiencyPct("50");
  assert.equal(low.ok, true);
  if (low.ok) assert.equal(low.efficiency, 0.5);
  const over = parseEfficiencyPct("120");
  assert.equal(over.ok, false);
  if (!over.ok) assert.equal(over.reason, "Use 50 to 100%.");
  const under = parseEfficiencyPct("49.9");
  assert.equal(under.ok, false);
  if (!under.ok) assert.equal(under.reason, "Use 50 to 100%.");
});

test("trellis round-trips through csv and transfer and stays off when absent", () => {
  const doc = field();
  assert.equal(fieldToCsv(doc).includes("trellis,"), false);
  const saved = { ...doc, trellis: "lyre" as const };
  const csv = fieldToCsv(saved);
  assert.match(csv, /trellis,lyre/);
  const back = fieldFromCsv(csv, "f2", now);
  assert.equal(back.ok, true);
  if (back.ok) assert.equal(back.doc.trellis, "lyre");
  const moved = fromTransfer(toTransfer(saved), { id: "f3", now });
  assert.equal(moved.trellis, "lyre");
  const bare = fromTransfer(toTransfer(doc), { id: "f4", now });
  assert.equal(bare.trellis, undefined);
  assert.equal(trellisOf(bare), "vsp");
});

test("field setup acres and spacing are editable without an editor flag", () => {
  const source = readFileSync(new URL("../../components/field/book-pages.tsx", import.meta.url), "utf8");
  const setup = source.slice(source.indexOf("export function EditFieldScreen"), source.indexOf("function ValveScreen"));
  assert.doesNotMatch(setup, /aria-label="Own acreage"[^>]*disabled=\{!editor\}/);
  assert.doesNotMatch(setup, /aria-label="Row spacing"[^>]*disabled=\{!editor\}/);
  assert.doesNotMatch(setup, /aria-label="Vine spacing"[^>]*disabled=\{!editor\}/);
  assert.match(setup, /aria-label="Acres"[^>]*disabled=\{!own\}/);
});

test("own acreage replaces the estimate everywhere", () => {
  const doc = { ...field(), acresOverride: 1.25, rowFt: 10, vineFt: 6 };
  const shown = displayAcres(doc);
  assert.equal(shown.override, true);
  assert.equal(shown.acres, 1.25);
  const estimate = displayAcres({ ...doc, acresOverride: null });
  assert.equal(estimate.override, false);
  assert.notEqual(estimate.acres, 1.25);
});
