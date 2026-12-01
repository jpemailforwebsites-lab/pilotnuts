import assert from "node:assert/strict";
import test from "node:test";
import { blankField } from "./doc.ts";
import { bloomDiagnostic } from "./grape-metrics.ts";
import { applyOp } from "./ops.ts";
import { deleteReport, saveReport, type LabReport } from "./plan-evidence.ts";
import { freshVarietal } from "./season.ts";
import { classesFromReports, saveSeasonTarget, seasonTable } from "./season-plan.ts";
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

function rowN(doc: FieldDoc, scope = "cab") {
  return seasonTable(doc, scope, 2026).find((row) => row.nutrient === "N")!;
}

function bloomPetiole(doc: FieldDoc, value: number, id: string, nutrient = "nitrate-n", unit = "ppm"): LabReport {
  const report: LabReport = {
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
    results: [{ nutrient, value: String(value), unit }],
  };
  const saved = saveReport(report);
  if (!saved.ok) throw new Error(saved.reason);
  return report;
}

function nClass(report: LabReport, doc: FieldDoc) {
  return classesFromReports([report], 2026, doc.lat).find((row) => row.nutrient === "N")?.level ?? null;
}

test("QF-40: bloom nitrate-N 1200–2000 and >2000 ppm set planned N to 0", () => {
  const cases = [
    { value: 300, expectLb: 20, expectLevel: "Low" as const, basis: "Petiole says Low · 20 lb/ac" },
    { value: 450, expectLb: 20, expectLevel: "Low" as const, basis: "Petiole says Low · 20 lb/ac" },
    { value: 800, expectLb: 0, expectLevel: "Fine" as const, basis: "Petiole says enough · fruit removal" },
    { value: 1200.5, expectLb: 0, expectLevel: "High" as const, basis: "Petiole says High · no N planned" },
    { value: 1500, expectLb: 0, expectLevel: "High" as const, basis: "Petiole says High · no N planned" },
    { value: 1999, expectLb: 0, expectLevel: "High" as const, basis: "Petiole says High · no N planned" },
    { value: 2000.5, expectLb: 0, expectLevel: "High" as const, basis: "Petiole says High · no N planned" },
  ];

  for (const c of cases) {
    memory();
    const doc = field();
    const report = bloomPetiole(doc, c.value, `n-${c.value}`);
    const n = rowN(doc);
    assert.equal(nClass(report, doc), c.expectLevel, `${c.value} ppm class`);
    assert.equal(n.plan.lbPerAc, c.expectLb, `${c.value} ppm lbPerAc`);
    assert.equal(n.plannedLb, c.expectLb, `${c.value} ppm plannedLb`);
    assert.equal(n.plan.basis, c.basis, `${c.value} ppm basis`);
    if (c.expectLevel === "Fine") assert.equal(n.plan.level, "Fine", `${c.value} ppm fine petiole keeps fruit removal`);
    if (c.expectLevel === "High") assert.match(n.plan.basis, /Petiole says High · no N planned/);
  }
});

test("QF-40: total-N percent bands drive N, and ppm nitrate stays its own path", () => {
  memory();
  const doc = field();
  const bare = rowN(doc);
  assert.equal(bare.plan.lbPerAc, 10);
  assert.equal(bare.plannedLb, 10);
  assert.equal(bare.plan.basis, "Crop says · starter 10 lb/ac");
  assert.match(bloomDiagnostic({ analyte: "total-n", value: 0.15, window: "bloom", unit: "%" }).next, /not a substitute for nitrate-N/i);

  const expectOf = (value: number) => {
    if (value < 1) return { level: "Low" as const, lb: 20, basis: "Petiole says Low · 20 lb/ac" };
    if (value <= 2.5) return { level: "Fine" as const, lb: 0, basis: "Petiole says enough · fruit removal" };
    return { level: "High" as const, lb: 0, basis: "Petiole says High · no N planned" };
  };
  const units = ["%", "percent", "pct"] as const;
  const names = ["total-n", "Total-N", "total n", "N"] as const;
  let i = 0;
  const rates = new Set<number>();
  for (const nutrient of names) {
    for (const unit of units) {
      for (const value of [0.6, 1.6, 2.8]) {
        i += 1;
        const id = `tn-${i}`;
        const report = bloomPetiole(doc, value, id, nutrient, unit);
        const want = expectOf(value);
        const n = rowN(doc);
        rates.add(n.plan.lbPerAc ?? -1);
        assert.equal(nClass(report, doc), want.level, `${nutrient} ${value} ${unit} class`);
        assert.equal(n.plan.lbPerAc, want.lb, `${nutrient} ${value} ${unit}`);
        assert.equal(n.plannedLb, want.lb, `${nutrient} ${value} ${unit} planned`);
        assert.equal(n.plan.basis, want.basis, `${nutrient} ${value} ${unit} basis`);
        if (want.level === "Fine") assert.equal(n.plan.level, "Fine", `${nutrient} ${value} ${unit} fine keeps fruit removal`);
        if (want.level === "Low") assert.equal(n.plan.level, "Low");
        if (want.level === "High") assert.match(n.plan.sentence, /no more nitrogen/i);
        deleteReport(id);
      }
    }
  }
  assert.equal(rates.size, 2);
});

test("QF-40: Vigorous stays 0", () => {
  memory();
  const doc = classOf(field(), "cab", "vigorous", "2026-05-20T12:00:00.000Z");
  bloomPetiole(doc, 300, "vig-low");
  const low = rowN(doc);
  assert.equal(low.plannedLb, 0);
  assert.ok(low.nHold);
  assert.equal(low.plan.lbPerAc, 20);
  assert.equal(low.plan.basis, "Petiole says Low · 20 lb/ac");
  deleteReport("vig-low");
  bloomPetiole(doc, 1500, "vig-high");
  const high = rowN(doc);
  assert.equal(high.plannedLb, 0);
  assert.ok(high.nHold);
  assert.equal(high.plan.basis, "Petiole says High · no N planned");
  deleteReport("vig-high");
});

test("QF-40: own target wins over 1500 ppm", () => {
  memory();
  const doc = field();
  saveSeasonTarget(doc.id, 2026, "cab", "N", 22);
  bloomPetiole(doc, 1500, "own-high");
  const n = rowN(doc);
  assert.equal(n.plan.lbPerAc, 22);
  assert.equal(n.plannedLb, 22);
  assert.equal(n.plan.basis, "Your target");
  assert.notEqual(n.plan.basis, "Petiole says High · no N planned");
  saveSeasonTarget(doc.id, 2026, "cab", "N", null);
  deleteReport("own-high");
});

test("QF-40: Zn/Mn/B ppm and P/K % classifications unchanged", () => {
  memory();
  const doc = field();
  const report: LabReport = {
    id: "others",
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
    results: [
      { nutrient: "P", value: "0.05", unit: "%" },
      { nutrient: "K", value: "0.8", unit: "%" },
      { nutrient: "Zn", value: "10", unit: "ppm" },
      { nutrient: "Mn", value: "15", unit: "ppm" },
      { nutrient: "B", value: "20", unit: "ppm" },
    ],
  };
  const saved = saveReport(report);
  if (!saved.ok) throw new Error(saved.reason);
  const classes = classesFromReports([report], 2026, doc.lat);
  const level = (nutrient: string) => classes.find((row) => row.nutrient === nutrient)?.level ?? null;
  const row = (nutrient: string) => seasonTable(doc, "cab", 2026).find((item) => item.nutrient === nutrient)!;
  assert.equal(level("P"), "Low");
  assert.equal(row("P").plan.lbPerAc, 15);
  assert.equal(row("P").plannedLb, 15);
  assert.equal(row("P").plan.basis, "Petiole says Low · 15 lb/ac");
  assert.equal(level("K"), "Low");
  assert.equal(row("K").plan.lbPerAc, 100);
  assert.equal(row("K").plannedLb, 100);
  assert.equal(row("K").plan.basis, "Petiole says Low · 100 lb/ac");
  assert.equal(level("Zn"), "Low");
  assert.equal(row("Zn").plan.lbPerAc, 4.5);
  assert.equal(row("Zn").plannedLb, 4.5);
  assert.equal(row("Zn").plan.basis, "Petiole says Low · neutral Zn 4.5 lb/ac");
  assert.equal(level("Mn"), "Low");
  assert.equal(row("Mn").plan.lbPerAc, 2.5);
  assert.equal(row("Mn").plannedLb, 2.5);
  assert.equal(row("Mn").plan.basis, "Petiole says Low · manganese sulfate 2.5 lb/100 gal");
  assert.equal(level("B"), "Low");
  assert.equal(row("B").plan.lbPerAc, 1);
  assert.equal(row("B").plannedLb, 1);
  assert.equal(row("B").plan.basis, "Petiole says Low · 1 lb/ac");
});

test("QF-40: Medium + 1200+ ppm plans 0, not 17.5", () => {
  memory();
  const doc = classOf(field(), "cab", "medium", "2026-05-20T12:00:00.000Z");
  bloomPetiole(doc, 300, "med-low");
  const low = rowN(doc);
  assert.equal(low.plan.lbPerAc, 17.5);
  assert.equal(low.plannedLb, 17.5);
  assert.equal(low.plan.basis, "Vigor says medium · 17.5 lb/ac");
  deleteReport("med-low");
  for (const ppm of [1200.5, 1500, 1999, 2000.5]) {
    bloomPetiole(doc, ppm, `med-${ppm}`);
    const n = rowN(doc);
    assert.notEqual(n.plan.lbPerAc, 17.5, `medium ${ppm}`);
    assert.notEqual(n.plannedLb, 17.5, `medium ${ppm} planned`);
    assert.equal(n.plan.lbPerAc, 0, `medium ${ppm} lbPerAc`);
    assert.equal(n.plannedLb, 0, `medium ${ppm} plannedLb`);
    assert.equal(n.plan.basis, "Petiole says High · no N planned");
    deleteReport(`med-${ppm}`);
  }
});
