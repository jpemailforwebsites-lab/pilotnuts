import assert from "node:assert/strict";
import test from "node:test";
import { withAge } from "./baby-block.ts";
import { blankField } from "./doc.ts";
import { applyOp } from "./ops.ts";
import { freshVarietal } from "./season.ts";
import { GRAMS_PER_LB } from "./grape-metrics.ts";
import {
  appliedElemental,
  buildApplicationRecords,
  eventRecorded,
  formatPlanLb,
  nutrientEffect,
  paceBars,
  productMassLb,
  recordShare,
  scopeSummary,
  seasonTable,
  UPTAKE_LB_PER_AC,
} from "./season-plan.ts";
import type { FieldDoc, Op } from "./types.ts";

function step(doc: FieldDoc | null, op: Op): FieldDoc {
  const next = applyOp(doc, op);
  if (!next.ok) throw new Error(`${op.type}: ${next.reason}`);
  return next.doc;
}

function field(): FieldDoc {
  const seed = blankField({
    id: "f", name: "Block", rows: 2, vinesPerRow: 2, vineFt: 6, rowFt: 10, headlandFt: 0,
    lat: 34, lon: -120, elevationFt: 100, weatherZip: "93446", timezone: "America/Los_Angeles", property: "Ranch", now: "2026-03-01T12:00:00.000Z",
  });
  seed.acresOverride = 0.65;
  let doc = step(null, { id: "create", fieldId: "f", type: "field.create", doc: seed, baseVersion: 0 });
  doc = step(doc, {
    id: "va", fieldId: "f", type: "varietal.create", baseVersion: 0,
    varietal: freshVarietal({ id: "cab", name: "Cabernet", color: "#7a1f2b" }),
    cells: [{ r: 1, v: 1, before: "" }, { r: 1, v: 2, before: "" }],
  });
  for (let i = 0; i < doc.states.length; i += 1) if (doc.states[i] !== "black") doc.states[i] = "live";
  return doc;
}

test("year planted alone stays on the producing plan, and Year 1 or Year 2 replace it", () => {
  const open = field();
  open.varietals[0]!.yearPlanted = 2026;
  const untouched = seasonTable(field(), "cab", 2026).find((row) => row.nutrient === "N")!;
  const typed = seasonTable(open, "cab", 2026).find((row) => row.nutrient === "N")!;
  assert.equal(typed.plannedLb, untouched.plannedLb);
  open.states[0] = "live";
  open.states[1] = "live";
  open.varietals[0] = withAge(open.varietals[0]!, "baby1", 2026);
  const year1 = seasonTable(open, "cab", 2026);
  const n1 = year1.find((row) => row.nutrient === "N")!;
  assert.ok(Math.abs((n1.plannedLb ?? 0) - 0.0625) < 1e-9);
  assert.match(n1.plan.basis, /Year 1/);
  assert.equal(year1.find((row) => row.nutrient === "P")!.plannedLb, 0);
  assert.equal(year1.find((row) => row.nutrient === "K")!.plannedLb, 0);
  open.varietals[0] = withAge(open.varietals[0]!, "baby2", 2026);
  const n2 = seasonTable(open, "cab", 2026).find((row) => row.nutrient === "N")!;
  assert.ok(Math.abs((n2.plannedLb ?? 0) - 0.125) < 1e-9);
  assert.match(n2.plan.basis, /Year 2/);
  open.varietals[0] = withAge(open.varietals[0]!, "mature", 2026);
  const producing = seasonTable(open, "cab", 2026).find((row) => row.nutrient === "N")!;
  assert.equal(producing.plannedLb, untouched.plannedLb);
});

test("wine-grape plan: provisional nitrogen only, iron unknown, uptake is not the allowance", () => {
  const doc = field();
  const acres = scopeSummary(doc, "field").acres;
  const rows = seasonTable(doc, "field", 2026);
  const n = rows.find((row) => row.nutrient === "N")!;
  const k = rows.find((row) => row.nutrient === "K")!;
  const fe = rows.find((row) => row.nutrient === "Fe")!;
  assert.equal(formatPlanLb(n.plannedLb), formatPlanLb(10 * acres));
  assert.equal(n.appliedLb, 0);
  assert.equal(formatPlanLb(n.leftLb), formatPlanLb(10 * acres));
  assert.equal(formatPlanLb(k.plannedLb), "—"); // QF-6: no guessed 3 t/ac removal
  assert.equal(formatPlanLb(k.leftLb), "—"); // QF-6: left stays blank when planned is blank
  assert.equal(k.plan.source, "estimate");
  assert.equal(formatPlanLb(k.uptakeLb), formatPlanLb(25 * acres));
  assert.equal(fe.uptakeLbPerAc, null);
  assert.equal(fe.plannedLb, 0);
  assert.equal(fe.leftLb, 0);
  assert.equal(UPTAKE_LB_PER_AC.N, 12);
});

test("pace windows keep the printed shares and do not split them across stages", () => {
  const phosphorus = paceBars("P");
  assert.ok(phosphorus);
  assert.deepEqual(phosphorus.map((window) => window.share), [45, 46, 1, 4]);
  assert.equal(phosphorus.reduce((sum, window) => sum + window.share, 0), 96);
  assert.deepEqual(phosphorus[0]?.stages, ["Budbreak", "Shoot"]);
  assert.deepEqual(phosphorus[1]?.stages, ["Bloom", "Set", "Lag"]);
  assert.deepEqual(phosphorus[3]?.stages, ["Post"]);
  assert.equal(paceBars("Fe"), null);
  assert.equal(paceBars("N")?.[0]?.share, 53);
});

test("a whole-field record with no shares is estimated for display and is not rewritten", () => {
  const doc = field();
  doc.fertilizers = [{
    id: "compost", date: "2026-04-01", product: "Compost", lbNPerAcre: 10, varietalId: "", note: "",
    nutrients: { N: 6.5 },
  }];
  const fieldN = appliedElemental(doc, "field", "N", 2026);
  const cabN = appliedElemental(doc, "cab", "N", 2026);
  const expected = 6.5 * scopeSummary(doc, "cab").acres / scopeSummary(doc, "field").acres;
  assert.equal(fieldN.lb, 6.5);
  assert.equal(fieldN.uncertain, false);
  assert.ok(Math.abs(cabN.lb - expected) < 1e-9);
  assert.equal(cabN.uncertain, false);
  assert.equal(doc.fertilizers[0]?.allocations, undefined);
  assert.equal(recordShare(doc.fertilizers[0]!, "cab"), "unresolved");
  assert.equal(recordShare({ varietalId: "", allocations: [{ varietalId: "cab", share: 1 }] }, "cab"), 1);
  const cabRow = seasonTable(doc, "cab", 2026).find((row) => row.nutrient === "N")!;
  assert.ok(Math.abs(cabRow.appliedLb - expected) < 1e-9);
  assert.equal(cabRow.leftLb, Math.max(0, (cabRow.plannedLb ?? 0) - cabRow.appliedLb));
  const targeted = seasonTable(doc, "field", 2026);
  assert.equal(formatPlanLb(targeted.find((row) => row.nutrient === "K")?.plannedLb), "—"); // QF-6
});

test("foliar grams convert once, oxide is not elemental, and missing density is not water", () => {
  const dry = nutrientEffect({
    form: "dry", unit: "lb", amount: 100, density: null, analysis: { P: 10, K: 10, N: 2 }, pkBasis: "oxide", route: "soil",
  });
  assert.equal(dry.nutrients.N, 2);
  assert.equal(dry.nutrients.P, 4.37);
  assert.equal(dry.nutrients.K, 8.3);
  const foliar = nutrientEffect({
    form: "dry", unit: "lb", amount: 1, density: null, analysis: { K: 1 }, pkBasis: "elemental", route: "foliar",
  });
  assert.equal(foliar.nutrients.K, Math.round(0.01 * GRAMS_PER_LB * 1e6) / 1e6);
  const liquid = productMassLb("liquid", "gal", 1, null);
  assert.equal(liquid.lb, null);
  const unknown = nutrientEffect({
    form: "dry", unit: "lb", amount: 10, density: null, analysis: { K: 5 }, pkBasis: "unknown", route: "soil",
  });
  assert.equal(unknown.nutrients.K, undefined);
  assert.equal(unknown.unresolved.length, 1);
});

test("one event records full mass once and a retry does not add another record", () => {
  let doc = field();
  const built = buildApplicationRecords({
    eventId: "evt-1",
    doc,
    route: "soil",
    date: "2026-05-01",
    varietalIds: ["cab"],
    lines: [{ id: "l", productId: "urea", product: "Urea", nutrients: { N: 1 }, containers: 1, reiHours: 0, phiDays: 0 }],
  });
  assert.equal(built.ok, true);
  if (!built.ok) return;
  doc = step(doc, { id: "f1", fieldId: "f", type: "fert.upsert", baseVersion: 0, entry: built.fertilizers[0] });
  assert.equal(eventRecorded(doc, "evt-1"), true);
  assert.equal(doc.fertilizers.length, 1);
  assert.equal(doc.fertilizers[0]?.allocations?.[0]?.varietalId, "cab");
  const again = buildApplicationRecords({
    eventId: "evt-1", doc, route: "soil", date: "2026-05-01", varietalIds: ["cab"],
    lines: [{ id: "l", productId: "urea", product: "Urea", nutrients: { N: 1 }, containers: 1, reiHours: 0, phiDays: 0 }],
  });
  assert.equal(again.ok && again.fertilizers.length, 0);
  const fieldN = appliedElemental(doc, "field", "N", 2026);
  const cabN = appliedElemental(doc, "cab", "N", 2026);
  assert.equal(fieldN.lb, 1);
  assert.equal(cabN.lb, 1);
  assert.equal(cabN.uncertain, false);
});

test("left is planned minus applied when the plan is set, blank when it is not, and over when applied passes it", () => {
  const doc = field();
  const set = seasonTable(doc, "field", 2026).find((row) => row.nutrient === "N")!;
  assert.equal(set.appliedLb, 0);
  assert.equal(set.leftLb, set.plannedLb);
  assert.equal(set.overLb, null);
  const tagged = field();
  tagged.varietals[0]!.cropId = "blueberry";
  const wineK = seasonTable(field(), "field", 2026).find((row) => row.nutrient === "K")!;
  const still = seasonTable(tagged, "field", 2026).find((row) => row.nutrient === "K")!;
  assert.equal(still.plan.lbPerAc, wineK.plan.lbPerAc);
  assert.equal(still.plannedLb, wineK.plannedLb);
  const wine = field();
  const other = field();
  other.varietals[0]!.use = "table";
  const wineCab = seasonTable(wine, "cab", 2026).find((row) => row.nutrient === "K")!;
  const taggedCab = seasonTable(other, "cab", 2026).find((row) => row.nutrient === "K")!;
  assert.equal(taggedCab.plannedLb, wineCab.plannedLb);
  assert.equal(taggedCab.leftLb, wineCab.leftLb);
  assert.equal(taggedCab.plan.basis, wineCab.plan.basis);
  const wineFieldRow = seasonTable(wine, "field", 2026).find((row) => row.nutrient === "K")!;
  const taggedField = seasonTable(other, "field", 2026).find((row) => row.nutrient === "K")!;
  assert.equal(taggedField.plannedLb, wineFieldRow.plannedLb);
  assert.equal(taggedField.plan.basis, wineFieldRow.plan.basis);
  assert.doesNotMatch(taggedField.plan.sentence, /table grapes/i);
  doc.fertilizers = [{
    id: "over", date: "2026-04-01", product: "Urea", lbNPerAcre: 0, varietalId: "", note: "",
    nutrients: { N: 8 },
  }];
  const over = seasonTable(doc, "field", 2026).find((row) => row.nutrient === "N")!;
  assert.equal(over.appliedLb, 8);
  assert.equal(over.leftLb, 0);
  assert.ok(over.plannedLb != null && over.plannedLb < 8);
  assert.ok(Math.abs((over.overLb ?? 0) - (8 - over.plannedLb)) < 1e-9);
  const cab = seasonTable(doc, "cab", 2026).find((row) => row.nutrient === "N")!;
  const cabExpected = 8 * scopeSummary(doc, "cab").acres / scopeSummary(doc, "field").acres;
  assert.equal(cab.uncertain, false);
  assert.ok(Math.abs(cab.appliedLb - cabExpected) < 1e-9);
  assert.equal(cab.leftLb, cab.appliedLb > (cab.plannedLb ?? 0) ? 0 : (cab.plannedLb ?? 0) - cab.appliedLb);
});

function splitField(): FieldDoc {
  const seed = blankField({
    id: "f", name: "Block", rows: 2, vinesPerRow: 2, vineFt: 6, rowFt: 10, headlandFt: 0,
    lat: 34, lon: -120, elevationFt: 100, weatherZip: "93446", timezone: "America/Los_Angeles", property: "Ranch", now: "2026-03-01T12:00:00.000Z",
  });
  seed.acresOverride = 1.82;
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
  return doc;
}

function classOf(doc: FieldDoc, varietalId: string, vigor: "weak" | "medium" | "vigorous", savedAt: string, read: "bloom" | "veraison" = "bloom"): FieldDoc {
  return step(doc, {
    id: `v-${varietalId}-${read}-${savedAt}`,
    fieldId: doc.id,
    type: "vigor.upsert",
    baseVersion: doc.version,
    record: {
      id: `rec-${varietalId}-${read}`,
      varietalId,
      season: 2026,
      date: "2026-05-20",
      read,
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

test("vigorous holds soil N at 0 and the whole field drops by that varietal's prior planned", () => {
  const doc = splitField();
  doc.fertilizers = [{ id: "urea", date: "2026-06-01", product: "Urea", lbNPerAcre: 0, varietalId: "cab", note: "", nutrients: { N: 2.1 } }];
  doc.sprays = [{ id: "kelp", date: "2026-06-02", time: "06:00", product: "Kelp", target: "", phiDays: 0, reiHours: 0, varietalId: "cab", note: "", nutrients: { N: 3 } }];
  const beforeCab = rowN(doc, "cab");
  const beforePsy = rowN(doc, "psy");
  const beforeField = rowN(doc, "field");
  const beforeRest = seasonTable(doc, "cab", 2026).filter((row) => row.nutrient !== "N");
  const foliarBefore = seasonTable(doc, "cab", 2026).map((row) => ({ nutrient: row.nutrient, appliedLb: row.appliedLb, uptakeLb: row.uptakeLb }));
  assert.ok(beforeCab.plannedLb != null && beforeCab.plannedLb > 0);
  assert.equal(beforeCab.nHold, undefined);

  const held = classOf(doc, "cab", "vigorous", "2026-05-20T12:00:00.000Z");
  const cab = rowN(held, "cab");
  const psy = rowN(held, "psy");
  const field = rowN(held, "field");
  assert.equal(cab.plannedLb, 0);
  assert.equal(cab.nHold?.wasLb, beforeCab.plannedLb);
  assert.equal(cab.nHold?.names.join(", "), "Cabernet");
  assert.equal(cab.leftLb, 0);
  assert.ok(cab.overLb != null && Math.abs(cab.overLb - cab.appliedLb) < 1e-9);
  assert.equal(cab.appliedLb, beforeCab.appliedLb);
  assert.ok(cab.appliedLb > 0);
  assert.deepEqual(psy, beforePsy);
  assert.ok(Math.abs((field.plannedLb ?? 0) - ((beforeField.plannedLb ?? 0) - (beforeCab.plannedLb ?? 0))) < 1e-9);
  assert.equal(field.nHold?.recordId, null);
  assert.deepEqual(field.nHold?.names, ["Cabernet"]);
  assert.equal(field.appliedLb, beforeField.appliedLb);
  assert.deepEqual(seasonTable(held, "cab", 2026).filter((row) => row.nutrient !== "N"), beforeRest);
  assert.deepEqual(seasonTable(held, "cab", 2026).map((row) => ({ nutrient: row.nutrient, appliedLb: row.appliedLb, uptakeLb: row.uptakeLb })), foliarBefore);
  assert.equal(held.sprays[0]?.nutrients?.N, 3);
  assert.equal(held.fertilizers[0]?.nutrients?.N, 2.1);
  assert.equal(rowN(held, "cab", 2025).nHold, undefined);
  assert.equal(rowN(held, "cab", 2025).plannedLb, rowN(doc, "cab", 2025).plannedLb);

  const medium = classOf(held, "cab", "medium", "2026-05-21T00:00:00.000Z");
  const mediumCab = rowN(medium, "cab");
  const cabAcres = scopeSummary(medium, "cab").acres;
  assert.equal(mediumCab.nHold, undefined);
  assert.equal(mediumCab.plan.basis, "Vigor says medium · 17.5 lb/ac");
  assert.ok(Math.abs((mediumCab.plannedLb ?? 0) - 17.5 * cabAcres) < 1e-9);
  assert.ok(Math.abs((mediumCab.plan.lbPerAc ?? 0) - 17.5) < 1e-9);
  const openLb = (beforeField.plannedLb ?? 0) - (beforeCab.plannedLb ?? 0) - (beforePsy.plannedLb ?? 0);
  assert.ok(Math.abs((rowN(medium, "field").plannedLb ?? 0) - (17.5 * cabAcres + (beforePsy.plannedLb ?? 0) + openLb)) < 1e-9);
  const weak = classOf(doc, "cab", "weak", "2026-05-20T12:00:00.000Z");
  assert.deepEqual(rowN(weak, "cab"), beforeCab);
  assert.deepEqual(rowN(weak, "field"), beforeField);

  const again = classOf(medium, "cab", "vigorous", "2026-05-22T00:00:00.000Z");
  const recordId = again.vigor[0]!.id;
  const undone = step(again, { id: "del", fieldId: "f", type: "vigor.delete", baseVersion: 0, recordId });
  assert.equal(undone.vigor.length, 0);
  assert.deepEqual(rowN(undone, "cab"), beforeCab);
  assert.deepEqual(rowN(undone, "field"), beforeField);
  const matched = splitField();
  const full = rowN(matched, "field").plannedLb ?? 0;
  matched.fertilizers = [{ id: "full", date: "2026-06-01", product: "Compost", lbNPerAcre: 10, varietalId: "", note: "", nutrients: { N: full } }];
  const prior = rowN(matched, "cab").plannedLb ?? 0;
  const heldFull = classOf(matched, "cab", "vigorous", "2026-05-20T12:00:00.000Z");
  const summed = rowN(heldFull, "field");
  assert.ok(Math.abs(summed.appliedLb - full) < 1e-6);
  assert.ok(Math.abs((summed.plannedLb ?? 0) - (full - prior)) < 1e-9);
  assert.ok(summed.overLb != null && Math.abs(summed.overLb - prior) < 1e-6);
  assert.equal(summed.leftLb, 0);
});

test("the latest vigor read wins, and a second varietal hold adds its own prior planned", () => {
  let doc = splitField();
  doc = classOf(doc, "cab", "vigorous", "2026-05-20T00:00:00.000Z", "bloom");
  doc = classOf(doc, "cab", "medium", "2026-07-02T00:00:00.000Z", "veraison");
  assert.equal(rowN(doc, "cab").nHold, undefined);
  doc = classOf(doc, "cab", "vigorous", "2026-07-03T00:00:00.000Z", "veraison");
  assert.equal(rowN(doc, "cab").plannedLb, 0);
  const beforePsy = rowN(doc, "psy").plannedLb;
  const beforeField = rowN(doc, "field").plannedLb ?? 0;
  doc = classOf(doc, "psy", "vigorous", "2026-07-04T00:00:00.000Z");
  assert.equal(rowN(doc, "psy").plannedLb, 0);
  assert.equal(rowN(doc, "psy").nHold?.wasLb, beforePsy);
  assert.ok(Math.abs((rowN(doc, "field").plannedLb ?? 0) - (beforeField - (beforePsy ?? 0))) < 1e-9);
  assert.deepEqual(rowN(doc, "field").nHold?.names, ["Cabernet", "Petite Syrah"]);
});
