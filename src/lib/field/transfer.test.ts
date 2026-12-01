import assert from "node:assert/strict";
import test from "node:test";
import { displayAcres, tallyField, vineCount } from "./math.ts";
import { testEditorField } from "./test-editor-field.ts";
import { fromTransfer, toTransfer } from "./transfer.ts";

test("export then import then export keeps acres, vine count, and marks", () => {
  const source = testEditorField("2026-10-06");
  const first = toTransfer(source);
  const restored = fromTransfer(first, { id: "imported-field", now: "2026-10-06T12:00:00.000Z" });
  const second = toTransfer(restored);
  assert.equal(second.acres, first.acres);
  assert.equal(second.vineCount, first.vineCount);
  assert.equal(second.vineCount, vineCount(tallyField(source)));
  assert.equal(second.vineCount, 1662);
  assert.equal(second.acres, displayAcres(source).acres);
  assert.deepEqual(second.marks, first.marks);
  assert.equal(restored.id, "imported-field");
  assert.notEqual(restored.id, source.id);
  const tally = tallyField(restored);
  assert.equal(tally.live, 1033);
  assert.equal(tally.dead, 437);
  assert.equal(tally.baby, 192);
  assert.equal(tally.vacant, 1093);
  assert.ok(first.labor.length > 0);
  assert.deepEqual(
    second.labor.map((entry) => [entry.category, entry.hours, entry.date, entry.varietalId, entry.valveId, entry.userId, entry.task]),
    first.labor.map((entry) => [entry.category, entry.hours, entry.date, entry.varietalId, entry.valveId, entry.userId, entry.task]),
  );
  const irrigation = second.labor.filter((entry) => entry.category === "irrigation");
  for (const entry of irrigation) assert.equal(typeof entry.valveId, "string");
  console.log(JSON.stringify({
    acres: first.acres,
    vineCount: first.vineCount,
    marks: first.marks.length,
    acresMatch: second.acres === first.acres,
    vineCountMatch: second.vineCount === first.vineCount,
    marksMatch: JSON.stringify(second.marks) === JSON.stringify(first.marks),
  }));
});
