import assert from "node:assert/strict";
import test from "node:test";
import { fieldFromJson, fieldToJson } from "./csv.ts";
import { blankField, normalizeDoc } from "./doc.ts";
import { applyOp } from "./ops.ts";
import { freshVarietal } from "./season.ts";
import { seasonTable } from "./season-plan.ts";
import type { FieldDoc, Op } from "./types.ts";
import {
  BLOCK_FLOOR_CHIPS,
  BLOCK_IRRIGATION_CHIPS,
  BLOCK_PRUNINGS_CHIPS,
  blockFactsOp,
  blockFactsSummary,
  cleanBlockFacts,
  rootstockOp,
  rootstockView,
} from "./block-facts.ts";

function step(doc: FieldDoc | null, op: Op | null): FieldDoc {
  if (!op) throw new Error("expected an op");
  const next = applyOp(doc, op);
  if (!next.ok) throw new Error(`${op.type}: ${next.reason}`);
  return next.doc;
}

function block(): FieldDoc {
  const seed = blankField({
    id: "f", name: "Block", rows: 2, vinesPerRow: 4, vineFt: 6, rowFt: 10, headlandFt: 0,
    lat: 34, lon: -120, elevationFt: 100, weatherZip: "93446", timezone: "America/Los_Angeles", property: "Ranch", now: "2026-06-01T12:00:00.000Z",
  });
  let doc = step(null, { id: "create", fieldId: "f", type: "field.create", doc: seed, baseVersion: 0 });
  doc = step(doc, {
    id: "cab", fieldId: "f", type: "varietal.create", baseVersion: 0,
    varietal: freshVarietal({ id: "cab", name: "Cabernet", color: "#7a1f2b" }),
    cells: [{ r: 1, v: 1, before: "" }, { r: 1, v: 2, before: "" }],
  });
  doc = step(doc, {
    id: "psy", fieldId: "f", type: "varietal.create", baseVersion: 0,
    varietal: freshVarietal({ id: "psy", name: "Petite Syrah", color: "#5a2a44" }),
    cells: [{ r: 2, v: 1, before: "" }],
  });
  return doc;
}

function facts(doc: FieldDoc): Record<string, unknown> {
  const out: Record<string, unknown> = { ...(doc.blockFacts ?? {}) };
  delete out.updatedAt;
  return out;
}

test("block fact chips map to the stored keys only", () => {
  assert.deepEqual(BLOCK_IRRIGATION_CHIPS.map((chip) => [chip.label, chip.key]), [["None", "none"], ["Drip", "drip"], ["Sprinkler", "sprinkler"], ["Furrow", "furrow"]]);
  assert.deepEqual(BLOCK_FLOOR_CHIPS.map((chip) => [chip.label, chip.key]), [["Legume", "legume"], ["Winter", "winter"], ["Summer", "summer"], ["Sod", "sod"], ["Bare", "bare"]]);
  assert.deepEqual(BLOCK_PRUNINGS_CHIPS.map((chip) => [chip.label, chip.key]), [["Left", "left"], ["Removed", "removed"]]);
});

test("summary reads irrigation · floor · prunings with dashes, no Deficit", () => {
  assert.equal(blockFactsSummary(undefined), "— · — · —");
  assert.equal(blockFactsSummary({ irrigation: "drip", deficit: true }), "Drip · — · —");
  assert.equal(blockFactsSummary({ irrigation: "furrow", floor: "sod", prunings: "removed" }), "Furrow · Sod · Removed");
});

test("each tap is one upsert on one object; the same value again writes nothing", () => {
  let doc = block();
  assert.equal(doc.blockFacts, undefined);
  doc = step(doc, blockFactsOp(doc, { irrigation: "drip" }, "2026-06-02T00:00:00.000Z"));
  doc = step(doc, blockFactsOp(doc, { floor: "sod" }, "2026-06-03T00:00:00.000Z"));
  assert.deepEqual(facts(doc), { irrigation: "drip", floor: "sod" });
  assert.equal(Array.isArray(doc.blockFacts), false);
  assert.equal(doc.blockFacts?.updatedAt, "2026-06-03T00:00:00.000Z");
  assert.equal(blockFactsOp(doc, { irrigation: "drip" }), null);
  assert.equal(blockFactsOp(doc, { floor: "sod" }), null);
  assert.equal(blockFactsOp(doc, { prunings: null }), null);
  doc = step(doc, blockFactsOp(doc, { irrigation: "furrow" }));
  assert.deepEqual(facts(doc), { irrigation: "furrow", floor: "sod" });
});

test("clearing drops the key, and clearing the last key removes blockFacts even after the op crosses JSON", () => {
  let doc = block();
  doc = step(doc, blockFactsOp(doc, { prunings: "left" }));
  doc = step(doc, blockFactsOp(doc, { floor: "legume" }));
  doc = step(doc, blockFactsOp(doc, { prunings: null }));
  assert.deepEqual(facts(doc), { floor: "legume" });
  const wire = JSON.parse(JSON.stringify(blockFactsOp(doc, { floor: null }))) as Op;
  doc = step(doc, wire);
  assert.equal("blockFacts" in doc, false);
  assert.equal(blockFactsOp(doc, { floor: null }), null);
});

test("Deficit is kept only with Drip and is not turned on by picking Drip", () => {
  let doc = block();
  assert.equal(blockFactsOp(doc, { deficit: true }), null);
  doc = step(doc, blockFactsOp(doc, { irrigation: "drip" }));
  assert.deepEqual(facts(doc), { irrigation: "drip" });
  doc = step(doc, blockFactsOp(doc, { deficit: true }));
  assert.deepEqual(facts(doc), { irrigation: "drip", deficit: true });
  doc = step(doc, blockFactsOp(doc, { irrigation: "sprinkler" }));
  assert.deepEqual(facts(doc), { irrigation: "sprinkler" });
  assert.equal(blockFactsOp(doc, { deficit: true }), null);
  doc = step(doc, blockFactsOp(doc, { irrigation: "drip" }));
  assert.deepEqual(facts(doc), { irrigation: "drip" });
});

test("unknown values are dropped on write, reload and import", () => {
  assert.deepEqual(cleanBlockFacts({ irrigation: "flood", floor: "sod", deficit: true, rootstock: "1103P" }), { floor: "sod" });
  assert.equal(cleanBlockFacts([]), undefined);
  assert.equal(cleanBlockFacts({ deficit: true }), undefined);
  let doc = block();
  doc = step(doc, { id: "junk", fieldId: doc.id, type: "field.meta", baseVersion: doc.version, patch: { blockFacts: { irrigation: "flood", floor: "bare" } } } as unknown as Op);
  assert.deepEqual(facts(doc), { floor: "bare" });
  const raw = { ...doc, blockFacts: { irrigation: "drip", deficit: "yes", prunings: "burned" } } as unknown as FieldDoc;
  assert.deepEqual(normalizeDoc(raw).blockFacts, { irrigation: "drip" });
});

test("block facts survive reload and JSON field export", () => {
  let doc = block();
  doc = step(doc, blockFactsOp(doc, { irrigation: "drip" }, "2026-06-02T00:00:00.000Z"));
  doc = step(doc, blockFactsOp(doc, { deficit: true }, "2026-06-02T00:01:00.000Z"));
  doc = step(doc, blockFactsOp(doc, { prunings: "removed" }, "2026-06-02T00:02:00.000Z"));
  const want = { irrigation: "drip", deficit: true, prunings: "removed", updatedAt: "2026-06-02T00:02:00.000Z" };
  assert.deepEqual(doc.blockFacts, want);
  assert.deepEqual(normalizeDoc(JSON.parse(JSON.stringify(doc)) as FieldDoc).blockFacts, want);
  const back = fieldFromJson(fieldToJson(doc), "2026-06-03T00:00:00.000Z");
  if (!back.ok) throw new Error(back.reason);
  assert.deepEqual(back.doc.blockFacts, want);
});

test("Plan rates do not read block facts", () => {
  let doc = block();
  const before = JSON.stringify(seasonTable(doc, "field", 2026));
  doc = step(doc, blockFactsOp(doc, { irrigation: "furrow" }));
  doc = step(doc, blockFactsOp(doc, { floor: "legume" }));
  assert.equal(JSON.stringify(seasonTable(doc, "field", 2026)), before);
});

test("rootstock is one varietal.patch on one varietal, never blockFacts", () => {
  let doc = block();
  const view = rootstockView(doc, "cab");
  assert.equal(view.text, "");
  assert.equal(view.varietal?.id, "cab");
  const op = rootstockOp(doc, view.varietal!, "  1103P ");
  assert.equal(op?.type, "varietal.patch");
  assert.equal(JSON.stringify(op).includes("blockFacts"), false);
  doc = step(doc, op);
  assert.equal(doc.varietals.length, 2);
  assert.equal(doc.varietals.find((item) => item.id === "cab")?.rootstock, "1103P");
  assert.equal(doc.varietals.find((item) => item.id === "psy")?.rootstock, "");
  assert.equal(doc.blockFacts, undefined);
  assert.equal(rootstockOp(doc, rootstockView(doc, "cab").varietal!, "1103P"), null);
  const long = rootstockOp(doc, rootstockView(doc, "cab").varietal!, "x".repeat(60));
  if (!long || long.type !== "varietal.patch") throw new Error("expected varietal.patch");
  assert.equal(long.varietal.rootstock.length, 40);
});

test("whole field: shared text shows, mixed shows blank, and a multi-varietal field offers no editor", () => {
  let doc = block();
  assert.deepEqual(rootstockView(doc, "field"), { text: "", varietal: null });
  doc = step(doc, rootstockOp(doc, rootstockView(doc, "cab").varietal!, "1103P"));
  assert.deepEqual(rootstockView(doc, "field"), { text: "", varietal: null });
  doc = step(doc, rootstockOp(doc, rootstockView(doc, "psy").varietal!, "1103P"));
  assert.deepEqual(rootstockView(doc, "field"), { text: "1103P", varietal: null });
  const single = { ...doc, varietals: doc.varietals.map((item) => item.id === "psy" ? { ...item, deletedAt: "2026-06-01T00:00:00.000Z" } : item) };
  assert.equal(rootstockView(single, "field").varietal?.id, "cab");
});
