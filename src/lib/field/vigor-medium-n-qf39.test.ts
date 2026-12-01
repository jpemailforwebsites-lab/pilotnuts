import assert from "node:assert/strict";
import test from "node:test";
import { blankField } from "./doc.ts";
import { applyOp } from "./ops.ts";
import { deleteReport, saveReport, type LabReport } from "./plan-evidence.ts";
import { freshVarietal } from "./season.ts";
import { saveSeasonTarget, scopeSummary, seasonTable } from "./season-plan.ts";
import type { FieldDoc, Op } from "./types.ts";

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

function field(): FieldDoc {
  const seed = blankField({
    id: "f", name: "QA Field", rows: 1, vinesPerRow: 1, vineFt: 6, rowFt: 10, headlandFt: 0,
    lat: 34, lon: -120, elevationFt: 100, weatherZip: "93446", timezone: "America/Los_Angeles", property: "Ranch", now: "2026-03-01T12:00:00.000Z",
  });
  seed.acresOverride = 1;
  let doc = step(null, { id: "create", fieldId: "f", type: "field.create", doc: seed, baseVersion: 0 });
  doc = step(doc, {
    id: "va", fieldId: "f", type: "varietal.create", baseVersion: 0,
    varietal: freshVarietal({ id: "cab", name: "Cabernet", color: "#7a1f2b" }),
    cells: [{ r: 1, v: 1, before: "" }],
  });
  for (let i = 0; i < doc.states.length; i += 1) if (doc.states[i] !== "black") doc.states[i] = "live";
  return doc;
}

function classOf(doc: FieldDoc, varietalId: string, vigor: "weak" | "medium" | "vigorous", savedAt: string): FieldDoc {
  return step(doc, {
    id: `v-${varietalId}-${savedAt}`,
    fieldId: doc.id,
    type: "vigor.upsert",
    baseVersion: doc.version,
    record: {
      id: `rec-${varietalId}-${savedAt}`,
      varietalId,
      season: 2026,
      date: "2026-05-20",
      read: "bloom",
      vigor,
      tips: null,
      laterals: null,
      canopy: null,
      photos: [],
      note: "",
      savedAt,
    },
  });
}

function rowN(doc: FieldDoc, scope: string, season = 2026) {
  return seasonTable(doc, scope, season).find((row) => row.nutrient === "N")!;
}

function bloomPetiole(doc: FieldDoc, ppm: number, id: string) {
  saveReport({
    id,
    fieldId: doc.id,
    scopeId: "cab",
    kind: "tissue",
    tissue: "petiole",
    timing: "bloom",
    date: "2026-05-15",
    lab: "Lab",
    method: "",
    depth: "",
    fileName: "",
    fileData: "",
    savedAt: "2026-05-15T00:00:00.000Z",
    results: [{ nutrient: "nitrate-n", value: String(ppm), unit: "ppm" }],
  } as LabReport);
}

test("QF-39: Medium vigor sets N to 17.5 lb/ac", () => {
  memory();
  const doc = classOf(field(), "cab", "medium", "2026-05-20T12:00:00.000Z");
  const n = rowN(doc, "cab");
  assert.equal(n.plannedLb, 17.5);
  assert.equal(n.plan.lbPerAc, 17.5);
  assert.equal(n.plan.basis, "Vigor says medium · 17.5 lb/ac");
  assert.equal(n.nHold, undefined);
});

test("QF-39: Low (300) and Fine (800) bloom petiole leave Medium at 17.5", () => {
  memory();
  const doc = classOf(field(), "cab", "medium", "2026-05-20T12:00:00.000Z");
  bloomPetiole(doc, 300, "low");
  const low = rowN(doc, "cab");
  assert.equal(low.plannedLb, 17.5);
  assert.equal(low.plan.lbPerAc, 17.5);
  assert.equal(low.plan.basis, "Vigor says medium · 17.5 lb/ac");
  deleteReport("low");
  bloomPetiole(doc, 800, "fine");
  const fine = rowN(doc, "cab");
  assert.equal(fine.plannedLb, 17.5);
  assert.equal(fine.plan.lbPerAc, 17.5);
  assert.equal(fine.plan.basis, "Vigor says medium · 17.5 lb/ac");
  deleteReport("fine");
});

test("QF-39: Medium + 1500 ppm High petiole is not 17.5", () => {
  memory();
  const doc = classOf(field(), "cab", "medium", "2026-05-20T12:00:00.000Z");
  bloomPetiole(doc, 1500, "high");
  const n = rowN(doc, "cab");
  assert.notEqual(n.plannedLb, 17.5);
  assert.notEqual(n.plan.lbPerAc, 17.5);
  assert.equal(n.plan.lbPerAc, 0);
  assert.equal(n.plannedLb, 0);
  assert.equal(n.plan.basis, "Petiole says High · no N planned");
  deleteReport("high");
});

test("QF-39: later vigorous zeros N; later weak returns to the no-vigor plan", () => {
  memory();
  let doc = classOf(field(), "cab", "medium", "2026-05-20T12:00:00.000Z");
  assert.equal(rowN(doc, "cab").plannedLb, 17.5);
  doc = classOf(doc, "cab", "vigorous", "2026-05-21T00:00:00.000Z");
  assert.equal(rowN(doc, "cab").plannedLb, 0);
  assert.ok(rowN(doc, "cab").nHold);
  doc = classOf(doc, "cab", "weak", "2026-05-22T00:00:00.000Z");
  const weakN = rowN(doc, "cab");
  assert.equal(weakN.nHold, undefined);
  assert.notEqual(weakN.plannedLb, 17.5);
  assert.notEqual(weakN.plan.basis, "Vigor says medium · 17.5 lb/ac");
});

test("QF-39: deleting the vigor record returns to the no-vigor plan", () => {
  memory();
  const doc = classOf(field(), "cab", "medium", "2026-05-20T12:00:00.000Z");
  const recordId = doc.vigor[0]!.id;
  const deleted = step(doc, { id: "del", fieldId: "f", type: "vigor.delete", baseVersion: 0, recordId });
  assert.equal(deleted.vigor.length, 0);
  const n = rowN(deleted, "cab");
  assert.notEqual(n.plan.basis, "Vigor says medium · 17.5 lb/ac");
  assert.notEqual(n.plannedLb, 17.5);
});

test("QF-39: own target wins over Medium", () => {
  memory();
  const doc = classOf(field(), "cab", "medium", "2026-05-20T12:00:00.000Z");
  saveSeasonTarget(doc.id, 2026, "cab", "N", 22);
  const n = rowN(doc, "cab");
  assert.equal(n.plan.lbPerAc, 22);
  assert.equal(n.plan.basis, "Your target");
  assert.notEqual(n.plannedLb, 17.5);
  saveSeasonTarget(doc.id, 2026, "cab", "N", null);
});

test("QF-39: two varietals, one Medium, whole field = 17.5 × Medium acres + the other", () => {
  memory();
  const seed = blankField({
    id: "f", name: "Block", rows: 2, vinesPerRow: 2, vineFt: 6, rowFt: 10, headlandFt: 0,
    lat: 34, lon: -120, elevationFt: 100, weatherZip: "93446", timezone: "America/Los_Angeles", property: "Ranch", now: "2026-03-01T12:00:00.000Z",
  });
  seed.acresOverride = 2;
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
  for (let i = 0; i < doc.states.length; i += 1) if (doc.states[i] !== "black") doc.states[i] = "live";
  doc = classOf(doc, "cab", "medium", "2026-05-20T12:00:00.000Z");
  const cabAcres = scopeSummary(doc, "cab").acres;
  const psyAcres = scopeSummary(doc, "psy").acres;
  const psyN = rowN(doc, "psy").plannedLb ?? 0;
  const fieldN = rowN(doc, "field").plannedLb ?? 0;
  const openAcres = scopeSummary(doc, "field").acres - cabAcres - psyAcres;
  const openN = psyAcres > 0 ? (psyN / psyAcres) * openAcres : 0;
  // Vine (2,2) is unassigned. It stays on the no-vigor rate, so the field is Medium plus Petite Syrah plus that share.
  assert.ok(Math.abs(fieldN - (17.5 * cabAcres + psyN + openN)) < 1e-9);
});
