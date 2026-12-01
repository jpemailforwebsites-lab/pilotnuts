import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { blankField } from "./doc.ts";
import { applyOp } from "./ops.ts";
import { saveReport, deleteReport, type LabReport } from "./plan-evidence.ts";
import { freshVarietal } from "./season.ts";
import { makeBlockSample, makeSample } from "./sample.ts";
import { GRAMS_PER_LB } from "./grape-metrics.ts";
import { appliedAcreRate, seasonAcreLines, seasonScopeFigures } from "./nutrient-ledger.ts";
import {
  buildApplicationRecords,
  formatPlanShown,
  formatScopeTotal,
  nutrientEffect,
  planFact,
  saveSeasonTarget,
  scopeSummary,
  seasonTable,
} from "./season-plan.ts";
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

function block(): FieldDoc {
  const seed = blankField({
    id: "math", name: "Block", rows: 2, vinesPerRow: 2, vineFt: 6, rowFt: 10, headlandFt: 0,
    lat: 34, lon: -120, elevationFt: 100, weatherZip: "93446", timezone: "America/Los_Angeles", property: "Ranch", now: "2026-03-01T12:00:00.000Z",
  });
  seed.acresOverride = 1.82;
  let doc = step(null, { id: "create", fieldId: "math", type: "field.create", doc: seed, baseVersion: 0 });
  doc = step(doc, {
    id: "cab", fieldId: "math", type: "varietal.create", baseVersion: 0,
    varietal: freshVarietal({ id: "cab", name: "Cabernet", color: "#7a1f2b" }),
    cells: [{ r: 1, v: 1, before: "" }, { r: 1, v: 2, before: "" }],
  });
  doc = step(doc, {
    id: "mer", fieldId: "math", type: "varietal.create", baseVersion: 0,
    varietal: freshVarietal({ id: "mer", name: "Merlot", color: "#5a2a44" }),
    cells: [{ r: 2, v: 1, before: "" }],
  });
  for (let i = 0; i < doc.states.length; i += 1) if (doc.states[i] !== "black") doc.states[i] = "live";
  doc.fertilizers = [{
    id: "compost", date: "2026-05-01", product: "Compost", lbNPerAcre: 10, varietalId: "", note: "",
    nutrients: { N: 18.2 },
  }];
  return doc;
}

function strings(doc: FieldDoc, scope: string, nutrient: "N" | "P" | "K" | "Mg" | "B") {
  const row = seasonTable(doc, scope, 2026).find((item) => item.nutrient === nutrient)!;
  const plan = seasonScopeFigures(
    doc, "soil", scope, 2026, row.plannedLb,
    row.nHold?.recordId ? 0 : row.plan.lbPerAc,
    nutrient,
  );
  const apply = seasonAcreLines(doc, "soil", scope, 2026).find((item) => item.nutrient === nutrient)!;
  const show = (n: number | null) => formatPlanShown(n, nutrient);
  return {
    planned: show(plan.planned),
    applied: show(plan.applied),
    left: plan.left == null ? "—" : show(plan.left),
    over: plan.over == null ? "" : show(plan.over),
    applyPlanned: show(apply.planned),
    applyApplied: show(apply.applied),
    applyLeft: apply.left == null ? "—" : show(apply.left),
    applyOver: apply.over == null ? "" : show(apply.over),
  };
}

test("Plan soil and Apply soil print the same Planned, Applied, Left and Over", () => {
  const doc = block();
  doc.sprays = [{
    id: "kelp", date: "2026-06-01", product: "Kelp", target: "", phiDays: 0, reiHours: 0, varietalId: "", note: "",
    nutrients: { K: 14.73 }, time: "06:00",
  }];
  for (const scope of ["field", "cab"] as const) {
    for (const nutrient of ["N", "P", "K", "Mg", "B"] as const) {
      const row = strings(doc, scope, nutrient);
      assert.equal(row.applyPlanned, row.planned, `${scope} ${nutrient} planned`);
      assert.equal(row.applyApplied, row.applied, `${scope} ${nutrient} applied`);
      assert.equal(row.applyLeft, row.left, `${scope} ${nutrient} left`);
      assert.equal(row.applyOver, row.over, `${scope} ${nutrient} over`);
    }
  }
  assert.equal(strings(doc, "field", "K").applied, "0");
  assert.equal(strings(doc, "field", "N").applied, "10");
  const soilK = appliedAcreRate(doc, "soil", "field", "K", 2026).rate;
  const foliarK = appliedAcreRate(doc, "foliar", "field", "K", 2026).rate;
  assert.equal(soilK, 0);
  assert.ok(foliarK != null && foliarK > 0);
});

test("a foliar potassium send does not move soil Applied, Left or Over", () => {
  const doc = block();
  const before = strings(doc, "field", "K");
  doc.sprays = [{
    id: "zz", date: "2026-06-02", product: "Kelp", target: "", phiDays: 0, reiHours: 0, varietalId: "", note: "ZZTEST",
    nutrients: { K: 10 * GRAMS_PER_LB }, time: "06:00", sentAcres: 1.82,
  }];
  assert.deepEqual(strings(doc, "field", "K"), before);
  assert.ok((appliedAcreRate(doc, "foliar", "field", "K", 2026).rate ?? 0) > 0);
});

test("whole field planned pounds are the varietal plans plus unassigned acres", () => {
  memory();
  const doc = block();
  const fieldAcres = scopeSummary(doc, "field").acres;
  saveReport({
    id: "cab-k", fieldId: doc.id, scopeId: "cab", kind: "tissue", tissue: "petiole", date: "2026-05-01",
    lab: "Lab", method: "", depth: "", fileName: "", fileData: "", timing: "bloom", savedAt: "2026-05-01T00:00:00.000Z",
    results: [{ nutrient: "K", value: "0.8", unit: "%" }],
  } as LabReport);
  const cab = seasonTable(doc, "cab", 2026).find((row) => row.nutrient === "K")!;
  const mer = seasonTable(doc, "mer", 2026).find((row) => row.nutrient === "K")!;
  const field = seasonTable(doc, "field", 2026).find((row) => row.nutrient === "K")!;
  assert.equal(cab.plan.lbPerAc, 100);
  assert.equal(mer.plan.lbPerAc, null); // QF-6: no guessed 3 t/ac (was 18 lb/ac)
  const expected = (cab.plannedLb ?? 0) + (mer.plannedLb ?? 0);
  assert.ok(Math.abs((field.plannedLb ?? 0) - expected) < 1e-6);
  assert.notEqual(formatPlanShown(field.plannedLb == null ? null : field.plannedLb / fieldAcres, "K"), "18");
  assert.equal(strings(doc, "field", "K").applyPlanned, strings(doc, "field", "K").planned);
  deleteReport("cab-k");
  saveSeasonTarget(doc.id, 2026, "field", "K", 25);
  const targeted = seasonTable(doc, "field", 2026).find((row) => row.nutrient === "K")!;
  const cabT = seasonTable(doc, "cab", 2026).find((row) => row.nutrient === "K")!;
  assert.equal(cabT.plan.lbPerAc, 25);
  assert.equal(formatPlanShown(targeted.plan.lbPerAc, "K"), "25");
  saveSeasonTarget(doc.id, 2026, "field", "K", null);
});

test("vigorous nitrogen shows Over on the held Planned, on Plan and on Apply", () => {
  const doc = block();
  doc.vigor = [{
    id: "vig", varietalId: "cab", season: 2026, date: "2026-05-20", read: "bloom", vigor: "vigorous",
    tips: null, laterals: null, canopy: null, photos: [], note: "", savedAt: "2026-05-20T12:00:00.000Z",
  }];
  const cab = seasonTable(doc, "cab", 2026).find((row) => row.nutrient === "N")!;
  assert.equal(cab.plannedLb, 0);
  assert.ok((cab.overLb ?? 0) > 0);
  const row = strings(doc, "cab", "N");
  assert.equal(row.planned, "0");
  assert.equal(row.over, row.applyOver);
  assert.notEqual(row.over, "");
  const field = strings(doc, "field", "N");
  assert.equal(field.planned, field.applyPlanned);
  assert.equal(field.applied, field.applyApplied);
  assert.equal(field.over, field.applyOver);
});

test("a whole-field send uses current field acres, and 0 acres keeps the stored rate", () => {
  const doc = block();
  const full = 18.2;
  for (const acres of [0.01, 9.92, 0, 1.82]) {
    const next = { ...doc, acresOverride: acres };
    const rate = appliedAcreRate(next, "soil", "field", "N", 2026).rate;
    const expectRate = acres > 0 ? full / acres : 10;
    assert.ok(rate != null && Math.abs(rate - expectRate) < 1e-9, `acres ${acres} -> ${rate}`);
    const line = seasonAcreLines(next, "soil", "field", 2026).find((row) => row.nutrient === "N")!;
    assert.equal(formatPlanShown(line.applied, "N"), formatPlanShown(expectRate, "N"));
    assert.notEqual(line.planned, null);
  }
});

test("lb N/ac uses the receiving acres and a rate above 500 writes nothing", () => {
  const doc = block();
  const cabAcres = scopeSummary(doc, "cab").acres;
  const mass = cabAcres * 4;
  const built = buildApplicationRecords({
    eventId: "evt-cab", doc, route: "soil", date: "2026-06-01", varietalIds: ["cab"],
    lines: [{ id: "l", productId: "urea", product: "Urea", nutrients: { N: mass }, containers: 1, reiHours: 0, phiDays: 0 }],
  });
  assert.equal(built.ok, true);
  if (!built.ok) return;
  assert.equal(built.fertilizers[0]?.lbNPerAcre, Math.round((mass / cabAcres) * 100) / 100);
  assert.equal(built.fertilizers[0]?.sentAcres, Math.round(cabAcres * 1e6) / 1e6);
  assert.ok(Math.abs((built.fertilizers[0]?.lbNPerAcre ?? 0) - (mass / cabAcres)) < 0.01);
  const huge = buildApplicationRecords({
    eventId: "evt-huge", doc, route: "soil", date: "2026-06-01", varietalIds: [],
    lines: [{ id: "l", productId: "urea", product: "Urea", nutrients: { N: 2000 }, containers: 1, reiHours: 0, phiDays: 0 }],
  });
  assert.equal(huge.ok, false);
  if (huge.ok) return;
  assert.match(huge.reason, /Nothing was recorded/);
});

test("oxide K is 8.30, Solubor stores 6 decimals, and 150% analysis is rejected", () => {
  const oxide = nutrientEffect({
    form: "dry", unit: "lb", amount: 100, density: null, analysis: { N: 10, P: 10, K: 10 }, pkBasis: "oxide", route: "soil",
  });
  assert.equal(oxide.nutrients.N, 10);
  assert.equal(oxide.nutrients.P, 4.37);
  assert.equal(oxide.nutrients.K, 8.3);
  const solubor = nutrientEffect({
    form: "dry", unit: "oz", amount: 0.05, density: null, analysis: { B: 20.5 }, pkBasis: "elemental", route: "soil",
  });
  assert.equal(solubor.nutrients.B, 0.000641);
  assert.notEqual(solubor.nutrients.B, 0.001);
  const bad = nutrientEffect({
    form: "dry", unit: "lb", amount: 1, density: null, analysis: { N: 150 }, pkBasis: "elemental", route: "soil",
  });
  assert.deepEqual(bad.nutrients, {});
  assert.match(bad.unresolved[0] ?? "", /0 to 100/);
  const water = nutrientEffect({
    form: "liquid", unit: "gal", amount: 1, density: null, analysis: { K: 1 }, pkBasis: "oxide", route: "foliar",
  });
  assert.deepEqual(water.nutrients, {});
  assert.match(water.unresolved[0] ?? "", /Water is not assumed/);
});

test("a retry with the same event id does not add a second record", () => {
  let doc = block();
  const first = buildApplicationRecords({
    eventId: "evt-once", doc, route: "soil", date: "2026-06-01", varietalIds: [],
    lines: [{ id: "l", productId: "compost-bag", product: "Compost", nutrients: { N: 1 }, containers: 1, reiHours: 0, phiDays: 0 }],
  });
  assert.equal(first.ok, true);
  if (!first.ok) return;
  doc = { ...doc, fertilizers: [...doc.fertilizers, ...first.fertilizers] };
  const again = buildApplicationRecords({
    eventId: "evt-once", doc, route: "soil", date: "2026-06-01", varietalIds: [],
    lines: [{ id: "l", productId: "compost-bag", product: "Compost", nutrients: { N: 1 }, containers: 1, reiHours: 0, phiDays: 0 }],
  });
  assert.equal(again.ok && again.fertilizers.length, 0);
});

test("a stored table varietal keeps the wine plan, and N High plans 0", () => {
  const wine = block();
  const doc = block();
  doc.varietals = doc.varietals.map((item) => item.id === "mer" ? { ...item, use: "table" as const } : item);
  const fieldRow = seasonTable(doc, "field", 2026).find((row) => row.nutrient === "N")!;
  const wineFieldRow = seasonTable(wine, "field", 2026).find((row) => row.nutrient === "N")!;
  const mer = seasonTable(doc, "mer", 2026).find((row) => row.nutrient === "N")!;
  const wineMer = seasonTable(wine, "mer", 2026).find((row) => row.nutrient === "N")!;
  const cab = seasonTable(doc, "cab", 2026).find((row) => row.nutrient === "N")!;
  assert.equal(cab.plan.lbPerAc, 10);
  assert.equal(mer.plan.lbPerAc, wineMer.plan.lbPerAc);
  assert.equal(mer.plannedLb, wineMer.plannedLb);
  assert.equal(mer.plan.basis, wineMer.plan.basis);
  assert.equal(fieldRow.plannedLb, wineFieldRow.plannedLb);
  assert.equal(fieldRow.plan.basis, wineFieldRow.plan.basis);
  assert.equal(fieldRow.plan.sentence, wineFieldRow.plan.sentence);
  assert.doesNotMatch(fieldRow.plan.sentence, /table grapes/i);
  assert.equal(strings(doc, "field", "N").applied, "10");
  assert.equal(strings(doc, "field", "N").planned, strings(wine, "field", "N").planned);
  assert.equal(strings(doc, "field", "N").left, strings(wine, "field", "N").left);
  const high = planFact({
    nutrient: "N", crop: "wine", own: null, level: "High", from: "tissue", yieldTons: 3, yieldLabel: "3 t/ac",
  });
  assert.equal(high.lbPerAc, 0);
  assert.equal(high.basis, "Petiole says High · no N planned");
  assert.equal(formatPlanShown(high.lbPerAc, "N"), "0");
  assert.match(formatScopeTotal(6.5, "N", 0.655), /0\.66 ac/);
});

test("older sample rows without sent acres are only the empty demo block", () => {
  const demo = makeSample("2026-11-01T12:00:00.000Z");
  const preview = makeBlockSample("2026-11-01T12:00:00.000Z");
  const missing = (doc: FieldDoc) => [...doc.fertilizers, ...doc.sprays].filter((row) => row.sentAcres == null);
  assert.equal(missing(demo).length, demo.fertilizers.length + demo.sprays.length);
  assert.equal(missing(preview).length, 0);
  assert.equal(preview.fertilizers[0]?.sentAcres, 1.82);
});

test("Plan Left cell builds met-stack only when met, not when over", () => {
  const src = readFileSync(new URL("../../components/field/plan-screen.tsx", import.meta.url), "utf8");
  assert.match(src, /const metRead = met \? metParts\(row\.appliedLb, row\.nutrient, summary\.acres\) : null;/);
  assert.doesNotMatch(src, /const metRead = met \|\| overLook \?/);
});
