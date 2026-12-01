import assert from "node:assert/strict";
import test from "node:test";
import { blankField, normalizeDoc } from "./doc.ts";
import { cellAcres, cellIndex } from "./math.ts";
import { applyOp } from "./ops.ts";
import {
  brixAxis,
  brixOf,
  daysToTarget,
  defaultTargets,
  fieldBrixAverage,
  freshVarietal,
  growthStage,
  harvestRates,
  normalizeVarietal,
  plantedSnapshot,
  tenthsFromBrix,
} from "./season.ts";
import type { FieldDoc, Op, PhenoEntry, RipenessSample } from "./types.ts";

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
    now: "2026-03-01T00:00:00.000Z",
  });
}

function plant(doc: FieldDoc, varietalId: string, count: number) {
  for (let i = 0; i < count; i += 1) {
    const row = Math.floor(i / doc.vinesPerRow) + 1;
    const vine = (i % doc.vinesPerRow) + 1;
    const index = cellIndex(doc.vinesPerRow, row, vine);
    doc.states[index] = "live";
    doc.varietalIds[index] = varietalId;
  }
}

test("varietal defaults are editable bands and an empty harvest window", () => {
  assert.deepEqual(defaultTargets("red", "still"), { brixLo: 23, brixHi: 26, phLo: 3.4, phHi: 3.6, taLo: 6, taHi: 8 });
  assert.deepEqual(defaultTargets("white", "still"), { brixLo: 20, brixHi: 23, phLo: 3.1, phHi: 3.4, taLo: 7, taHi: 9 });
  assert.deepEqual(defaultTargets("red", "sparkling").brixLo, 17);
  assert.equal(defaultTargets("red", "sparkling").phLo, null);
  assert.equal(defaultTargets("red", "sparkling").taLo, 8);
  const fresh = freshVarietal({ id: "v1", name: "Grenache", color: "#6e7f99", berry: "red" });
  assert.equal(fresh.harvestFrom, "");
  assert.equal(fresh.harvestTo, "");
  assert.equal(fresh.id, "v1");
  const old = normalizeVarietal({ id: "v1", name: "Grenache", color: "#6e7f99", deletedAt: null });
  assert.equal(old?.berry, "red");
  assert.equal(old?.harvestFrom, "");
  assert.equal(old?.targets.brixLo, 23);
  const doc = normalizeDoc(grid());
  assert.deepEqual(doc.phenology, []);
  assert.deepEqual(doc.ripeness, []);
});

test("home stage prefers the log, then GDD, then the month table", () => {
  const bloom: PhenoEntry = { id: "p1", varietalId: "v1", kind: "bloom", date: "2026-05-20", note: "" };
  const logged = growthStage({
    logs: [bloom],
    varietalId: "v1",
    today: "2026-08-01",
    days: [{ date: "2026-08-01", tmaxF: 100, tminF: 70 }],
    modified: false,
    gddTotal: 2000,
  });
  assert.equal(logged.stage, "bloom");
  assert.equal(logged.source, "log");

  const bud = growthStage({
    logs: [{ id: "p2", varietalId: "v1", kind: "budbreak", date: "2026-03-15", note: "" }],
    varietalId: "v1",
    today: "2026-04-02",
    days: [{ date: "2026-04-01", tmaxF: 80, tminF: 50 }],
    modified: false,
    gddTotal: 100,
  });
  assert.equal(bud.stage, "shoot");
  assert.equal(bud.source, "gdd");

  const guide = growthStage({
    logs: [],
    varietalId: "v1",
    today: "2026-06-01",
    days: [],
    modified: false,
    gddTotal: 500,
  });
  assert.equal(guide.stage, "bloom");
  assert.equal(guide.source, "gdd");

  const month = growthStage({
    logs: [],
    varietalId: "v1",
    today: "2026-01-15",
    days: [],
    modified: false,
    gddTotal: null,
  });
  assert.equal(month.stage, "dormant");
  assert.equal(month.source, "month");
});

test("brix is stored as tenths and the chart scale follows the samples", () => {
  assert.equal(tenthsFromBrix(23.44), 234);
  assert.equal(brixOf(234), 23.4);
  assert.equal(tenthsFromBrix(40.1), null);
  assert.deepEqual(brixAxis([22, 24]), { lo: 10, hi: 30 });
  assert.deepEqual(brixAxis([32]), { lo: 31, hi: 33 });
});

test("field average is vine-weighted inside 14 days and days-to-target follows the trend", () => {
  const doc = grid();
  const a = freshVarietal({ id: "a", name: "Grenache", color: "#6e7f99", berry: "red" });
  const b = freshVarietal({ id: "b", name: "Picpoul", color: "#7d9a78", berry: "white" });
  doc.varietals = [a, b];
  plant(doc, "a", 2);
  for (let i = 2; i < 8; i += 1) {
    const row = Math.floor(i / doc.vinesPerRow) + 1;
    const vine = (i % doc.vinesPerRow) + 1;
    const index = cellIndex(doc.vinesPerRow, row, vine);
    doc.states[index] = "live";
    doc.varietalIds[index] = "b";
  }
  const samples: RipenessSample[] = [
    { id: "old", date: "2026-06-01", varietalId: "a", brixTenths: 100, ph: null, ta: null, berries: null, method: "" },
    { id: "a1", date: "2026-08-01", varietalId: "a", brixTenths: 200, ph: null, ta: null, berries: 50, method: "Random berries" },
    { id: "a2", date: "2026-08-11", varietalId: "a", brixTenths: 220, ph: 3.4, ta: 7, berries: null, method: "" },
    { id: "b1", date: "2026-08-09", varietalId: "b", brixTenths: 240, ph: null, ta: null, berries: null, method: "" },
  ];
  doc.ripeness = samples;
  const average = fieldBrixAverage(doc, "2026-08-12");
  assert.ok(average);
  assert.equal(average.from, "2026-08-09");
  assert.equal(average.to, "2026-08-11");
  assert.equal(average.vines, 8);
  assert.ok(Math.abs(average.brix - (2 * 22 + 6 * 24) / 8) < 1e-9);
  const projection = daysToTarget(samples, "a", 24, 26, "2026-08-12");
  assert.equal(projection.kind, "days");
  if (projection.kind === "days") assert.equal(projection.days, 10);
});

test("a new harvest snapshot uses planted vines, not a typed acre override", () => {
  const doc = grid();
  doc.acresOverride = 9;
  const varietal = freshVarietal({ id: "a", name: "Grenache", color: "#6e7f99" });
  doc.varietals = [varietal];
  plant(doc, "a", 4);
  const snap = plantedSnapshot(doc, "a");
  assert.equal(snap.vines, 4);
  const acres = 4 * cellAcres(doc.vineFt, doc.rowFt);
  assert.ok(Math.abs(snap.acres - acres) < 1e-12);
  assert.notEqual(snap.acres, 9);
  const rates = harvestRates({ tons: 2, plantedAcres: snap.acres, plantedVines: snap.vines });
  assert.equal(rates.lbPerVine, 1000);
  assert.ok(rates.tonsPerAcre != null && Math.abs(rates.tonsPerAcre - 2 / acres) < 1e-9);
});

test("a season of logs applies on the phone with no network", () => {
  let doc = grid();
  const varietal = freshVarietal({ id: "a", name: "Grenache", color: "#6e7f99", berry: "red" });
  const created = applyOp(doc, {
    id: "op1",
    fieldId: doc.id,
    type: "varietal.create",
    baseVersion: 0,
    varietal,
    cells: [{ r: 1, v: 1, before: "" }],
  });
  assert.equal(created.ok, true);
  if (!created.ok) return;
  doc = created.doc;
  doc.states[0] = "live";
  const steps: Op[] = [
    {
      id: "op2",
      fieldId: doc.id,
      type: "pheno.upsert",
      baseVersion: 1,
      entry: { id: "ph", varietalId: "a", kind: "veraison", date: "2026-07-20", note: "" },
    },
    {
      id: "op3",
      fieldId: doc.id,
      type: "ripeness.upsert",
      baseVersion: 1,
      sample: { id: "s1", date: "2026-08-01", varietalId: "a", brixTenths: 220, ph: 3.5, ta: 6.5, berries: 100, method: "Random berries" },
    },
    {
      id: "op4",
      fieldId: doc.id,
      type: "harvest.upsert",
      baseVersion: 1,
      record: { id: "h1", date: "2026-09-10", varietalId: "a", tons: 1.2, plantedAcres: 0.01, plantedVines: 1 },
    },
    {
      id: "op5",
      fieldId: doc.id,
      type: "scout.upsert",
      baseVersion: 1,
      log: {
        id: "d1",
        kind: "disease",
        date: "2026-06-02",
        scope: "vines",
        varietalId: "",
        valveId: "",
        cells: [{ r: 1, v: 1 }],
        note: "Leaves",
        photos: [],
        pest: "powdery",
        pestOther: "",
        severityMode: "scale",
        incidencePct: null,
        severityPct: null,
        scale: 2,
        replant: "",
      },
    },
  ];
  for (const op of steps) {
    const next = applyOp(doc, op);
    assert.equal(next.ok, true, next.ok ? "" : next.reason);
    if (next.ok) doc = next.doc;
  }
  assert.equal(doc.phenology.length, 1);
  assert.equal(doc.ripeness[0].brixTenths, 220);
  assert.equal(doc.harvests[0].tons, 1.2);
  assert.equal(doc.scouts[0].scale, 2);
  const replaced = applyOp(doc, {
    id: "op6",
    fieldId: doc.id,
    type: "assign",
    kind: "varietal",
    targetId: "a",
    baseVersion: 1,
    cells: [{ r: 1, v: 1, before: "other" }],
  });
  assert.equal(replaced.ok, true);
  if (replaced.ok) assert.equal(replaced.doc.varietalIds[0], "a");
  const other = applyOp(doc, {
    id: "op7",
    fieldId: doc.id,
    type: "scout.upsert",
    baseVersion: 1,
    log: {
      id: "d2",
      kind: "disease",
      date: "2026-06-03",
      scope: "field",
      varietalId: "",
      valveId: "",
      cells: [],
      note: "",
      photos: [],
      pest: "other",
      pestOther: "",
      severityMode: "scale",
      incidencePct: null,
      severityPct: null,
      scale: 1,
      replant: "",
    },
  });
  assert.equal(other.ok, false);
});
