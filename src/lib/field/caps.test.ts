import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { boronWindowLeft } from "./budget.ts";
import {
  B_FALL_G_PER_AC,
  B_SPRAY_G_PER_AC,
  B_YEAR_G_PER_AC,
  CU_CAP_G_PER_AC,
  HA_PER_AC,
  LB_GRAMS,
  capBlocksSend,
  capView,
  cleanCaps,
  copperFromProduct,
  copperGrams,
  copperPercent,
  formatGramAmount,
  formatGPerAc,
  inBoronWindow,
  inCopperWindow,
  missingAnalysisBlocks,
  needsCopperPercent,
  pendingOpens,
  shiftCalendarYears,
} from "./caps.ts";
import { cellAcres } from "./math.ts";
import { blankField, normalizeDoc } from "./doc.ts";
import { applyOp } from "./ops.ts";
import { nutrientEffect, applyCue, seasonTable, PLAN_NUTRIENTS, scopeSummary } from "./season-plan.ts";
import { freshVarietal } from "./season.ts";
import { DISPLAY_STAGES } from "./phenology.ts";
import type { FieldDoc, FertilizerEntry, Spray } from "./types.ts";

const AS_OF = "2026-11-13";

function dayIso(asOf: string, delta: number): string {
  return new Date(Date.parse(`${asOf}T00:00:00Z`) + delta * 86400000).toISOString().slice(0, 10);
}

function yard(): FieldDoc {
  const doc = blankField({
    id: "f",
    name: "Block",
    rows: 1,
    vinesPerRow: 4,
    vineFt: 6,
    rowFt: 10,
    headlandFt: 0,
    lat: 34,
    lon: -112,
    elevationFt: 1000,
    weatherZip: "89031",
    timezone: "America/Phoenix",
    property: "Ranch",
    now: "2026-06-01T12:00:00.000Z",
  });
  doc.acresOverride = 4;
  doc.varietals = [
    freshVarietal({ id: "sy", name: "Syrah", color: "#7a1f2b" }),
    freshVarietal({ id: "cab", name: "Cabernet", color: "#c4a574" }),
  ];
  doc.varietalIds = ["sy", "sy", "sy", "cab"];
  for (let i = 0; i < doc.states.length; i += 1) if (doc.states[i] !== "black") doc.states[i] = "live";
  return doc;
}

function spray(partial: Partial<Spray> & Pick<Spray, "id" | "date" | "nutrients">): Spray {
  return {
    time: "06:00",
    product: partial.product ?? "Send",
    target: "Foliar",
    phiDays: 0,
    reiHours: 0,
    varietalId: partial.varietalId ?? "",
    note: "",
    ...partial,
  };
}

function fert(partial: Partial<FertilizerEntry> & Pick<FertilizerEntry, "id" | "date" | "nutrients">): FertilizerEntry {
  return {
    product: partial.product ?? "Send",
    lbNPerAcre: 0,
    varietalId: partial.varietalId ?? "",
    note: "",
    ...partial,
  };
}

function budgets(doc: FieldDoc) {
  const table = seasonTable(doc, "field", 2026).map((row) => ({
    nutrient: row.nutrient,
    plannedLb: row.plannedLb,
    appliedLb: row.appliedLb,
    leftLb: row.leftLb,
    uptakeLb: row.uptakeLb,
  }));
  const cues: Record<string, string> = {};
  for (const stage of DISPLAY_STAGES) {
    for (const nutrient of PLAN_NUTRIENTS) {
      for (const route of ["soil", "foliar"] as const) {
        const cue = applyCue(doc, "field", 2026, nutrient, route, stage);
        cues[`${stage}:${nutrient}:${route}`] = `${cue.line}|${cue.tag?.word ?? ""}|${cue.tag?.trail ?? ""}`;
      }
    }
  }
  return { table, cues };
}

test("28 kg/ha is 11,331.198 g/ac and 1 lb is 453.59237 g", () => {
  assert.equal(HA_PER_AC, 0.40468564224);
  assert.equal(CU_CAP_G_PER_AC, 28_000 * HA_PER_AC);
  assert.equal(Math.round(CU_CAP_G_PER_AC * 1000) / 1000, 11331.198);
  assert.equal(formatGPerAc(CU_CAP_G_PER_AC), "11,331 g/ac");
  assert.equal(LB_GRAMS, 453.59237);
  assert.equal(B_YEAR_G_PER_AC, 453.59237);
  assert.equal(formatGramAmount(1250), "1,250");
  assert.equal(formatGramAmount(8.1), "8.1");
  assert.equal(formatGramAmount(8.14), "8.1");
  assert.equal(formatGramAmount(B_SPRAY_G_PER_AC), "227");
  assert.equal(formatGramAmount(B_FALL_G_PER_AC), "454");
});

test("copper calendar window drops the anniversary and keeps the next day, including a leap day", () => {
  assert.equal(shiftCalendarYears("2024-02-29", -7), "2017-02-28");
  assert.equal(inCopperWindow("2017-02-28", "2024-02-29"), false);
  assert.equal(inCopperWindow("2017-03-01", "2024-02-29"), true);
  assert.equal(inCopperWindow("2019-11-13", AS_OF), false);
  assert.equal(inCopperWindow("2019-11-14", AS_OF), true);
  assert.equal(inCopperWindow(AS_OF, AS_OF), true);
  const doc = yard();
  const acres = scopeSummary(doc, "cab").acres;
  doc.sprays = [
    spray({ id: "out", date: "2019-11-13", nutrients: { Cu: 500 }, varietalId: "cab", sentAcres: acres, product: "Old soap" }),
    spray({ id: "in", date: "2019-11-14", nutrients: { Cu: 40 }, varietalId: "cab", sentAcres: acres, product: "Kocide 3000" }),
  ];
  const view = capView({ doc, bottles: [], element: "Cu", scope: "cab", asOf: AS_OF, stage: "Set", pending: [] });
  assert.equal(view.lines.length, 1);
  assert.equal(view.lines[0]?.product, "Kocide 3000");
  assert.ok(Math.abs(view.usedG - 40 / acres) < 1e-6);
});

test("boron 366 and 730 day edges match boronWindowLeft", () => {
  const inside = dayIso(AS_OF, -365);
  const outside = dayIso(AS_OF, -366);
  const insideTwo = dayIso(AS_OF, -729);
  const outsideTwo = dayIso(AS_OF, -730);
  assert.equal(inBoronWindow(inside, AS_OF, 366), true);
  assert.equal(inBoronWindow(outside, AS_OF, 366), false);
  assert.equal(inBoronWindow(insideTwo, AS_OF, 730), true);
  assert.equal(inBoronWindow(outsideTwo, AS_OF, 730), false);
  assert.equal(boronWindowLeft([{ date: inside, lb: 0.4 }], AS_OF, 1), 0.6);
  assert.equal(boronWindowLeft([{ date: outside, lb: 0.4 }], AS_OF, 1), 1);
  assert.equal(boronWindowLeft([{ date: insideTwo, lb: 1.5 }], AS_OF, 1), 0.5);
  assert.equal(boronWindowLeft([{ date: outsideTwo, lb: 1.5 }], AS_OF, 1), 1);
});

test("metallic copper wins, a later percent counts old sends, and a name-only product asks for the percent", () => {
  const both = { id: "k", name: "Kocide 3000", form: "dry" as const, size: 1, unit: "lb", density: null, analysis: { Cu: 46.1 }, mceCu: 30 };
  assert.equal(copperPercent(both), 30);
  assert.equal(copperFromProduct(both, 1), 0.3 * LB_GRAMS);
  const mceOnly = nutrientEffect({ form: "dry", unit: "lb", amount: 1, density: null, analysis: {}, pkBasis: "elemental", route: "soil", mceCu: 30 });
  assert.equal(mceOnly.nutrients.Cu, 0.3);
  const foliar = nutrientEffect({ form: "dry", unit: "lb", amount: 1, density: null, analysis: { Cu: 46.1 }, pkBasis: "elemental", route: "foliar", mceCu: 30 });
  assert.ok(Math.abs((foliar.nutrients.Cu ?? 0) - 0.3 * LB_GRAMS) < 1e-4);
  const row = { date: "2024-06-01", bottleId: "k", containers: 1, nutrients: { Cu: 0 }, product: "Kocide 3000" };
  const bare = { ...both, size: 10, mceCu: undefined, analysis: { Cu: 0 } };
  assert.equal(copperGrams(row, bare, "soil"), 0);
  assert.equal(copperGrams(row, { ...bare, mceCu: 30 }, "soil"), 10 * 0.3 * LB_GRAMS);
  assert.equal(row.nutrients.Cu, 0);
  assert.equal(needsCopperPercent({ name: "Kocide 3000", analysis: { Cu: 0 } }), true);
  assert.equal(needsCopperPercent({ name: "Bordeaux mix" }), true);
  assert.equal(needsCopperPercent({ name: "Kelp extract", analysis: { Cu: 0 } }), false);
  assert.equal(missingAnalysisBlocks(0, { name: "Cupric hydroxide" }), false);
  assert.equal(missingAnalysisBlocks(0, { name: "Kelp extract" }), true);
  assert.equal(missingAnalysisBlocks(2, { name: "Kelp extract" }), false);
  assert.equal(capBlocksSend(), false);
});

test("foliar and soil copper and boron add, and a whole-field send uses the acres it covered", () => {
  const doc = yard();
  assert.ok(Math.abs(scopeSummary(doc, "sy").acres - 3) < 1e-9);
  assert.ok(Math.abs(scopeSummary(doc, "cab").acres - 1) < 1e-9);
  doc.sprays = [
    spray({ id: "leaf", date: "2026-06-01", nutrients: { Cu: 400, B: 40 }, sentAcres: 4, product: "Kocide 3000" }),
  ];
  doc.fertilizers = [
    fert({ id: "soil", date: "2026-05-01", nutrients: { Cu: 400 / LB_GRAMS, B: 20 / LB_GRAMS }, sentAcres: 4, product: "Copper sulfate" }),
    fert({ id: "cab", date: "2026-07-01", nutrients: { Cu: 50 / LB_GRAMS }, sentAcres: 1, varietalId: "cab", product: "Copper soap" }),
  ];
  const copper = capView({ doc, bottles: [], element: "Cu", scope: "field", asOf: AS_OF, stage: "Set", pending: [] });
  assert.equal(copper.scopeName, "Cabernet");
  assert.ok(Math.abs(copper.usedG - 250) < 1e-6);
  const syrah = capView({ doc, bottles: [], element: "Cu", scope: "sy", asOf: AS_OF, stage: "Set", pending: [] });
  assert.equal(syrah.scopeName, "");
  assert.ok(Math.abs(syrah.usedG - 200) < 1e-6);
  const boron = capView({ doc, bottles: [], element: "B", scope: "sy", asOf: AS_OF, stage: "Bloom", pending: [] });
  assert.ok(Math.abs(boron.usedG - 15) < 1e-6);
});

test("a pending send past the cap is over, near starts at 80 percent, and per-spray boron warns without blocking", () => {
  const doc = yard();
  const acres = scopeSummary(doc, "cab").acres;
  doc.sprays = [
    spray({ id: "full", date: "2026-08-01", nutrients: { Cu: CU_CAP_G_PER_AC * acres }, varietalId: "cab", sentAcres: acres, product: "Kocide 3000" }),
  ];
  const atCap = capView({ doc, bottles: [], element: "Cu", scope: "cab", asOf: AS_OF, stage: "Veraison", pending: [] });
  assert.equal(atCap.level, "near");
  const over = capView({
    doc,
    bottles: [],
    element: "Cu",
    scope: "cab",
    asOf: AS_OF,
    stage: "Veraison",
    pending: [{ product: "Kocide 3000", route: "foliar", grams: acres }],
  });
  assert.equal(over.level, "over");
  assert.ok(Math.abs(over.overG - 1) < 1e-6);
  assert.equal(over.tankText, "Copper past 7-year limit");
  assert.equal(over.overText, "This send goes past the 7-year copper limit");
  assert.equal(pendingOpens(over), true);
  assert.equal(pendingOpens(atCap), false);
  doc.sprays = [
    spray({ id: "near", date: "2026-08-01", nutrients: { Cu: CU_CAP_G_PER_AC * 0.8 * acres }, varietalId: "cab", sentAcres: acres }),
  ];
  assert.equal(capView({ doc, bottles: [], element: "Cu", scope: "cab", asOf: AS_OF, stage: "Set", pending: [] }).level, "near");
  doc.sprays = [
    spray({ id: "under", date: "2026-08-01", nutrients: { Cu: CU_CAP_G_PER_AC * 0.8 * acres - 0.01 }, varietalId: "cab", sentAcres: acres }),
  ];
  assert.equal(capView({ doc, bottles: [], element: "Cu", scope: "cab", asOf: AS_OF, stage: "Set", pending: [] }).level, "none");

  const sprayOver = capView({
    doc: yard(),
    bottles: [],
    element: "B",
    scope: "cab",
    asOf: AS_OF,
    stage: "Bloom",
    pending: [{ product: "Solubor", route: "foliar", grams: (B_SPRAY_G_PER_AC + 1) * acres }],
  });
  assert.equal(sprayOver.level, "over");
  assert.equal(sprayOver.sprayText, "Max 227 g B/ac per spray. Split into two sprays.");
  assert.match(sprayOver.sprayPill ?? "", /in one spray/);
  assert.equal(sprayOver.tankText, "Boron over per-spray max");
  assert.equal(pendingOpens(sprayOver), true);
  const fall = capView({
    doc: yard(),
    bottles: [],
    element: "B",
    scope: "cab",
    asOf: AS_OF,
    stage: "Post",
    pending: [{ product: "Solubor", route: "foliar", grams: (B_FALL_G_PER_AC + 1) * acres }],
  });
  assert.equal(fall.sprayText, "Max 454 g B/ac in one fall spray.");
  const fallOk = capView({
    doc: yard(),
    bottles: [],
    element: "B",
    scope: "cab",
    asOf: AS_OF,
    stage: "Post",
    pending: [{ product: "Solubor", route: "foliar", grams: 0.6 * LB_GRAMS * acres }],
  });
  assert.equal(fallOk.sprayPill, null);
  assert.equal(fallOk.level, "none");
  const dormant = capView({
    doc: yard(),
    bottles: [],
    element: "B",
    scope: "cab",
    asOf: AS_OF,
    stage: "Dormant",
    pending: [{ product: "Solubor", route: "foliar", grams: 2 * LB_GRAMS * acres }],
  });
  assert.equal(dormant.sprayPill, null);
});

test("own limit and off change the warning, and the 2-year boron line shows only when it is tighter", () => {
  const doc = yard();
  const acres = scopeSummary(doc, "cab").acres;
  doc.caps = { Cu: { mode: "own", ownGPerAc: 100 }, B: { mode: "off" } };
  doc.sprays = [spray({ id: "cu", date: "2026-08-01", nutrients: { Cu: 90 * acres }, varietalId: "cab", sentAcres: acres })];
  const near = capView({ doc, bottles: [], element: "Cu", scope: "cab", asOf: AS_OF, stage: "Set", pending: [] });
  assert.equal(near.level, "near");
  assert.equal(near.capG, 100);
  doc.sprays = [spray({ id: "cu", date: "2026-08-01", nutrients: { Cu: 101 * acres }, varietalId: "cab", sentAcres: acres })];
  assert.equal(capView({ doc, bottles: [], element: "Cu", scope: "cab", asOf: AS_OF, stage: "Set", pending: [] }).level, "over");
  const off = capView({ doc, bottles: [], element: "B", scope: "cab", asOf: AS_OF, stage: "Bloom", pending: [{ product: "Solubor", route: "foliar", grams: 999 }] });
  assert.equal(off.hidden, true);
  assert.equal(off.level, "none");
  assert.equal(off.ring, 0);
  assert.equal(off.tankText, null);
  assert.equal(off.lines.length, 0);

  const two = yard();
  two.fertilizers = [
    fert({ id: "old", date: dayIso(AS_OF, -400), nutrients: { B: 1.6 }, varietalId: "cab", sentAcres: acres, product: "Solubor" }),
    fert({ id: "new", date: "2026-08-01", nutrients: { B: 0.2 }, varietalId: "cab", sentAcres: acres, product: "Solubor" }),
  ];
  const tighter = capView({ doc: two, bottles: [], element: "B", scope: "cab", asOf: AS_OF, stage: "Set", pending: [] });
  assert.match(tighter.headline, /last 2 years/);
  assert.ok(tighter.twoYear);
  const yearOnly = yard();
  yearOnly.fertilizers = [fert({ id: "new", date: "2026-08-01", nutrients: { B: 0.2 }, varietalId: "cab", sentAcres: acres })];
  const year = capView({ doc: yearOnly, bottles: [], element: "B", scope: "cab", asOf: AS_OF, stage: "Set", pending: [] });
  assert.equal(year.twoYear, null);
  assert.match(year.headline, /366 days/);
});

test("cap settings round-trip on the field and do not change plan budgets", () => {
  const doc = yard();
  const before = budgets(doc);
  capView({
    doc,
    bottles: [],
    element: "Cu",
    scope: "field",
    asOf: AS_OF,
    stage: "Bloom",
    pending: [{ product: "Kocide 3000", route: "foliar", grams: 10 }],
  });
  const saved = applyOp(doc, {
    id: "caps",
    fieldId: doc.id,
    type: "field.meta",
    baseVersion: doc.version,
    patch: { caps: { Cu: { mode: "off" }, B: { mode: "own", ownGPerAc: 12 } } },
  });
  assert.equal(saved.ok, true);
  if (!saved.ok) return;
  assert.equal(saved.doc.caps?.Cu?.mode, "off");
  assert.equal(saved.doc.caps?.B?.ownGPerAc, 12);
  assert.deepEqual(budgets(saved.doc), before);
  const junk = normalizeDoc({ ...saved.doc, caps: { Cu: { mode: "nope" as "off" }, B: { mode: "own", ownGPerAc: -4 } } });
  assert.equal(junk.caps?.Cu, undefined);
  assert.deepEqual(junk.caps?.B, { mode: "own" });
  assert.equal(cleanCaps({ Cu: { mode: "default" } })?.Cu?.mode, "default");
  const cleared = applyOp(saved.doc, { id: "clear", fieldId: doc.id, type: "field.meta", baseVersion: saved.doc.version, patch: { caps: null } });
  assert.equal(cleared.ok, true);
  if (!cleared.ok) return;
  assert.equal(cleared.doc.caps, undefined);
  assert.deepEqual(budgets(cleared.doc), before);
});

test("foliar apply copy is grams per acre and soil copy keeps pounds", () => {
  const apply = readFileSync(new URL("../../components/apply/FoliarBudget.tsx", import.meta.url), "utf8");
  assert.match(apply, /formatPlanShown/);
  assert.match(apply, /formatScopeTotal/);
  assert.match(apply, /lb\/ac/);
  assert.match(apply, /formatGramAmount/);
  assert.match(apply, /g\/ac/);
  assert.doesNotMatch(apply, /Foliar · g\/ac/);
  assert.match(apply, /Budget/);
});
