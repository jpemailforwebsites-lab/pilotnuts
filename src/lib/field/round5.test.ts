import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { blankField } from "./doc.ts";
import { applyOp } from "./ops.ts";
import { theoryLine } from "./plan-basis.ts";
import { freshVarietal } from "./season.ts";
import { stageRail, withAge } from "./baby-block.ts";
import { seasonOf } from "./budget.ts";
import type { FieldDoc, Op } from "./types.ts";

function read(path: string): string {
  return readFileSync(new URL(path, import.meta.url), "utf8");
}

/** Close 34 + six swatches at 28 + icon Undo 34 + "Mark 1,600" 108, inside 4px insets and 2px padding. */
export function markTrayFits(width: number): boolean {
  const inner = width - 8 - 4;
  const fixed = 34 + 28 * 6 + 34;
  const mark = 108;
  return fixed + mark <= inner;
}

test("the mark tray fits at 360, 390, and 430 without a scrollbar", () => {
  for (const width of [360, 390, 430]) assert.equal(markTrayFits(width), true, String(width));
  const css = read("../../season-ui.css");
  const rule = css.slice(css.indexOf(".map-dock.is-mark {"), css.indexOf(".sp-page label.sp-field"));
  assert.match(rule, /overflow:\s*hidden/);
  assert.doesNotMatch(rule, /overflow-x:\s*(auto|scroll)/);
  assert.match(rule, /\.dock-dot[\s\S]*width:\s*28px/);
  assert.match(rule, /\.dock-icon[\s\S]*width:\s*34px/);
  const undo = read("../../components/field/MarkUndo.tsx");
  assert.match(undo, /aria-label="Undo"/);
  assert.match(undo, /dock-icon/);
  assert.match(undo, /<Undo2/);
  assert.doesNotMatch(undo, />\s*Undo\s*</);
});

test("entering and using Mark, Box, Walk, View, and Group does not move the map", () => {
  const app = read("../../components/field/field-app.tsx");
  const guard = app.slice(app.indexOf("TOOLBAR_CAMERA:"), app.indexOf("TOOLBAR_CAMERA_END"));
  assert.match(guard, /tool === "mark"/);
  assert.match(guard, /tool === "box"/);
  assert.match(guard, /tool === "walk"/);
  assert.match(guard, /tool === "view"/);
  assert.match(guard, /tool === "group"/);
  assert.match(guard, /return;/);
  assert.doesNotMatch(guard, /mapRef|\.frame\(|\.fit\(|\.reveal\(/);
  assert.doesNotMatch(app, /frame\(cursor,\s*30,\s*20\)/);
  assert.doesNotMatch(app, /frame\(next,\s*18,\s*14\)/);
  assert.doesNotMatch(app, /mapRef\.current\?\.restore\(/);
  const walk = app.slice(app.indexOf("const beginWalk"), app.indexOf("const pickGroup"));
  assert.doesNotMatch(walk, /\.frame\(|\.fit\(|\.reveal\(/);
});

function step(doc: FieldDoc | null, op: Op): FieldDoc {
  const next = applyOp(doc, op);
  if (!next.ok) throw new Error(next.reason);
  return next.doc;
}

test("a new field's blocks start at Dormant and the word Stage is not the placeholder", () => {
  const seed = blankField({
    id: "f", name: "R5 Test", rows: 40, vinesPerRow: 40, vineFt: 6, rowFt: 10, headlandFt: 0,
    lat: 34, lon: -112, elevationFt: 1000, weatherZip: "85001", timezone: "America/Phoenix", property: "Ranch", now: "2026-11-13T12:00:00.000Z",
  });
  let doc = step(null, { id: "c", fieldId: "f", type: "field.create", doc: seed, baseVersion: 0 });
  const syrah = freshVarietal({ id: "syrah", name: "Syrah", color: "#7a1f2b" });
  let gren = freshVarietal({ id: "gren", name: "Grenache", color: "#6a8f4e" });
  gren = withAge(gren, "baby1", 2026);
  doc = step(doc, { id: "s", fieldId: "f", type: "varietal.create", baseVersion: 0, varietal: syrah, cells: [] });
  doc = step(doc, { id: "g", fieldId: "f", type: "varietal.create", baseVersion: 0, varietal: gren, cells: [] });
  assert.equal(theoryLine(doc, "syrah", 2026).stage, "Dormant");
  assert.equal(theoryLine(doc, "gren", 2026).stage, "Dormant");
  assert.equal(theoryLine(doc, "field", 2026).stage, "Dormant");
  assert.equal(theoryLine(doc, "field", 2026).stageDots, undefined);
  const plan = read("../../components/field/plan-screen.tsx");
  assert.doesNotMatch(plan, /\?\? "Stage"/);
  assert.match(plan, /theory\.stage \|\| "Dormant"/);
  assert.match(plan, /sp-stage-dots/);
  const moved = { ...gren, blockStage: { season: 2026, stage: "Grow" as const, setAt: "2026-06-01T00:00:00.000Z" } };
  doc.varietals = doc.varietals.map((item) => item.id === "gren" ? moved : item);
  const mixed = theoryLine(doc, "field", 2026);
  assert.equal(mixed.stage, null);
  assert.deepEqual(mixed.stageDots?.map((dot) => dot.stage), ["Dormant", "Grow"]);
  assert.equal(mixed.missing.includes("stage"), false);
});

test("a baby block's data stages are the 4-stage rail, and the season after Year 2 is the 9", () => {
  const baby = withAge(freshVarietal({ id: "g", name: "Grenache", color: "#6a8f4e" }), "baby1", 2026);
  assert.deepEqual(stageRail(baby, 2026), ["Dormant", "Budbreak", "Grow", "Post"]);
  assert.deepEqual(stageRail(baby, 2027), ["Dormant", "Budbreak", "Grow", "Post"]);
  assert.equal(stageRail(baby, 2028).length, 9);
  assert.equal(stageRail(baby, 2028).includes("Bloom"), true);
  assert.equal(stageRail(baby, 2028).includes("Grow"), false);
  const year2 = withAge(freshVarietal({ id: "g2", name: "Grenache", color: "#6a8f4e" }), "baby2", 2026);
  assert.equal(stageRail(year2, 2026).length, 4);
  assert.equal(stageRail(year2, 2027).length, 9);
  const book = read("../../components/field/book-pages.tsx");
  const block = book.slice(book.indexOf("function StagesBlock"), book.indexOf("function HarvestBlock"));
  assert.match(block, /stageRail\(/);
  assert.doesNotMatch(block, /\["budbreak", "bloom", "veraison", "harvest"\]/);
});

test("the new varietal harvest window defaults to the current season year", () => {
  assert.equal(seasonOf("2026-11-13", 34), 2026);
  const book = read("../../components/field/book-pages.tsx");
  assert.doesNotMatch(book, /2024-09-15|2024-10-15|`2024-\$\{/);
  assert.match(book, /\$\{seasonYear\}-09-15/);
  assert.match(book, /\$\{seasonYear\}-10-15/);
  const plan = read("../../components/field/plan-screen.tsx");
  const css = read("../../season-ui.css");
  assert.match(plan, /className="sp-meta sp-field"/);
  assert.doesNotMatch(plan, /aria-label="Field"[^>]*marginLeft/);
  assert.match(css, /\.sp-page label\.sp-field \.sp-select[\s\S]*max-width:\s*100%/);
});
