import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { blankField } from "./doc.ts";
import { applyOp } from "./ops.ts";
import { fieldStage, markedStage, stageSetOp } from "./phenology.ts";
import { setStage, stageOf } from "./budget-stage.ts";
import { timelineRows } from "./timeline.ts";
import { freshVarietal } from "./season.ts";
import type { FieldDoc } from "./types.ts";

function twoBlocks(): FieldDoc {
  const doc = blankField({
    id: "qa-field",
    name: "QA Field",
    rows: 1,
    vinesPerRow: 2,
    vineFt: 6,
    rowFt: 10,
    headlandFt: 0,
    lat: 33.4,
    lon: -112,
    weatherZip: "85001",
    now: "2026-03-15T12:00:00.000Z",
  });
  doc.varietals = [
    freshVarietal({ id: "A", name: "QA Varietal A", color: "#7a1f2b" }),
    freshVarietal({ id: "B", name: "QA Varietal B", color: "#6a8f4e" }),
  ];
  return doc;
}

test("Advance A only moves A, leaves B, and the feed is scoped to A", () => {
  const doc = twoBlocks();
  const op = setStage(doc, "A", "Budbreak", "2026-03-15", "2026-03-15T12:00:00Z");
  assert.ok(op && op.type === "varietal.patch" && op.stageMove);
  const applied = applyOp(doc, op);
  assert.equal(applied.ok, true);
  if (!applied.ok) return;
  const after = applied.doc;
  assert.equal(stageOf(after, "A"), "Budbreak");
  assert.notEqual(stageOf(after, "B"), "Budbreak");
  // No field-wide season mark. fieldStage may still infer A's rail stage.
  assert.equal(markedStage(after, 2026), null);
  assert.equal(after.seasonStages?.length ?? 0, 0);
  assert.notEqual(fieldStage(after, 2026), null);
  const rows = timelineRows(after, "A", 2026);
  const stageRow = rows.find((row) => row.type === "stage" && row.title.includes("Budbreak"));
  assert.ok(stageRow);
  assert.equal(stageRow.scope.name, "QA Varietal A");
  assert.notEqual(stageRow.scope.name, "Whole field");
  const other = timelineRows(after, "B", 2026).filter((row) => row.type === "stage" && row.title.includes("Budbreak"));
  assert.equal(other.length, 0);
});

test("Whole-field Advance still writes a field-wide stage", () => {
  const doc = twoBlocks();
  const op = stageSetOp(doc, 2026, "Budbreak", "2026-03-15T12:00:00Z");
  assert.equal(op.type, "stage.set");
  assert.equal("varietalId" in op, false);
  const applied = applyOp(doc, op);
  assert.equal(applied.ok, true);
  if (!applied.ok) return;
  assert.equal(fieldStage(applied.doc, 2026), "Budbreak");
  const row = timelineRows(applied.doc, "field", 2026).find((item) => item.type === "stage" && item.title.includes("Budbreak"));
  assert.ok(row);
  assert.equal(row.scope.name, "Whole field");
});

test("Baby-block Advance stays varietal-scoped", () => {
  const bar = readFileSync(new URL("../../components/field/stage-bar.tsx", import.meta.url), "utf8");
  const baby = bar.slice(bar.indexOf("function commitBaby"), bar.indexOf("function commit(target: DisplayStage)"));
  assert.match(baby, /varietalPatch\(props\.doc/);
  assert.match(baby, /scope: baby\.varietal\.id/);
  const mature = bar.slice(bar.indexOf("function commit(target: DisplayStage)"), bar.indexOf("function commitAt"));
  assert.match(mature, /advanceOp\(props\.doc, props\.varietalId, target, props\.today, nowIso\)/);
  assert.match(mature, /stageSetOp\(props\.doc, props\.season, target, nowIso\)/);
  assert.match(mature, /stageScope\(props\.varietalId \?\? null\)/);
  const close = bar.slice(bar.indexOf("function commitAt"), bar.indexOf("const movingForward"));
  assert.match(close, /props\.varietalId \? stageScope\(props\.varietalId\) : "field"/);
});
