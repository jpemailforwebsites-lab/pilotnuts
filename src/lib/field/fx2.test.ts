import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";
import { rootstockOp, rootstockView, blockFactsOp } from "./block-facts.ts";
import { fieldFromJson, fieldToJson } from "./csv.ts";
import { blankField, normalizeDoc } from "./doc.ts";
import { currentFieldSeason } from "./field-season.ts";
import { applyOp } from "./ops.ts";
import { seasonViewOp, stageSetOp, viewSeason } from "./phenology.ts";
import { freshVarietal } from "./season.ts";
import { buildSnapshotPayload } from "./snapshot-payload.ts";
import type { FieldDoc, Op } from "./types.ts";

// Same localStorage shim as fx1.test.ts / stage-keys.test.ts.
const store = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", {
  configurable: true,
  value: {
    getItem: (key: string) => (store.has(key) ? store.get(key)! : null),
    setItem: (key: string, value: string) => { store.set(key, String(value)); },
    removeItem: (key: string) => { store.delete(key); },
    clear: () => { store.clear(); },
    key: (index: number) => [...store.keys()][index] ?? null,
    get length() { return store.size; },
  },
});

const F = "5e6fd41f-d5b6-4be9-9471-cda2bb29bff3";
const TODAY = "2026-11-17";
type PaintOp = Extract<Op, { type: "paint" }>;

function at(minute: number): string {
  return new Date(Date.UTC(2026, 4, 20, 12, minute)).toISOString();
}

// Same fixture as fx1.test.ts (copied, not imported: importing a test file re-runs its tests).
function step(doc: FieldDoc | null, op: Op | null): FieldDoc {
  if (!op) throw new Error("expected an op");
  const next = applyOp(doc, op);
  if (!next.ok) throw new Error(`${op.type}: ${next.reason}`);
  return next.doc;
}
function vineyard(): FieldDoc {
  const seed = blankField({
    id: F, name: "Block", rows: 2, vinesPerRow: 2, vineFt: 6, rowFt: 10, headlandFt: 0,
    lat: 34, lon: -120, elevationFt: 100, weatherZip: "93446", timezone: "America/Los_Angeles", property: "Ranch", now: "2026-03-01T12:00:00.000Z",
  });
  seed.acresOverride = 0.65;
  let doc = step(null, { id: "create", fieldId: F, type: "field.create", doc: seed, baseVersion: 0 });
  doc = step(doc, {
    id: "va", fieldId: F, type: "varietal.create", baseVersion: 0,
    varietal: freshVarietal({ id: "cab", name: "Cabernet", color: "#7a1f2b" }),
    cells: [{ r: 1, v: 1, before: "" }, { r: 1, v: 2, before: "" }],
  });
  for (let i = 0; i < doc.states.length; i += 1) if (doc.states[i] !== "black") doc.states[i] = "live";
  return doc;
}
// R9 shape: 2026 advanced through Post, 2027 Dormant -> Bloom, then the chip set back to 2026.
function chipBehind(): FieldDoc {
  let doc = vineyard();
  let minute = 0;
  for (const stage of ["Dormant", "Budbreak", "Shoot", "Bloom", "Set", "Lag", "Veraison", "Harvest", "Post"] as const) {
    doc = step(doc, stageSetOp(doc, 2026, stage, at(minute++)));
  }
  for (const stage of ["Dormant", "Budbreak", "Shoot", "Bloom"] as const) {
    doc = step(doc, stageSetOp(doc, 2027, stage, at(minute++)));
  }
  return step(doc, seasonViewOp(doc, 2026));
}

// A paint op shaped like the field-app Mark writes. `season` omitted = a legacy op.
function paint(doc: FieldDoc, id: string, cells: PaintOp["cells"], proofKind: PaintOp["proofKind"], season?: number): PaintOp {
  return {
    id, clientId: id, fieldId: doc.id, type: "paint", baseVersion: doc.version,
    ...(season === undefined ? {} : { season }),
    cells, proofKind,
  };
}

// Row 1 vine 1 is cell index 0 ((r - 1) * vinesPerRow + (v - 1)).
const R1V1 = "0";

function source(rel: string): string {
  return readFileSync(new URL(rel, import.meta.url), "utf8");
}

test("FX-2 1. a Mark paint with the chip on 2026 saves under the field's season 2027", () => {
  const doc = chipBehind();
  assert.equal(viewSeason(doc, TODAY), 2026);
  const season = currentFieldSeason(doc, [], TODAY);
  assert.equal(season, 2027);
  const op = paint(doc, "mark-1", [
    { r: 1, v: 1, state: "baby", before: "live" },
    { r: 1, v: 2, state: "dead", before: "live" },
  ], "box_mark", season);
  assert.equal(op.season, 2027);
  const saved = step(doc, op);
  assert.equal(saved.plantedSeason?.[R1V1], 2027);
  assert.equal(saved.states[0], "baby");
  assert.equal(saved.states[1], "dead");
});

test("FX-2 2. undo after a Mark puts the restored young vine in the field's season; the legacy fallback is unchanged", () => {
  let doc = chipBehind();
  doc = step(doc, paint(doc, "mark-young", [{ r: 1, v: 1, state: "baby", before: "live", plantedOn: "2027-04-01" }], "mark", currentFieldSeason(doc, [], TODAY)));
  assert.equal(doc.plantedDate?.[R1V1], "2027-04-01");
  doc = step(doc, paint(doc, "mark-live", [{ r: 1, v: 1, state: "live", before: "baby" }], "mark", currentFieldSeason(doc, [], TODAY)));
  assert.equal(doc.plantedSeason?.[R1V1], undefined);
  assert.equal(doc.plantedDate?.[R1V1], undefined);
  const undoCell: PaintOp["cells"] = [{ r: 1, v: 1, state: "baby", before: "live" }];
  const restored = step(doc, paint(doc, "undo-1", undoCell, "undo", currentFieldSeason(doc, [], TODAY)));
  assert.equal(restored.states[0], "baby");
  assert.equal(restored.plantedSeason?.[R1V1], 2027);
  // An undo op with no season (what use-book sent before FX-2) still falls back to the chip.
  const legacy = step(doc, paint(doc, "undo-legacy", undoCell, "undo"));
  assert.equal(legacy.plantedSeason?.[R1V1], 2026);
});

test("FX-2 3. an old op keeps its stored season, and nothing is migrated", () => {
  const doc = chipBehind();
  const painted = step(doc, paint(doc, "old-op", [{ r: 1, v: 1, state: "baby", before: "live" }], "mark", 2026));
  assert.equal(painted.plantedSeason?.[R1V1], 2026);
  const after = step(painted, seasonViewOp(painted, 2025));
  assert.deepEqual(after.plantedSeason, painted.plantedSeason);
});

test("FX-2 4. Plan no longer renders Block facts, and the card file is gone", () => {
  const plan = source("../../components/field/plan-screen.tsx");
  assert.equal(plan.includes("BlockFactsCard"), false);
  assert.equal(plan.includes("block-facts-card"), false);
  assert.equal(existsSync(new URL("../../components/field/block-facts-card.tsx", import.meta.url)), false);
});

test("FX-2 5. every Mark write uses the field season, and both undo callers pass it (source check)", () => {
  const app = source("../../components/field/field-app.tsx");
  assert.equal(app.match(/\bseason:\s*viewSeason\(/g)?.length ?? 0, 0);
  assert.equal(app.match(/\bseason:\s*currentFieldSeason\(/g)?.length ?? 0, 4);
  // Whitespace-tolerant, in case the formatter wraps a call.
  assert.equal(app.match(/\bundoMark\(/g)?.length ?? 0, 2);
  assert.equal(app.match(/\bundoMark\(\s*[\w.]+\s*,\s*currentFieldSeason\(/g)?.length ?? 0, 2);
  const book = source("../../components/field/use-book.ts");
  assert.equal(book.match(/proofKind: "undo"/g)?.length ?? 0, 1);
  assert.match(book, /season:\s*season\s*\?\?\s*\(/);
});

test("FX-2 6. Block facts and rootstock survive in the doc, reload, JSON export and the snapshot", () => {
  let doc = vineyard();
  const p0 = buildSnapshotPayload(doc, "cab", 2026);
  doc = step(doc, blockFactsOp(doc, { irrigation: "drip" }, at(1)));
  doc = step(doc, blockFactsOp(doc, { floor: "legume" }, at(2)));
  doc = step(doc, rootstockOp(doc, rootstockView(doc, "cab").varietal!, "1103P"));
  const want = { irrigation: "drip", floor: "legume", updatedAt: at(2) };
  assert.deepEqual(doc.blockFacts, want);
  assert.deepEqual(normalizeDoc(JSON.parse(JSON.stringify(doc)) as FieldDoc).blockFacts, want);
  const back = fieldFromJson(fieldToJson(doc), at(3));
  if (!back.ok) throw new Error(back.reason);
  assert.deepEqual(back.doc.blockFacts, want);
  assert.equal(back.doc.varietals.find((item) => item.id === "cab")?.rootstock, "1103P");
  const p1 = buildSnapshotPayload(doc, "cab", 2026);
  assert.equal(p1.rootstock, "1103P");
  assert.equal(JSON.stringify(p1.soil), JSON.stringify(p0.soil));
  assert.equal(JSON.stringify(p1.foliar), JSON.stringify(p0.foliar));
  assert.deepEqual(Object.keys(p1).sort(), Object.keys(p0).sort());
});
