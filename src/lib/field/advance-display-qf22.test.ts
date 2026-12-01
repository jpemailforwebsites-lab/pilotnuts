import assert from "node:assert/strict";
import test from "node:test";
import { applyOp, summarizeOp } from "./ops.ts";
import { setStage, stageOf } from "./budget-stage.ts";
import { advanceOp, varietalDisplayStage } from "./phenology.ts";
import type { FieldDoc } from "./types.ts";

function minimalDoc(varietals: { id: string; name: string; stageName?: string }[]): FieldDoc {
  return {
    id: "f1",
    name: "QA field",
    version: 1,
    createdAt: "2026-01-01T00:00:00.000Z",
    lat: 0,
    varietals: varietals.map((v) => ({
      id: v.id,
      name: v.name,
      color: "#000",
      berry: "red" as const,
      use: "wine" as const,
      style: "still" as const,
      clone: "",
      rootstock: "",
      yearPlanted: null,
      trellis: "",
      notes: "",
      deletedAt: null,
      targets: { brixLo: 0, brixHi: 0, phLo: null, phHi: null, taLo: null, taHi: null },
      kc: {},
      harvestFrom: "",
      harvestTo: "",
      ...(v.stageName ? { stage: { name: v.stageName, season: 2026, setAt: "2026-01-01T00:00:00.000Z", setBy: "user" as const } } : {}),
    })),
  } as unknown as FieldDoc;
}

test("QF-22 mature Advance persists display stage; rail name stays aliased; reader returns display with empty device map", () => {
  const today = "2026-06-01";
  let doc = minimalDoc([{ id: "v1", name: "QA Varietal 1", stageName: "Budbreak" }]);

  const opShoot = advanceOp(doc, "v1", "Shoot", today, "2026-06-01T12:00:00.000Z");
  assert.ok(opShoot);
  const appliedShoot = applyOp(doc, opShoot!);
  assert.equal(appliedShoot.ok, true);
  if (!appliedShoot.ok) return;
  doc = appliedShoot.doc;
  const stShoot = doc.varietals.find((v) => v.id === "v1")!.stage!;
  assert.equal(stShoot.name, "Budbreak");
  assert.equal(stShoot.display, "Shoot");
  assert.equal(varietalDisplayStage(doc, "v1"), "Shoot");
  assert.equal(stageOf(doc, "v1"), "Budbreak");

  const opLag = setStage(doc, "v1", "Lag", today, "2026-06-01T12:00:01.000Z");
  assert.ok(opLag);
  const appliedLag = applyOp(doc, opLag!);
  assert.equal(appliedLag.ok, true);
  if (!appliedLag.ok) return;
  doc = appliedLag.doc;
  assert.equal(doc.varietals[0]!.stage!.name, "Set");
  assert.equal(doc.varietals[0]!.stage!.display, "Lag");
  assert.equal(varietalDisplayStage(doc, "v1"), "Lag");

  const opHarvest = setStage(doc, "v1", "Harvest", today, "2026-06-01T12:00:02.000Z");
  assert.ok(opHarvest);
  const appliedHarvest = applyOp(doc, opHarvest!);
  assert.equal(appliedHarvest.ok, true);
  if (!appliedHarvest.ok) return;
  doc = appliedHarvest.doc;
  assert.equal(doc.varietals[0]!.stage!.name, "Veraison");
  assert.equal(doc.varietals[0]!.stage!.display, "Harvest");
  assert.equal(varietalDisplayStage(doc, "v1"), "Harvest");

  const opBloom = setStage(doc, "v1", "Bloom", today, "2026-06-01T12:00:03.000Z");
  assert.ok(opBloom);
  const appliedBloom = applyOp(doc, opBloom!);
  assert.equal(appliedBloom.ok, true);
  if (!appliedBloom.ok) return;
  doc = appliedBloom.doc;
  assert.equal(doc.varietals[0]!.stage!.name, "Bloom");
  assert.equal(varietalDisplayStage(doc, "v1"), "Bloom");
});

test("QF-22 step back from Shoot restores Budbreak display", () => {
  const today = "2026-06-01";
  let doc = minimalDoc([{ id: "v1", name: "QA Varietal 1", stageName: "Budbreak" }]);
  const op = advanceOp(doc, "v1", "Shoot", today, "2026-06-01T12:00:00.000Z")!;
  doc = (applyOp(doc, op) as { ok: true; doc: FieldDoc }).doc;
  const back = setStage(doc, "v1", "Budbreak", today, "2026-06-01T12:00:01.000Z")!;
  doc = (applyOp(doc, back) as { ok: true; doc: FieldDoc }).doc;
  const st = doc.varietals[0]!.stage!;
  assert.equal(st.name, "Budbreak");
  assert.equal(varietalDisplayStage(doc, "v1"), "Budbreak");
});

test("QF-22 old record with no display reads as before", () => {
  const doc = minimalDoc([{ id: "v1", name: "QA Varietal 1", stageName: "Budbreak" }]);
  assert.equal(varietalDisplayStage(doc, "v1"), "Budbreak");
  assert.equal(stageOf(doc, "v1"), "Budbreak");
});

test("QF-22 advancing A leaves B unchanged", () => {
  const today = "2026-06-01";
  let doc = minimalDoc([
    { id: "a", name: "A", stageName: "Budbreak" },
    { id: "b", name: "B", stageName: "Bloom" },
  ]);
  const op = advanceOp(doc, "a", "Shoot", today, "2026-06-01T12:00:00.000Z")!;
  doc = (applyOp(doc, op) as { ok: true; doc: FieldDoc }).doc;
  assert.equal(doc.varietals.find((v) => v.id === "b")!.stage!.name, "Bloom");
  assert.equal(varietalDisplayStage(doc, "b"), "Bloom");
});

test("QF-22 stage log / op summary names the varietal and the display stage", () => {
  const today = "2026-06-01";
  const doc = minimalDoc([{ id: "v1", name: "QA Varietal 1", stageName: "Budbreak" }]);
  const op = advanceOp(doc, "v1", "Shoot", today, "2026-06-01T12:00:00.000Z")!;
  const summary = summarizeOp(op);
  assert.match(summary, /Moved QA Varietal 1 to Shoot/);
});
