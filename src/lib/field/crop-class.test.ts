import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { blankField, normalizeDoc } from "./doc.ts";
import { applyOp, invertOp, replay } from "./ops.ts";
import { freshVarietal, normalizeVarietal } from "./season.ts";
import { explicitCropId, hasOldCropTag, varietalCropId } from "./crop-class.ts";
import type { FieldDoc, Op } from "./types.ts";

function field(): FieldDoc {
  return blankField({
    id: "f",
    name: "North",
    rows: 3,
    vinesPerRow: 3,
    vineFt: 6,
    rowFt: 10,
    headlandFt: 12,
    lat: 33.4,
    lon: -112,
    elevationFt: 1000,
    weatherZip: "85001",
    timezone: "America/Phoenix",
    property: "Home ranch",
    now: "2026-03-01T12:00:00.000Z",
  });
}

function cell(doc: FieldDoc, r: number, v: number) {
  return { r, v, before: "", beforeCrop: doc.cropIds?.[((r - 1) * doc.vinesPerRow) + (v - 1)] ?? "", beforeVarietal: doc.varietalIds[((r - 1) * doc.vinesPerRow) + (v - 1)] ?? "" };
}

test("a cultivar name is not a crop, and a missing grid is not grapes", () => {
  assert.equal(explicitCropId("Cabernet"), "");
  assert.equal(explicitCropId("grape"), "grape");
  const named = normalizeVarietal({ id: "c", name: "Cabernet", color: "#6e7f99", cropId: "Cabernet" });
  assert.equal(varietalCropId(named), "");
  const kept = normalizeVarietal({ id: "b", name: "Bluecrop", color: "#6e7f99", cropId: "blueberry" });
  assert.equal(varietalCropId(kept), "blueberry");
  const legacy = field();
  delete legacy.cropIds;
  const next = normalizeDoc(legacy);
  assert.equal(next.cropIds, undefined);
  assert.equal(next.varietalIds.every((id) => id === ""), true);
});

test("assignment dedupes, stays mixed until saved, and replays as one transaction", () => {
  let doc = field();
  const grape = { ...freshVarietal({ id: "g", name: "Grenache", color: "#6e7f99" }), cropId: "grape" };
  const created = applyOp(doc, { id: "g", fieldId: "f", type: "varietal.create", baseVersion: 0, varietal: grape, cells: [] });
  if (!created.ok) throw new Error(created.reason);
  doc = created.doc;
  const berry = { ...freshVarietal({ id: "b", name: "Bluecrop", color: "#7d9a78" }), cropId: "blueberry" };
  const first: Op = { id: "c1", fieldId: "f", type: "crop.assign", cropId: "grape", varietalId: "g", baseVersion: 0, cells: [cell(doc, 1, 1), cell(doc, 1, 1)] };
  assert.equal(applyOp(doc, first).ok, false);
  const saved = applyOp(doc, { ...first, cells: [cell(doc, 1, 1), cell(doc, 1, 2)] });
  assert.equal(saved.ok, true);
  if (!saved.ok) return;
  doc = saved.doc;
  assert.equal(doc.cropIds?.[0], "grape");
  assert.equal(doc.varietalIds[0], "g");
  const again = applyOp(doc, { id: "c1b", fieldId: "f", type: "crop.assign", cropId: "grape", varietalId: "g", baseVersion: 0, cells: [cell(doc, 1, 1)] });
  assert.equal(again.ok, true);
  if (!again.ok) return;
  assert.equal(again.doc.cropIds?.[0], "grape");
  assert.equal(again.doc.varietalIds[0], "g");
  const mixed = applyOp(doc, { id: "c2", fieldId: "f", type: "crop.assign", cropId: "blueberry", varietalId: "b", varietal: berry, baseVersion: 0, cells: [cell(doc, 2, 1)] });
  assert.equal(mixed.ok, true);
  if (!mixed.ok) return;
  assert.equal(mixed.doc.cropIds?.[3], "blueberry");
  assert.equal(mixed.doc.varietals.find((item) => item.id === "b")?.cropId, "blueberry");
  const undone = replay(field(), []);
  assert.equal(undone.doc?.cropIds?.some(Boolean), false);
  const without = replay(field(), [
    { id: "g", fieldId: "f", type: "varietal.create", baseVersion: 0, varietal: grape, cells: [] },
  ]);
  assert.equal(without.doc?.varietals.some((item) => item.id === "b"), false);
  assert.equal(without.doc?.cropIds?.some(Boolean), false);
});

test("an incompatible varietal is cleared and a compatible one stays", () => {
  let doc = field();
  const grape = { ...freshVarietal({ id: "g", name: "Grenache", color: "#6e7f99" }), cropId: "grape" };
  doc = (applyOp(doc, { id: "g", fieldId: "f", type: "varietal.create", baseVersion: 0, varietal: grape, cells: [cell(doc, 1, 1)] }) as { ok: true; doc: FieldDoc }).doc;
  const clash = applyOp(doc, { id: "c", fieldId: "f", type: "crop.assign", cropId: "blueberry", varietalId: null, baseVersion: 0, cells: [cell(doc, 1, 1)] });
  assert.equal(clash.ok, true);
  if (!clash.ok) return;
  assert.equal(clash.doc.cropIds?.[0], "blueberry");
  assert.equal(clash.doc.varietalIds[0], "");
  assert.equal(clash.doc.varietals.find((item) => item.id === "g")?.name, "Grenache");
  const plain = freshVarietal({ id: "p", name: "Unlabeled", color: "#7d9a78" });
  let open = field();
  open = (applyOp(open, { id: "p", fieldId: "f", type: "varietal.create", baseVersion: 0, varietal: plain, cells: [cell(open, 1, 1)] }) as { ok: true; doc: FieldDoc }).doc;
  const kept = applyOp(open, { id: "k", fieldId: "f", type: "crop.assign", cropId: "blueberry", varietalId: null, baseVersion: 0, cells: [cell(open, 1, 1)] });
  assert.equal(kept.ok, true);
  if (!kept.ok) return;
  assert.equal(kept.doc.varietalIds[0], "p");
});

test("undo restores the crop and the varietal together", () => {
  let doc = field();
  const grape = { ...freshVarietal({ id: "g", name: "Grenache", color: "#6e7f99" }), cropId: "grape" };
  doc = (applyOp(doc, { id: "g", fieldId: "f", type: "varietal.create", baseVersion: 0, varietal: grape, cells: [] }) as { ok: true; doc: FieldDoc }).doc;
  const op: Op = { id: "c", fieldId: "f", type: "crop.assign", cropId: "grape", varietalId: "g", baseVersion: 0, cells: [cell(doc, 1, 1)] };
  const saved = applyOp(doc, op);
  assert.equal(saved.ok, true);
  if (!saved.ok) return;
  const back = invertOp(op);
  assert.ok(back);
  const restored = applyOp(saved.doc, back!);
  assert.equal(restored.ok, true);
  if (!restored.ok) return;
  assert.equal(restored.doc.cropIds?.[0] ?? "", "");
  assert.equal(restored.doc.varietalIds[0], "");
});

test("group has no Crop and view has no Crops", () => {
  const app = readFileSync(new URL("../../components/field/field-app.tsx", import.meta.url), "utf8");
  const group = app.slice(app.indexOf('tool === "group" && selection.length > 0'));
  const valve = group.indexOf(">Valve<");
  const varietal = group.indexOf(">Varietal<");
  const issue = group.indexOf(">Post issue<");
  assert.ok(valve >= 0 && varietal > valve && issue > varietal);
  assert.equal(group.slice(0, issue).includes(">Crop<"), false);
  assert.equal(app.includes(">Crops<"), false);
  assert.equal(app.includes("Close crops"), false);
  assert.equal(app.includes("No icons"), false);
  assert.equal(app.includes("Every plot"), false);
  assert.equal(app.includes("Fenced areas"), false);
  const page = readFileSync(new URL("../../components/field/book-pages.tsx", import.meta.url), "utf8");
  assert.equal(page.includes("function CropAssignScreen"), false);
  assert.equal(page.includes('type: "crop.assign"'), false);
  const map = readFileSync(new URL("../../components/field/map-canvas.tsx", import.meta.url), "utf8");
  assert.equal(map.includes("cropDisplay"), false);
  assert.equal(map.includes("paintCrops"), false);
});

test("an old crop tag is noted and a field save does not rewrite it", () => {
  let doc = field();
  doc.cropIds = ["blueberry", "", "", "", "", "", "", "", ""];
  const berry = { ...freshVarietal({ id: "b", name: "Bluecrop", color: "#7d9a78" }), cropId: "blueberry" };
  doc.varietals = [berry];
  doc.grapeUse = "table";
  const opened = normalizeDoc(doc);
  assert.equal(hasOldCropTag(opened), true);
  assert.equal(opened.cropIds?.[0], "blueberry");
  assert.equal(opened.varietals[0]?.cropId, "blueberry");
  assert.equal(opened.grapeUse, "table");
  const saved = applyOp(opened, { id: "m", fieldId: "f", type: "field.meta", baseVersion: 0, patch: { name: "North renamed" } });
  assert.equal(saved.ok, true);
  if (!saved.ok) return;
  assert.equal(saved.doc.name, "North renamed");
  assert.deepEqual(saved.doc.cropIds, opened.cropIds);
  assert.equal(saved.doc.varietals[0]?.cropId, "blueberry");
  assert.equal(saved.doc.grapeUse, "table");
  const grapeOnly = field();
  grapeOnly.cropIds = ["grape", "grape"];
  assert.equal(hasOldCropTag(normalizeDoc(grapeOnly)), false);
  const junk = field();
  junk.grapeUse = "pear" as "wine";
  const cleaned = normalizeDoc(junk);
  assert.equal(cleaned.grapeUse, undefined);
});
