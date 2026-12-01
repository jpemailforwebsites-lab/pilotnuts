import assert from "node:assert/strict";
import test from "node:test";
import { blankField } from "./doc.ts";
import { cellAcres, cellIndex } from "./math.ts";
import { applyOp } from "./ops.ts";
import { saveReport, type LabReport } from "./plan-evidence.ts";
import { freshVarietal } from "./season.ts";
import { planFact, scopeSummary, seasonTable } from "./season-plan.ts";
import type { FieldDoc, Op } from "./types.ts";
import { youngCells } from "./vine-age.ts";

const TISSUE_HIGH = "A high petiole means no more nitrogen this season.";
const SOIL_HIGH = "A high reading means no more nitrogen this season.";

function memory() {
  const store = new Map<string, string>();
  const localStorage = {
    getItem: (key: string) => (store.has(key) ? store.get(key)! : null),
    setItem: (key: string, value: string) => { store.set(key, String(value)); },
    removeItem: (key: string) => { store.delete(key); },
    clear: () => { store.clear(); },
    key: (index: number) => [...store.keys()][index] ?? null,
    get length() { return store.size; },
  };
  Object.defineProperty(globalThis, "localStorage", { value: localStorage, configurable: true });
  Object.defineProperty(globalThis, "window", { value: { localStorage, dispatchEvent: () => true }, configurable: true });
}

function step(doc: FieldDoc | null, op: Op): FieldDoc {
  const next = applyOp(doc, op);
  if (!next.ok) throw new Error(`${op.type}: ${next.reason}`);
  return next.doc;
}

function makeField(id: string, vines: number): FieldDoc {
  const seed = blankField({
    id, name: "QA Field", rows: 1, vinesPerRow: vines, vineFt: 6, rowFt: 10, headlandFt: 0,
    lat: 34, lon: -120, elevationFt: 100, weatherZip: "93446", timezone: "America/Los_Angeles", property: "Ranch", now: "2026-03-01T12:00:00.000Z",
  });
  seed.acresOverride = 1;
  let doc = step(null, { id: `create-${id}`, fieldId: id, type: "field.create", doc: seed, baseVersion: 0 });
  const cells = [];
  for (let v = 1; v <= vines; v += 1) cells.push({ r: 1, v, before: "" });
  doc = step(doc, {
    id: `va-${id}`, fieldId: id, type: "varietal.create", baseVersion: 0,
    varietal: freshVarietal({ id: "cab", name: "Cabernet", color: "#7a1f2b" }),
    cells,
  });
  for (let i = 0; i < doc.states.length; i += 1) if (doc.states[i] !== "black") doc.states[i] = "live";
  return doc;
}

function classOf(doc: FieldDoc, savedAt: string): FieldDoc {
  return step(doc, {
    id: `v-cab-${savedAt}`,
    fieldId: doc.id,
    type: "vigor.upsert",
    baseVersion: doc.version,
    record: {
      id: `rec-cab-${savedAt}`,
      varietalId: "cab",
      season: 2026,
      date: "2026-05-20",
      read: "bloom",
      vigor: "medium",
      tips: null,
      laterals: null,
      canopy: null,
      photos: [],
      note: "",
      savedAt,
    },
  });
}

function setOneYoung(doc: FieldDoc): FieldDoc {
  return step(doc, {
    id: `young-${doc.id}`,
    fieldId: doc.id,
    type: "paint",
    baseVersion: doc.version,
    season: 2026,
    cells: [{ r: 1, v: doc.vinesPerRow, state: "baby", before: "live" }],
  });
}

function saveBloom(doc: FieldDoc, value: number, id: string, date = "2026-05-15", nutrient = "nitrate-n", unit = "ppm", method = ""): LabReport {
  const report: LabReport = {
    id,
    fieldId: doc.id,
    scopeId: "cab",
    kind: "tissue",
    tissue: "petiole",
    timing: "bloom",
    date,
    lab: "Lab",
    method,
    depth: "",
    fileName: "",
    fileData: "",
    savedAt: `${date}T00:00:00.000Z`,
    results: [{ nutrient, value: String(value), unit }],
  };
  const saved = saveReport(report);
  if (!saved.ok) throw new Error(saved.reason);
  return report;
}

function rowN(doc: FieldDoc) {
  return seasonTable(doc, "cab", 2026).find((row) => row.nutrient === "N")!;
}

function youngAcres(doc: FieldDoc): number {
  let vines = 0;
  for (const spot of youngCells(doc, 2026)) {
    const index = cellIndex(doc.vinesPerRow, spot.r, spot.v);
    if (index < 0 || index >= doc.states.length) continue;
    if ((doc.varietalIds[index] ?? "") !== "cab") continue;
    vines += 1;
  }
  return vines * cellAcres(doc.vineFt, doc.rowFt);
}

/** Young pounds left after the mature acres are taken off at the no-young rate. Not a pasted oz figure. */
function youngNitrogen(mixed: FieldDoc, mature: FieldDoc): number {
  const planned = rowN(mixed).plannedLb;
  const rate = rowN(mature).plan.lbPerAc;
  const acres = scopeSummary(mixed, "cab").acres;
  if (planned == null || rate == null) throw new Error(`missing plan planned=${planned} rate=${rate}`);
  return planned - rate * (acres - youngAcres(mixed));
}

for (const ppm of [1500, 1200.5, 1999, 2000.5]) {
  test(`QF-41: bloom N ${ppm} ppm sentence, basis, and lbPerAc`, () => {
    memory();
    const doc = makeField(`ppm-${ppm}`, 1);
    saveBloom(doc, ppm, `bloom-${ppm}`);
    const fact = rowN(doc).plan;
    assert.equal(fact.basis, "Petiole says High · no N planned");
    assert.equal(fact.lbPerAc, 0);
    assert.equal(fact.sentence, TISSUE_HIGH);
  });
}

test("QF-41: soil High N keeps Soil says high", () => {
  const fact = planFact({
    nutrient: "N", crop: "wine", own: null, level: "High", from: "soil", yieldTons: null, yieldLabel: "not saved",
  });
  assert.equal(fact.basis, "Soil says high");
  assert.equal(fact.lbPerAc, 0);
  assert.equal(fact.sentence, SOIL_HIGH);
});

test("QF-41: N ladder High test is 0 and the P ladder High test stays 0", () => {
  memory();
  const doc = makeField("ladder", 1);
  saveBloom(doc, 1500, "ladder-n");
  const rows = seasonTable(doc, "cab", 2026);
  const n = rows.find((row) => row.nutrient === "N")!.plan.would;
  const p = rows.find((row) => row.nutrient === "P")!.plan.would;
  const nHigh = n.find((row) => row.label === "High test");
  const pHigh = p.find((row) => row.label === "High test");
  assert.deepEqual(nHigh, { label: "High test", text: "0" });
  assert.equal(n.some((row) => row.text === "no rate"), false);
  assert.deepEqual(pHigh, { label: "High test", text: "0" });
  assert.deepEqual(n, [
    { label: "Fine petiole", text: "fruit removal, 2.8 lb N per ton" },
    { label: "High test", text: "0" },
    { label: "Low petiole", text: "the higher of starter 10 or fruit removal" },
  ]);
});

test("QF-41: one young vine plus 1500 ppm plans the young nitrogen only", () => {
  memory();
  const mature = makeField("mature-high", 2);
  saveBloom(mature, 1500, "mature-high-n");
  const mixed = setOneYoung(makeField("mixed-high", 2));
  saveBloom(mixed, 1500, "mixed-high-n");
  const bare = makeField("bare", 2);
  const withYoung = setOneYoung(makeField("young-bare", 2));
  const allowance = youngNitrogen(withYoung, bare);
  assert.equal(rowN(mature).plannedLb, 0);
  assert.equal(rowN(mixed).plannedLb, allowance);
  assert.ok(allowance > 0);
  assert.ok(youngAcres(mixed) > 0);
});

test("QF-41: all mature vines plus 1500 ppm plan 0", () => {
  memory();
  const doc = makeField("all-mature", 2);
  saveBloom(doc, 1500, "all-mature-n");
  const fact = rowN(doc);
  assert.equal(fact.plannedLb, 0);
  assert.equal(fact.plan.lbPerAc, 0);
  assert.equal(youngAcres(doc), 0);
});

test("QF-41: young nitrogen is the same with no petiole, 300, 800, and 1500", () => {
  function allowanceAt(ppm?: number): number {
    memory();
    const id = ppm == null ? "none" : String(ppm).replace(".", "-");
    const mature = makeField(`${id}-m`, 2);
    const mixed = setOneYoung(makeField(`${id}-y`, 2));
    if (ppm !== undefined) {
      saveBloom(mature, ppm, `${id}-mr`);
      saveBloom(mixed, ppm, `${id}-yr`);
    }
    return youngNitrogen(mixed, mature);
  }
  const none = allowanceAt();
  const low = allowanceAt(300);
  const mid = allowanceAt(800);
  const high = allowanceAt(1500);
  assert.equal(none, low);
  assert.equal(none, mid);
  assert.equal(none, high);
  assert.ok(none > 0);
});

test("QF-41: Medium plus 1500 ppm still plans the young nitrogen only", () => {
  memory();
  const plain = setOneYoung(makeField("young-1500", 2));
  saveBloom(plain, 1500, "young-1500-n");
  const youngOnly = rowN(plain).plannedLb;

  const mixed = classOf(setOneYoung(makeField("med-high", 2)), "2026-05-20T12:00:00.000Z");
  saveBloom(mixed, 1500, "med-high-n");
  const highMedium = rowN(mixed).plannedLb;

  const mediumOnly = classOf(setOneYoung(makeField("med-none", 2)), "2026-05-21T12:00:00.000Z");
  assert.equal(highMedium, youngOnly);
  assert.notEqual(highMedium, rowN(mediumOnly).plannedLb);
  assert.notEqual(highMedium, 17.5);
  assert.notEqual(highMedium, 0);
  assert.equal(rowN(mediumOnly).plan.basis, "Vigor says medium · 17.5 lb/ac");
});

test("QF-41: total-N percent classes, and the newest classified reading wins both date orders", () => {
  memory();
  const withTotal = setOneYoung(makeField("total-only", 2));
  saveBloom(withTotal, 0.6, "total-only-n", "2026-05-10", "N", "%", "total");
  const only = rowN(withTotal).plan;
  assert.equal(only.level, "Low");
  assert.match(only.basis, /Petiole says Low/);
  assert.notEqual(only.sentence, TISSUE_HIGH);

  const newerPpm = setOneYoung(makeField("newer-ppm", 2));
  saveBloom(newerPpm, 0.6, "newer-total", "2026-05-10", "N", "%", "total");
  saveBloom(newerPpm, 1500, "newer-ppm-n", "2026-05-15");
  assert.equal(rowN(newerPpm).plan.sentence, TISSUE_HIGH);
  assert.equal(rowN(newerPpm).plan.basis, "Petiole says High · no N planned");

  const olderPpm = setOneYoung(makeField("older-ppm", 2));
  saveBloom(olderPpm, 1500, "older-ppm-n", "2026-05-10");
  saveBloom(olderPpm, 0.6, "older-total", "2026-05-15", "N", "%", "total");
  assert.equal(rowN(olderPpm).plan.level, "Low");
  assert.match(rowN(olderPpm).plan.basis, /Petiole says Low/);
  assert.notEqual(rowN(olderPpm).plan.sentence, TISSUE_HIGH);
});
