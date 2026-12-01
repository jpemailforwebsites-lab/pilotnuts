import assert from "node:assert/strict";
import test from "node:test";
import { blankField, normalizeDoc } from "./doc.ts";
import { applyOp } from "./ops.ts";
import { cleanSample, normalizeRipeness, sampleIssues } from "./season.ts";
import type { FieldDoc, HarvestRecord, Op, RipenessSample } from "./types.ts";

function grid(): FieldDoc {
  return blankField({
    id: "f1",
    name: "North",
    rows: 2,
    vinesPerRow: 5,
    vineFt: 6,
    rowFt: 8,
    headlandFt: 12,
    lat: null,
    lon: null,
    weatherZip: null,
    now: "2026-09-20T00:00:00.000Z",
  });
}

function pick(id: string): HarvestRecord {
  return {
    id,
    date: "2026-09-20",
    varietalId: "",
    tons: 2.5,
    plantedAcres: 1,
    plantedVines: 10,
  };
}

function sample(id: string, extra: Partial<RipenessSample>): RipenessSample {
  return {
    id,
    date: "2026-09-20",
    varietalId: "",
    brixTenths: 230,
    ph: 3.4,
    ta: 6.2,
    berries: null,
    method: "harvest",
    ...extra,
  };
}

type WithoutEnvelope<T> = T extends unknown ? Omit<T, "id" | "fieldId" | "baseVersion"> : never;

function commit(doc: FieldDoc, op: WithoutEnvelope<Op>): FieldDoc {
  const result = applyOp(doc, { id: "op", fieldId: doc.id, baseVersion: doc.version, ...op } as Op);
  if (!result.ok) throw new Error(result.reason);
  return result.doc;
}

test("harvest quality keeps YAN, pH, and TA, including pH with no Brix", () => {
  const doc = grid();
  const withBrix = sample("ripe-h1", { yan: 280 });
  assert.equal(sampleIssues(doc, withBrix), null);
  let next = commit(doc, { type: "harvest.upsert", record: pick("h1") });
  next = commit(next, { type: "ripeness.upsert", sample: withBrix });
  const saved = next.ripeness.find((row) => row.id === "ripe-h1");
  assert.ok(saved);
  assert.equal(saved.yan, 280);
  assert.equal(saved.brixTenths, 230);
  assert.equal(saved.ph, 3.4);
  assert.equal(saved.ta, 6.2);
  assert.equal(cleanSample(saved).yan, 280);

  const phOnly = sample("ripe-h2", { brixTenths: null, yan: 210, ta: null });
  assert.equal(sampleIssues(doc, phOnly), null);
  let bare = commit(doc, { type: "harvest.upsert", record: pick("h2") });
  bare = commit(bare, { type: "ripeness.upsert", sample: phOnly });
  const juice = bare.ripeness.find((row) => row.id === "ripe-h2");
  assert.ok(juice);
  assert.equal(juice.brixTenths, null);
  assert.equal(juice.yan, 210);
  assert.equal(juice.ph, 3.4);
  assert.equal(juice.ta, null);

  const reloaded = normalizeDoc(bare);
  const again = reloaded.ripeness.find((row) => row.id === "ripe-h2");
  assert.ok(again);
  assert.equal(again.brixTenths, null);
  assert.equal(again.yan, 210);
  assert.equal(again.ph, 3.4);
  assert.equal(normalizeRipeness([phOnly])[0]?.yan, 210);

  const ordinary = sample("walk", { method: "", brixTenths: null, yan: 100 });
  assert.match(sampleIssues(doc, ordinary) ?? "", /Brix/);
  assert.equal(normalizeRipeness([ordinary]).length, 0);

  let gone = commit(bare, { type: "harvest.delete", recordId: "h2" });
  gone = commit(gone, { type: "ripeness.delete", sampleId: "ripe-h2" });
  assert.equal(gone.harvests.some((row) => row.id === "h2"), false);
  assert.equal(gone.ripeness.some((row) => row.id === "ripe-h2"), false);
});
