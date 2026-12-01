import assert from "node:assert/strict";
import test from "node:test";
import { blankField, activeVarietals } from "./doc.ts";
import { applyOp } from "./ops.ts";
import { saveReport, type LabReport } from "./plan-evidence.ts";
import { freshVarietal } from "./season.ts";
import { DISPLAY_STAGES } from "./phenology.ts";
import { foliarWindow } from "./foliar-windows.ts";
import {
  PLAN_NUTRIENTS,
  foliarBoronLb,
  paceBars,
  planFact,
  scopeSummary,
  seasonTable,
  stageLine,
  stripModel,
  type PlanLevel,
  type SeasonRow,
} from "./season-plan.ts";
import type { Nutrient } from "./budget.ts";
import { B_SPRAY_G_PER_AC, LB_GRAMS, capView, copperGrams } from "./caps.ts";
import { allocateSend } from "../stock/fefo.ts";
import { onHand, recordCounted, recordReceived, type Lot } from "../stock/ledger.ts";
import type { FieldDoc, Op } from "./types.ts";

const SEASON = new Set<Nutrient>(["N", "P", "K", "Mg"]);

function memory() {
  const store = new Map<string, string>();
  Object.defineProperty(globalThis, "localStorage", {
    value: {
      getItem: (key: string) => (store.has(key) ? store.get(key)! : null),
      setItem: (key: string, value: string) => { store.set(key, String(value)); },
      removeItem: (key: string) => { store.delete(key); },
      clear: () => { store.clear(); },
      key: (index: number) => [...store.keys()][index] ?? null,
      get length() { return store.size; },
    },
    configurable: true,
  });
}

function step(doc: FieldDoc | null, op: Op): FieldDoc {
  const next = applyOp(doc, op);
  if (!next.ok) throw new Error(`${op.type}: ${next.reason}`);
  return next.doc;
}

function row(nutrient: Nutrient, planned: number, applied: number, level: PlanLevel | null = null, from: "tissue" | "soil" | null = null): SeasonRow {
  const plan = planFact({ nutrient, crop: "wine", own: null, level, from, yieldTons: 3, yieldLabel: "3 t/ac" });
  const over = applied > planned + 1e-9 ? applied - planned : null;
  return {
    nutrient,
    uptakeLbPerAc: null,
    uptakeLb: null,
    plannedLb: planned,
    appliedLb: applied,
    leftLb: over ? 0 : Math.max(0, planned - applied),
    overLb: over,
    uncertain: false,
    additionNote: plan.basis,
    plan: { ...plan, level, from, lbPerAc: planned },
  };
}

test("foliar hatch follows the window, with and without a low petiole", () => {
  for (const nutrient of PLAN_NUTRIENTS) {
    for (const stage of DISPLAY_STAGES) {
      const win = foliarWindow(nutrient, stage, false);
      if (!win?.state) continue;
      const want = win.state === "Caution" || win.state === "Avoid";
      for (const low of [false, true]) {
        const model = stripModel(row(nutrient, 2, 0, low ? "Low" : null, low ? "tissue" : null), stage, "wine", "foliar");
        if (!model) {
          assert.ok(
            paceBars(nutrient) == null || (!low && !SEASON.has(nutrient)),
            `${nutrient} ${stage} should still draw a strip`,
          );
          continue;
        }
        assert.equal(model.hatch, want, `${nutrient} ${stage} ${win.state} low=${low}`);
      }
    }
  }
  assert.equal(stripModel(row("P", 1.8, 0), "Veraison", "wine", "foliar")?.hatch, false);
  assert.equal(stripModel(row("Mg", 0.6, 0), "Veraison", "wine", "foliar")?.hatch, false);
  assert.equal(stripModel(row("N", 10, 0), "Veraison", "wine", "foliar")?.hatch, true);
  assert.equal(stripModel(row("N", 10, 0), "Post", "wine", "foliar", false)?.hatch, false);
  assert.equal(stripModel(row("N", 10, 0), "Post", "wine", "foliar", true)?.hatch, true);
  assert.equal(foliarWindow("Cu", "Budbreak", false)?.state, null);
  assert.equal(stripModel(row("Cu", 1, 0, "Low", "tissue"), "Budbreak", "wine", "foliar")?.hatch, false);
  assert.equal(stripModel(row("P", 1.8, 0), "Veraison", "wine", "plan")?.hatch, false);
  assert.equal(stripModel(row("N", 10, 0), "Veraison", "wine", "soil")?.hatch, true);
  assert.equal(stripModel(row("K", 18, 0), "Dormant", "wine", "soil")?.hatch, true);
});

test("whole-field foliar boron is the sum of the varietals, plus open ground when the field petiole is low", () => {
  memory();
  const seed = blankField({
    id: "f5-1", name: "Block", rows: 2, vinesPerRow: 2, vineFt: 6, rowFt: 10, headlandFt: 0,
    lat: 33.4, lon: -112, weatherZip: "85001", now: "2028-05-20T12:00:00.000Z",
  });
  seed.acresOverride = 2;
  let doc = step(null, { id: "create", fieldId: "f5-1", type: "field.create", doc: seed, baseVersion: 0 });
  doc = step(doc, {
    id: "va", fieldId: "f5-1", type: "varietal.create", baseVersion: 0,
    varietal: freshVarietal({ id: "cab", name: "Cabernet", color: "#7a1f2b", use: "wine" }),
    cells: [{ r: 1, v: 1, before: "" }],
  });
  const low = (scopeId: string, id: string): LabReport => ({
    id, fieldId: "f5-1", scopeId, kind: "tissue", tissue: "petiole", timing: "bloom",
    date: "2028-05-01", lab: "Lab", method: "", depth: "", fileName: "", fileData: "",
    savedAt: "2028-05-01T00:00:00.000Z", results: [{ nutrient: "B", value: "10", unit: "ppm" }],
  });
  saveReport(low("cab", "cab-b"));
  doc.sprays = [{
    id: "spray-cab", date: "2028-05-21", time: "06:00", product: "Solubor", target: "Spray", phiDays: 0, reiHours: 0,
    varietalId: "cab", note: "", nutrients: { B: LB_GRAMS },
  }];
  const cab = foliarBoronLb(doc, "cab", 2028);
  assert.ok(Math.abs(cab - 1) < 0.01);
  const field = foliarBoronLb(doc, "field", 2028);
  assert.ok(Math.abs(field - cab) < 0.01, `whole field ${field} dropped the varietal spray`);
  const others = activeVarietals(doc).filter((item) => item.id !== "cab").reduce((sum, item) => sum + foliarBoronLb(doc, item.id, 2028), 0);
  assert.ok(field + 1e-9 >= cab + others);

  saveReport(low("field", "field-b"));
  doc.sprays = [{
    id: "spray-field", date: "2028-05-22", time: "06:00", product: "Solubor", target: "Spray", phiDays: 0, reiHours: 0,
    varietalId: "", note: "", nutrients: { B: LB_GRAMS }, sentAcres: scopeSummary(doc, "field").acres,
  }];
  const sum = activeVarietals(doc).reduce((total, item) => total + foliarBoronLb(doc, item.id, 2028), 0);
  const whole = foliarBoronLb(doc, "field", 2028);
  assert.ok(whole + 1e-9 >= sum);
  assert.ok(Math.abs(whole - 1) < 0.02);
  const planned = seasonTable(doc, "field", 2028).map((item) => item.plannedLb);
  doc.sprays = [];
  const plannedAfter = seasonTable(doc, "field", 2028).map((item) => item.plannedLb);
  assert.deepEqual(plannedAfter, planned);
});

test("a physical count caps the next send, and a short send draws nothing", () => {
  const lot: Lot = {
    id: "lot", productId: "kocide", lotNumber: "A", expiry: "2027-06-01", supplierId: null, locationId: null,
    costTotal: null, costPerUnit: null, receivedQty: 10, unit: "lb", receivedDate: "2026-01-01",
  };
  const received = recordReceived("kocide", 10, "lb", lot.id);
  const counted = recordCounted("kocide", 2, "lb", onHand([received], "kocide"));
  const book = [received, counted];
  assert.equal(onHand(book, "kocide"), 2);
  const draw = allocateSend("kocide", 5, "lb", "send-1", [lot], book);
  assert.equal(draw.short, 3);
  assert.equal(draw.movements.length, 0);
  assert.equal(onHand([...book, ...draw.movements], "kocide"), 2);
  const fits = allocateSend("kocide", 2, "lb", "send-2", [lot], book);
  assert.equal(fits.short, 0);
  assert.equal(fits.movements.length, 1);
  assert.equal(fits.movements[0]?.lotId, lot.id);
  assert.equal(onHand([...book, ...fits.movements], "kocide"), 0);
});

test("stored copper wins over a rounded container count", () => {
  const bottle = { id: "k", name: "Kocide 3000", form: "dry" as const, size: 5, unit: "lb", density: null, analysis: {}, mceCu: 30 };
  const fromContainers = 0.201 * 5 * 0.3 * LB_GRAMS;
  const stored = 146;
  assert.ok(Math.abs(fromContainers - stored) > 1);
  const row = { date: "2026-06-01", bottleId: "k", containers: 0.201, nutrients: { Cu: stored }, product: "Kocide 3000" };
  assert.equal(copperGrams(row, bottle, "foliar"), stored);
  assert.equal(copperGrams({ ...row, nutrients: { Cu: 0 } }, bottle, "foliar"), fromContainers);
  assert.equal(copperGrams({ ...row, nutrients: {} }, bottle, "foliar"), fromContainers);
});

test("whole-field cap preview divides by the field acres the send will write", () => {
  const doc = blankField({
    id: "f3-0", name: "Block", rows: 1, vinesPerRow: 4, vineFt: 6, rowFt: 10, headlandFt: 0,
    lat: 34, lon: -112, elevationFt: 1000, weatherZip: "89031", timezone: "America/Phoenix",
    property: "Ranch", now: "2021-06-01T12:00:00.000Z",
  });
  doc.acresOverride = 4;
  doc.varietals = [freshVarietal({ id: "sy", name: "Syrah", color: "#7a1f2b" })];
  doc.varietalIds = ["sy", "sy", "", ""];
  for (let i = 0; i < doc.states.length; i += 1) if (doc.states[i] !== "black") doc.states[i] = "live";
  const fieldAcres = scopeSummary(doc, "field").acres;
  const planted = scopeSummary(doc, "sy").acres;
  assert.ok(fieldAcres > planted);
  const grams = 301.6;
  const preview = capView({
    doc, bottles: [], element: "Cu", scope: "field", asOf: "2021-06-15", stage: "Set",
    pending: [{ product: "Kocide 3000", route: "foliar", grams }],
  });
  assert.ok(Math.abs(preview.pendingG - grams / fieldAcres) < 1e-6);
  assert.ok(preview.pendingG < grams / planted);
  doc.sprays = [{
    id: "sent", date: "2021-06-15", time: "06:00", product: "Kocide 3000", target: "Foliar", phiDays: 0, reiHours: 0,
    varietalId: "", note: "", nutrients: { Cu: grams }, sentAcres: fieldAcres,
  }];
  const recorded = capView({ doc, bottles: [], element: "Cu", scope: "field", asOf: "2021-06-15", stage: "Set", pending: [] });
  assert.ok(Math.abs(recorded.usedG - preview.pendingG) < 1e-6);
  const spray = capView({
    doc: { ...doc, sprays: [] }, bottles: [], element: "B", scope: "field", asOf: "2021-06-15", stage: "Set",
    pending: [{ product: "Solubor", route: "foliar", grams: B_SPRAY_G_PER_AC * fieldAcres }],
  });
  assert.equal(spray.level, "none");
  assert.equal(spray.sprayText, null);
  const one = capView({
    doc, bottles: [], element: "Cu", scope: "sy", asOf: "2021-06-15", stage: "Set",
    pending: [{ product: "Kocide 3000", route: "foliar", grams }],
  });
  assert.ok(Math.abs(one.pendingG - grams / planted) < 1e-6);
});

test("plan budgets are unchanged for every nutrient at every stage", () => {
  const doc = blankField({
    id: "f", name: "Block", rows: 2, vinesPerRow: 2, vineFt: 6, rowFt: 10, headlandFt: 0,
    lat: 34, lon: -112, elevationFt: 1000, weatherZip: "89031", timezone: "America/Phoenix",
    property: "Ranch", now: "2026-06-01T12:00:00.000Z",
  });
  doc.acresOverride = 4;
  // QF-6: P, K, and Mg plannedLb stay null without a saved yield. Counted as 0 here.
  const planned: Record<string, number> = { N: 40, P: 0, K: 0, Ca: 0, Mg: 0, S: 0, Zn: 0, B: 0, Mn: 0, Fe: 0, Cu: 0 };
  for (const item of seasonTable(doc, "field", 2026)) {
    assert.ok(Math.abs((item.plannedLb ?? 0) - planned[item.nutrient]!) < 1e-9, item.nutrient);
  }
  const memos: Record<string, string> = {
    "Dormant:N": "Leaves off · N would wash out",
    "Dormant:P": "Skip", // QF-6: no guessed yield, so P/K/Mg are not needed
    "Dormant:K": "Skip",
    "Dormant:Ca": "Skip",
    "Dormant:Mg": "Skip",
    "Dormant:S": "Skip",
    "Dormant:Zn": "Skip",
    "Dormant:B": "Skip",
    "Dormant:Mn": "Skip",
    "Dormant:Fe": "Skip",
    "Dormant:Cu": "Skip",
    "Budbreak:N": "Early · roots not active yet",
    "Budbreak:P": "Skip",
    "Budbreak:K": "Skip",
    "Budbreak:Ca": "Skip",
    "Budbreak:Mg": "Skip",
    "Budbreak:S": "Skip",
    "Budbreak:Zn": "Skip",
    "Budbreak:B": "Skip",
    "Budbreak:Mn": "Skip",
    "Budbreak:Fe": "Skip",
    "Budbreak:Cu": "Skip",
    "Shoot:N": "Needed · Good time",
    "Shoot:P": "Skip",
    "Shoot:K": "Skip · Spring fever, wait",
    "Shoot:Ca": "Skip",
    "Shoot:Mg": "Skip",
    "Shoot:S": "Skip",
    "Shoot:Zn": "Skip",
    "Shoot:B": "Skip",
    "Shoot:Mn": "Skip",
    "Shoot:Fe": "Skip",
    "Shoot:Cu": "Skip",
    "Bloom:N": "Needed · Good time",
    "Bloom:P": "Skip",
    "Bloom:K": "Skip",
    "Bloom:Ca": "Skip",
    "Bloom:Mg": "Skip",
    "Bloom:S": "Skip",
    "Bloom:Zn": "Skip",
    "Bloom:B": "Skip",
    "Bloom:Mn": "Skip",
    "Bloom:Fe": "Skip",
    "Bloom:Cu": "Skip",
    "Set:N": "Needed · Good time",
    "Set:P": "Skip",
    "Set:K": "Skip",
    "Set:Ca": "Skip",
    "Set:Mg": "Skip",
    "Set:S": "Skip",
    "Set:Zn": "Skip · Scout shot berries",
    "Set:B": "Skip · Scout shot berries",
    "Set:Mn": "Skip",
    "Set:Fe": "Skip",
    "Set:Cu": "Skip",
    "Lag:N": "Needed · Good time",
    "Lag:P": "Skip · Scout red basal leaves",
    "Lag:K": "Skip · Scout leaf edges",
    "Lag:Ca": "Skip",
    "Lag:Mg": "Skip · Scout basal leaves",
    "Lag:S": "Skip",
    "Lag:Zn": "Skip",
    "Lag:B": "Skip",
    "Lag:Mn": "Skip",
    "Lag:Fe": "Skip",
    "Lag:Cu": "Skip",
    "Veraison:N": "Late · ripening starts",
    "Veraison:P": "Skip",
    "Veraison:K": "Skip",
    "Veraison:Ca": "Skip",
    "Veraison:Mg": "Skip · Scout basal leaves",
    "Veraison:S": "Skip",
    "Veraison:Zn": "Skip",
    "Veraison:B": "Skip",
    "Veraison:Mn": "Skip",
    "Veraison:Fe": "Skip",
    "Veraison:Cu": "Skip",
    "Harvest:N": "Late · wait for after harvest",
    "Harvest:P": "Skip",
    "Harvest:K": "Skip · Map weak K spots",
    "Harvest:Ca": "Skip",
    "Harvest:Mg": "Skip · Map, don't treat",
    "Harvest:S": "Skip",
    "Harvest:Zn": "Skip",
    "Harvest:B": "Skip",
    "Harvest:Mn": "Skip",
    "Harvest:Fe": "Skip",
    "Harvest:Cu": "Skip",
    "Post:N": "Needed · Good time · while leaves are green",
    "Post:P": "Skip",
    "Post:K": "Skip",
    "Post:Ca": "Skip",
    "Post:Mg": "Skip",
    "Post:S": "Skip",
    "Post:Zn": "Skip",
    "Post:B": "Skip",
    "Post:Mn": "Skip",
    "Post:Fe": "Skip",
    "Post:Cu": "Skip",
  };
  for (const stage of DISPLAY_STAGES) {
    for (const nutrient of PLAN_NUTRIENTS) {
      const key = `${stage}:${nutrient}`;
      assert.equal(stageLine(doc, "field", 2026, stage, nutrient)?.memo ?? null, memos[key], key);
    }
  }
});
