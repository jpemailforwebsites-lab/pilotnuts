import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { BABY_N_OZ, babyLb } from "./baby-block.ts";
import { acreShares, buildApplicationRecords, formatPlanShown, formatScopeTotal, planMixLine, scopeSummary, seasonTable, withSeasonYield } from "./season-plan.ts";
import { labelShareAcres } from "./budget.ts";
import { blankField } from "./doc.ts";
import { appliedAcreRate } from "./nutrient-ledger.ts";
import { cellAcres, displayAcres, formatFixed, planAcres, plantedAcres, SQ_FT_PER_ACRE, tallyField, vineCount } from "./math.ts";
import { theoryAcres } from "./plan-basis.ts";
import { makeBlockSample, makeSample } from "./sample.ts";
import { freshVarietal, plantedSnapshot } from "./season.ts";
import { irrigationCredit } from "./water-credit.ts";
import { GAL_PER_ACRE_INCH } from "./water-credit.ts";
import { youngCells } from "./vine-age.ts";
import type { FieldDoc } from "./types.ts";

const AT = "2026-11-15T12:00:00.000Z";
const CELL = (6 * 10) / SQ_FT_PER_ACRE;

function stress(): FieldDoc {
  const doc = blankField({
    id: "stress",
    name: "Stress Farm",
    rows: 20,
    vinesPerRow: 30,
    vineFt: 6,
    rowFt: 10,
    headlandFt: 12,
    lat: 33.4,
    lon: -112,
    weatherZip: "85001",
    now: AT,
  });
  doc.states = Array.from({ length: 600 }, (_, index) => (index < 25 ? "live" : index < 35 ? "baby" : "vacant"));
  const planted: Record<string, number> = {};
  for (let index = 25; index < 35; index += 1) planted[String(index)] = 2026;
  doc.plantedSeason = planted;
  return doc;
}

function shown(doc: FieldDoc, tons: number | null) {
  const next = tons == null ? doc : withSeasonYield(doc, "field", 2026, tons, AT);
  const acres = scopeSummary(next, "field").acres;
  const rows = seasonTable(next, "field", 2026);
  const cell = (nutrient: "N" | "P" | "K" | "Mg") => {
    const row = rows.find((item) => item.nutrient === nutrient)!;
    return {
      rate: formatPlanShown(row.plan.lbPerAc, nutrient),
      line: planMixLine(nutrient, row.plan, acres > 0 && row.plannedLb != null ? row.plannedLb / acres : null),
      equation: row.plan.equation,
      young: row.plan.youngMix,
      total: row.plannedLb,
    };
  };
  return { acres, N: cell("N"), P: cell("P"), K: cell("K"), Mg: cell("Mg") };
}

test("Stress Farm plans on the one acreage at 4.5 t, 6 t, and no yield", () => {
  const doc = stress();
  assert.equal(youngCells(doc, 2026).length, 10);
  assert.equal(planAcres(doc), displayAcres(doc).acres);
  assert.equal(formatFixed(displayAcres(doc).acres, 2), "1.05");
  assert.equal(displayAcres(doc).override, false);
  assert.equal(formatFixed(planAcres(doc), 2), "1.05");
  const at45 = shown(doc, 4.5);
  assert.deepEqual(
    { N: at45.N.rate, P: at45.P.rate, K: at45.K.rate, Mg: at45.Mg.rate },
    { N: "12.7", P: "2.7", K: "26.6", Mg: "0.89" },
  );
  assert.equal(formatScopeTotal(at45.N.total, "N", at45.acres), "13.4 lb on 1.05 ac");
  assert.equal(at45.N.line, "4.5 × 2.8 = 12.6 on 25 vines · 10 young at 0.5 oz · 12.7 lb/ac");
  assert.equal(at45.P.line, "4.5 × 0.6 = 2.7 on 25 vines · 10 young get none · 2.7 lb/ac");
  assert.equal(at45.K.line, "4.5 × 6.0 = 27 on 25 vines · 10 young get none · 26.6 lb/ac");
  assert.equal(at45.Mg.line, "4.5 × 0.2 = 0.9 on 25 vines · 10 young get none · 0.89 lb/ac");
  const at6 = shown(doc, 6);
  assert.deepEqual(
    { N: at6.N.rate, P: at6.P.rate, K: at6.K.rate, Mg: at6.Mg.rate },
    { N: "16.9", P: "3.6", K: "35.5", Mg: "1.2" },
  );
  const none = shown(doc, null);
  assert.equal(none.N.rate, "10.2");
  assert.equal(none.N.young, null);
  assert.equal(none.N.line, null);
  const matureAcres = planAcres(doc) - 10 * CELL;
  const youngLb = babyLb(BABY_N_OZ.baby1, 10);
  assert.ok(Math.abs((at45.N.total ?? 0) - (12.6 * matureAcres + youngLb)) < 1e-6);
  assert.ok(Math.abs((at6.N.total ?? 0) - (at45.N.total ?? 0) - (1.5 * 2.8 * matureAcres)) < 1e-6);
  assert.ok(Math.abs((at6.N.total ?? 0) - 16.8 * matureAcres - youngLb) < 1e-6);
  assert.ok(Math.abs((none.N.total ?? 0) - (10 * matureAcres + youngLb)) < 1e-6);
});

test("a typed acreage replaces the estimate everywhere", () => {
  const doc = stress();
  doc.acresOverride = 5;
  assert.deepEqual(displayAcres(doc), { acres: 5, override: true });
  assert.equal(planAcres(doc), 5);
  const after = shown(doc, 4.5);
  assert.equal(after.acres, 5);
  assert.equal(after.N.rate, "12.6");
  const youngLb = babyLb(BABY_N_OZ.baby1, 10);
  assert.ok(Math.abs((after.N.total ?? 0) - (12.6 * (5 - 10 * CELL) + youngLb)) < 1e-6);
  const empty = blankField({
    id: "bare", name: "Acreage only", rows: 4, vinesPerRow: 4, vineFt: 6, rowFt: 10, headlandFt: 12,
    lat: 33.4, lon: -112, weatherZip: "85001", now: AT,
  });
  empty.acresOverride = 2;
  assert.equal(vineCount(tallyField(empty)), 0);
  assert.equal(planAcres(empty), 2);
  assert.equal(scopeSummary(empty, "field").acres, 2);
  const planned = shown(empty, 4.5);
  assert.equal(planned.N.rate, "12.6");
  assert.ok(Math.abs((planned.N.total ?? 0) - 25.2) < 1e-6);
});

test("varietal shares of the one acreage add up, and headland moves that acreage", () => {
  const doc = blankField({
    id: "mix", name: "Mix", rows: 1, vinesPerRow: 6, vineFt: 6, rowFt: 10, headlandFt: 12,
    lat: 33.4, lon: -112, weatherZip: "85001", now: AT,
  });
  doc.states = ["live", "dead", "live", "baby", "live", "vacant"];
  doc.varietals = [freshVarietal({ id: "cab", name: "Cabernet", color: "#7a1f2b" })];
  doc.varietalIds = ["cab", "cab", "", "", "", ""];
  const field = planAcres(doc);
  const cab = scopeSummary(doc, "cab").acres;
  const shares = acreShares(doc);
  const open = shares.find((row) => row.varietalId === "")?.acres ?? 0;
  assert.ok(Math.abs(cab - (2 / 5) * field) < 1e-9);
  assert.ok(Math.abs(open - (3 / 5) * field) < 1e-9);
  assert.ok(Math.abs(cab + open - field) < 1e-9);
  assert.ok(Math.abs(shares.reduce((sum, row) => sum + row.acres, 0) - field) < 1e-9);
  const rated = withSeasonYield(stress(), "field", 2026, 4.5, AT);
  const rates = () => seasonTable(rated, "field", 2026).map((row) => formatPlanShown(row.plan.lbPerAc, row.nutrient));
  const totals = () => seasonTable(rated, "field", 2026).map((row) => row.plannedLb);
  const first = rates();
  const firstTotals = totals();
  const label = displayAcres(rated).acres;
  rated.headlandFt = 40;
  assert.ok(displayAcres(rated).acres > label);
  assert.notDeepEqual(rates(), first);
  assert.notDeepEqual(totals(), firstTotals);
  assert.ok(Math.abs(planAcres(rated) - displayAcres(rated).acres) < 1e-12);
});

test("marking a vacant vine does not change the grid estimate", () => {
  const doc = blankField({
    id: "even", name: "Even", rows: 2, vinesPerRow: 2, vineFt: 6, rowFt: 10, headlandFt: 12,
    lat: 33.4, lon: -112, weatherZip: "85001", now: AT,
  });
  doc.states = ["live", "vacant", "vacant", "vacant"];
  const seeded = withSeasonYield(doc, "field", 2026, 4.5, AT);
  const read = (field: FieldDoc) => {
    const rows = seasonTable(field, "field", 2026);
    return {
      rates: rows.map((row) => formatPlanShown(row.plan.lbPerAc, row.nutrient)),
      totals: rows.map((row) => row.plannedLb),
    };
  };
  const one = read(seeded);
  seeded.states[1] = "live";
  const two = read(seeded);
  assert.deepEqual(two.rates, one.rates);
  assert.deepEqual(two.totals, one.totals);
  seeded.states[1] = "vacant";
  assert.deepEqual(read(seeded).totals, one.totals);
});

test("a new whole-field send stores planted acres and a past send stays put", () => {
  const doc = withSeasonYield(stress(), "field", 2026, 4.5, AT);
  const planned = seasonTable(doc, "field", 2026).find((row) => row.nutrient === "N")!;
  doc.fertilizers = [{
    id: "old-send",
    date: "2026-05-01",
    product: "Urea",
    lbNPerAcre: 10,
    varietalId: "",
    note: "",
    nutrients: { N: 2.7 },
    sentAcres: 0.27,
  }];
  const built = buildApplicationRecords({
    eventId: "evt-stress-1",
    doc,
    route: "soil",
    date: "2026-06-01",
    varietalIds: [],
    lines: [{ id: "line", productId: "urea", product: "Urea", nutrients: { N: planned.plannedLb ?? 0 }, containers: 1, reiHours: 0, phiDays: 0 }],
  });
  assert.equal(built.ok, true);
  if (!built.ok) return;
  assert.equal(doc.fertilizers[0]!.sentAcres, 0.27);
  assert.ok(Math.abs((built.fertilizers[0]!.sentAcres ?? 0) - displayAcres(doc).acres) < 1e-6);
  const past = appliedAcreRate(doc, "soil", "field", "N", 2026);
  const fieldAcres = scopeSummary(doc, "field").acres;
  assert.ok(fieldAcres > 0);
  assert.ok(past.rate != null && Math.abs(past.rate - 2.7 / fieldAcres) < 1e-6);
});

test("the Plan line stays plain when no young vine is mixed in", () => {
  const doc = stress();
  doc.states = Array.from({ length: 600 }, (_, index) => (index < 35 ? "live" : "vacant"));
  doc.plantedSeason = {};
  const next = withSeasonYield(doc, "field", 2026, 4.5, AT);
  const row = seasonTable(next, "field", 2026).find((item) => item.nutrient === "N")!;
  assert.equal(row.plan.youngMix, null);
  assert.equal(row.plan.equation, "4.5 × 2.8 = 12.6 lb/ac");
  assert.equal(planMixLine("N", row.plan, row.plan.lbPerAc), null);
  assert.equal(formatPlanShown(row.plan.lbPerAc, "N"), "12.6");
  const solo = blankField({
    id: "solo", name: "Solo 1990", rows: 10, vinesPerRow: 20, vineFt: 6, rowFt: 10, headlandFt: 12,
    lat: 33.4, lon: -112, weatherZip: "85001", now: AT,
  });
  solo.states = Array.from({ length: 200 }, (_, index) => (index < 13 ? "live" : "vacant"));
  assert.equal(planAcres(solo), displayAcres(solo).acres);
  assert.equal(formatFixed(planAcres(solo), 2), "0.41");
  assert.equal(formatFixed(displayAcres(solo).acres, 2), "0.41");
  const plain = seasonTable(withSeasonYield(solo, "field", 2026, 4.5, AT), "field", 2026).find((item) => item.nutrient === "N")!;
  assert.equal(plain.plan.equation, "4.5 × 2.8 = 12.6 lb/ac");
  assert.equal(plain.plan.youngMix, null);
  const varietal = blankField({
    id: "var", name: "Block", rows: 1, vinesPerRow: 4, vineFt: 6, rowFt: 10, headlandFt: 0,
    lat: 33.4, lon: -112, weatherZip: "85001", now: AT,
  });
  varietal.states = ["live", "live", "live", "live"];
  varietal.varietals = [freshVarietal({ id: "cab", name: "Cabernet", color: "#7a1f2b" })];
  varietal.varietalIds = ["cab", "cab", "cab", "cab"];
  const mature = seasonTable(withSeasonYield(varietal, "cab", 2026, 4.5, AT), "cab", 2026).find((item) => item.nutrient === "N")!;
  assert.equal(mature.plan.equation, "4.5 × 2.8 = 12.6 lb/ac");
  assert.equal(mature.plan.youngMix, null);
  varietal.states = ["live", "live", "live", "baby"];
  varietal.plantedSeason = { "3": 2026 };
  const mixed = withSeasonYield(varietal, "cab", 2026, 4.5, AT);
  const young = seasonTable(mixed, "cab", 2026).find((item) => item.nutrient === "N")!;
  const acres = scopeSummary(mixed, "cab").acres;
  const rate = young.plannedLb != null && acres > 0 ? young.plannedLb / acres : null;
  assert.equal(planMixLine("N", young.plan, rate), `4.5 × 2.8 = 12.6 on 3 vines · 1 young at 0.5 oz · ${formatPlanShown(rate, "N")} lb/ac`);
});

test("a baby block stays on its per-vine nitrogen, and a vigorous hold still zeroes soil N", () => {
  const doc = blankField({
    id: "baby", name: "Babies", rows: 1, vinesPerRow: 2, vineFt: 6, rowFt: 10, headlandFt: 0,
    lat: 33.4, lon: -112, weatherZip: "85001", now: AT,
  });
  const baby = freshVarietal({ id: "cab", name: "Cabernet", color: "#7a1f2b" });
  baby.ageClass = { cls: "baby1", from: 2026 };
  doc.varietals = [baby];
  doc.varietalIds = ["cab", "cab"];
  doc.states = ["live", "live"];
  const low = seasonTable(withSeasonYield(doc, "cab", 2026, 4, AT), "cab", 2026).find((row) => row.nutrient === "N")!;
  const high = seasonTable(withSeasonYield(doc, "cab", 2026, 6, AT), "cab", 2026).find((row) => row.nutrient === "N")!;
  assert.equal(low.plannedLb, babyLb(BABY_N_OZ.baby1, 2));
  assert.equal(high.plannedLb, low.plannedLb);
  const held = blankField({
    id: "hold", name: "Hold", rows: 1, vinesPerRow: 2, vineFt: 6, rowFt: 10, headlandFt: 0,
    lat: 33.4, lon: -112, weatherZip: "85001", now: AT,
  });
  held.states = ["live", "live"];
  held.varietals = [freshVarietal({ id: "cab", name: "Cabernet", color: "#7a1f2b" })];
  held.varietalIds = ["cab", "cab"];
  const open = withSeasonYield(held, "cab", 2026, 4.5, AT);
  const before = seasonTable(open, "cab", 2026).find((row) => row.nutrient === "N")!;
  assert.ok((before.plannedLb ?? 0) > 0);
  open.vigor = [{
    id: "vig", varietalId: "cab", season: 2026, date: "2026-05-20", read: "bloom", vigor: "vigorous",
    tips: null, laterals: null, canopy: null, photos: [], note: "", savedAt: AT,
  }];
  const after = seasonTable(open, "cab", 2026).find((row) => row.nutrient === "N")!;
  assert.equal(after.plannedLb, 0);
  assert.equal(after.nHold?.wasLb, before.plannedLb);
});

test("new harvest snapshots use planted acres, and the sample override is not the zero-vine fallback", () => {
  const doc = stress();
  const snap = plantedSnapshot(doc, "");
  assert.equal(snap.vines, 35);
  assert.ok(Math.abs(snap.acres - planAcres(doc)) < 1e-12);
  const sample = makeSample(AT);
  const block = makeBlockSample(AT);
  assert.equal(sample.acresOverride, null);
  assert.ok(vineCount(tallyField(sample)) > 0);
  assert.equal(block.acresOverride, 1.82);
  assert.ok(vineCount(tallyField(block)) > 0);
  assert.equal(planAcres(block), 1.82);
  assert.ok(Math.abs(planAcres(block) - plantedAcres(block)) > 1e-4);
  const plan = readFileSync(new URL("../../components/field/plan-screen.tsx", import.meta.url), "utf8");
  assert.match(plan, /est\."/);
});

test("Stress Farm water credit stays on the label acres", () => {
  const doc = stress();
  assert.equal(irrigationCredit(doc, "field", 2026, labelShareAcres(doc, "field")).status, "needs-test");
  assert.equal(irrigationCredit(doc, "field", 2026, theoryAcres(doc, "field")).lbPerAc, null);
  assert.ok(Math.abs(labelShareAcres(doc, "field") - displayAcres(doc).acres) < 1e-12);
  assert.ok(Math.abs(theoryAcres(doc, "field") - planAcres(doc)) < 1e-12);
  const wet = stress();
  const gallons = 12 * GAL_PER_ACRE_INCH;
  wet.valves = [{
    id: "v", name: "Set A", color: "#3BB2CD", notes: "", deletedAt: null,
    settings: [{ emitters: 1, gph: gallons / 35, from: "2026-01-01" }],
  }];
  wet.valveIds = wet.states.map((state, index) => (index < 35 ? "v" : ""));
  wet.runs = [{ id: "r", valveId: "v", date: "2026-06-01", time: "06:00", minutes: 60, status: "ran", note: "" }];
  wet.waterTests = [{ id: "t", date: "2026-05-01", sourceType: "well", sourceName: "Well 4", nitratePpm: 10, nitrateUnits: "NO3-N" }];
  const water = irrigationCredit(wet, "field", 2026, labelShareAcres(wet, "field"));
  const plan = irrigationCredit(wet, "field", 2026, theoryAcres(wet, "field"));
  assert.equal(water.status, "credit");
  assert.equal(plan.status, "credit");
  assert.ok(Math.abs((water.lb ?? 0) - (plan.lb ?? 0)) < 1e-6);
  assert.ok(Math.abs((water.lbPerAc ?? 0) - (plan.lbPerAc ?? 0)) < 1e-6);
  console.log(`water-before ${water.perAcreText} plan-before ${water.perAcreText} water-after ${water.perAcreText} plan-after ${plan.perAcreText}`);
});
