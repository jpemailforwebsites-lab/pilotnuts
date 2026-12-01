import assert from "node:assert/strict";
import test from "node:test";
import { GRAPE_PACK, type CropPack } from "./crop-pack.ts";
import { blankField } from "./doc.ts";
import type { SoilBook, SoilReading } from "./soil-status.ts";
import { testLogEntries } from "./test-log.ts";

const TODAY = "2026-11-01";
const doc = blankField({ id: "f", name: "F", rows: 2, vinesPerRow: 2, vineFt: 6, rowFt: 10, headlandFt: 0, lat: null, lon: null, weatherZip: null, property: "x", now: "2026-03-01T12:00:00.000Z" });
const book = (...readings: SoilReading[]): SoilBook => ({ readings, tests: [], notes: [], dismissed: [], labs: [], runs: [], results: [] });
const reading = (id: string, element: SoilReading["element"], value: number): SoilReading => ({ id, fieldId: "f", zoneId: "", side: "soil", element, value, method: "Kit", date: TODAY, status: "logged", test: "kit" });

/** A made-up non-grape crop: K is Excess at 50 and up. No grape values. */
const OTHER: CropPack = structuredClone(GRAPE_PACK);
OTHER.id = "test-crop";
OTHER.crop = "Test crop";
OTHER.cap.category_bands = { K: [{ cat: "M", from: 0, to: 50 }, { cat: "Excess", from: 50, to: Number.POSITIVE_INFINITY }] };

test("LT4 an unchanged cap writes no row", () => {
  assert.deepEqual(testLogEntries(doc, book(reading("a", "K", 40)), TODAY, OTHER), []);
  assert.deepEqual(testLogEntries(doc, book(reading("z", "Zn", 5)), TODAY, OTHER), []);
});

test("LT4 a changed cap writes exactly one row", () => {
  const rows = testLogEntries(doc, book(reading("a", "K", 80)), TODAY, OTHER);
  assert.equal(rows.length, 1);
  assert.equal(rows[0]!.id, "test-a");
  assert.equal(rows[0]!.capBefore, 1);
  assert.equal(rows[0]!.capAfter, 0);
});

test("LT4 the non-grape pack decides, not the grape pack", () => {
  assert.equal(testLogEntries(doc, book(reading("a", "K", 80)), TODAY, GRAPE_PACK).length, 0);
  assert.equal(testLogEntries(doc, book(reading("a", "K", 80)), TODAY, OTHER).length, 1);
});

test("LT4 a logged row whose rerun no longer moves the cap is kept, not rewritten or duplicated", () => {
  const [row] = testLogEntries(doc, book(reading("a", "K", 80)), TODAY, OTHER);
  const withRow = { ...doc, soils: [row!] };
  assert.deepEqual(testLogEntries(withRow, book(reading("a", "K", 30)), TODAY, OTHER), []);
  assert.deepEqual(testLogEntries(withRow, book(reading("a", "K", 80)), TODAY, OTHER), []);
  const moved = testLogEntries(withRow, book(reading("a", "K", 90)), TODAY, OTHER);
  assert.equal(moved.length, 1);
  assert.equal(moved[0]!.id, "test-a");
  assert.equal(moved[0]!.value, 90);
});
