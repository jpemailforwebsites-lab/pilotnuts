import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { allRoutesText, boronWindowLeft, foliarNLeft, G_PER_LB, passFits, routeRoom, seasonOf, sharedApplied, sharedRow } from "./budget.ts";
import { reopenedByOp, routeOpenFor, setStage, stageOf } from "./budget-stage.ts";
import { blankField } from "./doc.ts";
import { applyOp } from "./ops.ts";
import { GRAPE_RAIL, paceOf, railIssue, reopenedWindows, routeOpen, windowStates, type RailLog, type RailPack } from "./rail.ts";
import { freshVarietal } from "./season.ts";
import type { FieldDoc, Op } from "./types.ts";

const D = "2026-05-01";
const NOW = "2026-05-01T15:00:00.000Z";

function step(doc: FieldDoc | null, op: Op): FieldDoc {
  const next = applyOp(doc, op);
  if (!next.ok) throw new Error(`${op.type}: ${next.reason}`);
  return next.doc;
}

function field(lat = 31.6): FieldDoc {
  const seed = blankField({
    id: "f", name: "North", rows: 2, vinesPerRow: 4, vineFt: 6, rowFt: 10, headlandFt: 12,
    lat, lon: -110.6, elevationFt: 4900, weatherZip: "85637", timezone: "America/Phoenix", property: "Home ranch", now: "2026-03-01T12:00:00.000Z",
  });
  let doc = step(null, { id: "create", fieldId: "f", type: "field.create", doc: seed, baseVersion: 0 });
  doc = step(doc, { id: "va", fieldId: "f", type: "varietal.create", baseVersion: 0, varietal: freshVarietal({ id: "rie", name: "Riesling", color: "#6e7f99" }), cells: [{ r: 1, v: 1, before: "" }, { r: 1, v: 2, before: "" }, { r: 1, v: 3, before: "" }] });
  doc = step(doc, { id: "vb", fieldId: "f", type: "varietal.create", baseVersion: 0, varietal: freshVarietal({ id: "pg", name: "Pinot Gris", color: "#7d9a78" }), cells: [{ r: 1, v: 4, before: "" }] });
  for (let i = 0; i < doc.states.length; i += 1) if (doc.states[i] !== "black") doc.states[i] = "live";
  return doc;
}

function pheno(doc: FieldDoc, kind: "budbreak" | "bloom" | "set" | "veraison" | "harvest", date: string, id = `${kind}-${date}`): FieldDoc {
  return step(doc, { id: `op-${id}`, fieldId: "f", type: "pheno.upsert", baseVersion: 0, entry: { id, varietalId: "rie", kind, date, note: "" } });
}

const open = (stage: string, logs: RailLog[] = [], date = D) => windowStates(GRAPE_RAIL, stage, logs, date);

test("B3 CAP1: soil X + foliar Y = Z of 60 lb N/ac, 453.6 g/lb, every route 1:1", () => {
  const row = sharedRow({ nutrient: "N", pace: paceOf(GRAPE_RAIL, "Set", "N"), annual: 50, acres: 1, soilLb: 20, foliarG: 10 * G_PER_LB });
  assert.equal(G_PER_LB, 453.6);
  assert.equal(row.applied, 30);
  assert.equal(row.cap, 60);
  assert.equal(row.left, 30);
  assert.equal(row.hold, false);
  assert.equal(allRoutesText(row, 1), "All routes this season: soil 20 + foliar 10 = 30 of 60 lb N/ac");
});

test("B3 HOLD at Left 0; Left never below 0; planned amounts are kept", () => {
  assert.equal(sharedRow({ nutrient: "N", pace: 1, annual: 60, acres: 1, soilLb: 50, foliarG: 10 * G_PER_LB }).hold, true);
  const over = sharedRow({ nutrient: "N", pace: 1, annual: 60, acres: 1, soilLb: 70, foliarG: 0 });
  assert.equal(over.left, 0);
  assert.equal(over.hold, true);
  assert.equal(sharedRow({ nutrient: "N", pace: 1, annual: 60, acres: 1, soilLb: 10, foliarG: 0, plannedLb: 50 }).hold, true);
  assert.equal(sharedRow({ nutrient: "N", pace: 1, annual: 60, acres: 1, soilLb: 0, foliarG: 0, capMul: 0 }).hold, true);
});

test("B3 C4: Expected = pace × min(E, C); Cap '-' gives pace × E; placeholder caps are gone", () => {
  assert.equal(sharedRow({ nutrient: "N", pace: 0.53, annual: 80, acres: 1, soilLb: 0, foliarG: 0 }).expected, 0.53 * 60);
  assert.equal(sharedRow({ nutrient: "N", pace: 0.53, annual: 40, acres: 1, soilLb: 0, foliarG: 0 }).expected, 0.53 * 40);
  const k = sharedRow({ nutrient: "K", pace: 0.79, annual: 100, acres: 2, soilLb: 30, foliarG: 0 });
  assert.equal(k.cap, null);
  assert.equal(k.left, null);
  assert.equal(k.hold, false);
  assert.equal(k.expected, 79);
  assert.equal(allRoutesText(k, 2), "All routes this season: soil 30 + foliar 0 = 30 lb K");
  assert.equal(sharedRow({ nutrient: "Fe", pace: null, annual: 5, acres: 1, soilLb: 0, foliarG: 0 }).expected, null);
  assert.equal(sharedRow({ nutrient: "N", pace: 1, annual: null, acres: 1, soilLb: 0, foliarG: 0 }).expected, null);
});

test("B3 C7a: Budbreak still opens zinc and soil potassium; nitrogen is not gated", () => {
  for (const n of ["N", "K", "Zn"]) assert.equal(paceOf(GRAPE_RAIL, "Budbreak", n), null);
  assert.equal(routeOpen(GRAPE_RAIL, "foliar", "Zn", "Budbreak", [], D), true);
  assert.equal(routeOpen(GRAPE_RAIL, "soil", "N", "Budbreak", [], D), true);
  assert.equal(routeOpen(GRAPE_RAIL, "soil", "K", "Budbreak", [], D), true);
  const n = sharedRow({ nutrient: "N", pace: 0, annual: 50, acres: 1, soilLb: 0, foliarG: 0 });
  assert.equal(routeRoom(n, true), 60);
});

test("B3 G-WIN: each window opens in its stage and hard-closes at the stage edge", () => {
  const cases: [string, string[]][] = [
    ["Dormant", []],
    ["Budbreak", ["W1", "W4"]],
    ["Bloom", ["W2", "W3"]],
    ["Set", []],
    ["Veraison", []],
    ["Post", ["W8"]],
  ];
  for (const [stage, ids] of cases) {
    const state = open(stage);
    assert.deepEqual(Object.keys(state).filter((id) => state[id]), ids, stage);
  }
  assert.equal(routeOpen(GRAPE_RAIL, "soil", "K", "Veraison", [], D), false);
  assert.equal(routeOpen(GRAPE_RAIL, "soil", "N", "Bloom", [], D), true);
});

test("B3 X1: logs close windows, never open them, and never move the stage", () => {
  assert.deepEqual(Object.entries(open("Budbreak", [{ kind: "bloom", date: "2026-04-20" }])).filter(([, v]) => v), []);
  const bloom = open("Bloom", [{ kind: "set", date: "2026-04-20" }]);
  assert.equal(bloom.W2, false);
  assert.equal(bloom.W3, false);
  assert.equal(routeOpen(GRAPE_RAIL, "soil", "K", "Set", [{ kind: "veraison", date: "2026-04-20" }], D), false);
  assert.equal(open("Budbreak", [{ kind: "bloom", date: "2026-05-02" }]).W1, true);
  assert.deepEqual(open("Bloom", [{ kind: "budbreak", date: "2026-03-20" }]), open("Bloom"));
  assert.equal(open("Budbreak", [{ kind: "harvest", date: "2026-03-20" }]).W4, false);
  let doc = field();
  doc = step(doc, setStage(doc, "rie", "Budbreak", D, NOW) as Op);
  doc = pheno(doc, "bloom", "2026-04-28");
  assert.equal(stageOf(doc, "rie"), "Budbreak");
  assert.equal(routeOpenFor(doc, "rie", "foliar", "Zn", D), false);
  assert.equal(routeOpenFor(doc, "pg", "soil", "N", D), true);
});

test("B3 G0 and G-OFF: a closed route gets 0 and never borrows; foliar is off in Post and Dormant except the B pass", () => {
  const n = sharedRow({ nutrient: "N", pace: 1, annual: 50, acres: 1, soilLb: 0, foliarG: 0 });
  assert.equal(routeRoom(n, routeOpen(GRAPE_RAIL, "foliar", "N", "Post", [], D)), 0);
  assert.equal(routeRoom(n, routeOpen(GRAPE_RAIL, "soil", "N", "Budbreak", [], D)), 60);
  for (const stage of ["Post", "Dormant"]) {
    for (const nutrient of ["N", "P", "K", "Zn", "Mn", "Cu"]) assert.equal(routeOpen(GRAPE_RAIL, "foliar", nutrient, stage, [], D), false, `${stage} ${nutrient}`);
  }
  assert.equal(routeOpen(GRAPE_RAIL, "foliar", "B", "Post", [], D), true);
  assert.equal(routeOpen(GRAPE_RAIL, "foliar", "B", "Dormant", [], D), false);
});

test("B3 Section 9a: a whole-field entry is split by acre share, not double counted; season-only", () => {
  let doc = field();
  doc = { ...doc, fertilizers: [
    { id: "w", date: "2026-04-01", product: "UAN", varietalId: "", nutrients: { N: 8 } } as FieldDoc["fertilizers"][number],
    { id: "r", date: "2026-04-02", product: "UAN", varietalId: "rie", nutrients: { N: 3 } } as FieldDoc["fertilizers"][number],
    { id: "old", date: "2025-04-02", product: "UAN", varietalId: "rie", nutrients: { N: 50 } } as FieldDoc["fertilizers"][number],
  ], sprays: [{ id: "s", date: "2026-04-03", varietalId: "", nutrients: { N: 453.6 } } as unknown as FieldDoc["sprays"][number]] };
  const rie = sharedApplied(doc, "rie", "N", 2026);
  const pg = sharedApplied(doc, "pg", "N", 2026);
  assert.ok(Math.abs(rie.soilLb - (8 * 0.75 + 3)) < 1e-9);
  assert.ok(Math.abs(pg.soilLb - 8 * 0.25) < 1e-9);
  assert.ok(Math.abs(rie.soilLb + pg.soilLb - 11) < 1e-9);
  assert.ok(Math.abs(rie.foliarG + pg.foliarG - 453.6) < 1e-9);
});

test("B3 G-SEASON: calendar year, and July 1 to June 30 south of the equator", () => {
  assert.equal(seasonOf("2026-01-15", 31.6), 2026);
  assert.equal(seasonOf("2026-12-31", 31.6), 2026);
  assert.equal(seasonOf("2026-06-30", -34), 2025);
  assert.equal(seasonOf("2026-07-01", -34), 2026);
  let doc = field();
  doc = step(doc, setStage(doc, "rie", "Budbreak", D, NOW) as Op);
  doc = pheno(doc, "bloom", "2025-05-01");
  assert.equal(routeOpenFor(doc, "rie", "foliar", "Zn", D), true);
});

test("B3 M4/M5: B Left is the smallest of season Left, the 366-day and the 730-day windows", () => {
  assert.equal(boronWindowLeft([], D, 1), 1);
  assert.equal(boronWindowLeft([{ date: "2026-01-10", lb: 0.6 }], D, 1), 0.4);
  assert.ok(Math.abs(boronWindowLeft([{ date: "2025-04-01", lb: 0.9 }, { date: "2026-03-01", lb: 0.5 }], D, 1) - 0.5) < 1e-9);
  assert.ok(Math.abs(boronWindowLeft([{ date: "2024-06-01", lb: 1 }, { date: "2025-06-01", lb: 0.8 }], D, 1) - 0.2) < 1e-9);
  assert.ok(Math.abs(boronWindowLeft([{ date: "2026-12-01", lb: 0.9 }], D, 1) - 0.1) < 1e-9);
  const b = sharedRow({ nutrient: "B", pace: 0.45, annual: 1, acres: 1, soilLb: 0, foliarG: 0.2 * G_PER_LB, windowLeft: 0.1 });
  assert.ok(Math.abs((b.left ?? NaN) - 0.1) < 1e-9);
  assert.equal(sharedRow({ nutrient: "B", pace: 0.45, annual: 1, acres: 1, soilLb: 0, foliarG: 0, windowLeft: 0 }).hold, true);
});

test("B3 M8 and M9: a pass fits Left exactly or is blocked, never trimmed; no foliar N without the clamp", () => {
  assert.equal(passFits(2.5, 2, 5, 5), true);
  assert.equal(passFits(2.5000001, 2, 5, 5), false);
  assert.equal(passFits(1, 1, 5, 0.5), false);
  const held = sharedRow({ nutrient: "N", pace: 1, annual: 60, acres: 1, soilLb: 60, foliarG: 0 });
  assert.equal(foliarNLeft(held, 1), 0);
  const open = sharedRow({ nutrient: "N", pace: 1, annual: 60, acres: 1, soilLb: 0, foliarG: 1 * G_PER_LB });
  assert.ok(Math.abs(foliarNLeft(open, 1) - 4) < 1e-9);
  assert.ok(Math.abs(foliarNLeft(open, 1, 25) - 9) < 1e-9);
});

test("B3 Gauge note 1: setting a stage back, or deleting or editing a log, names the reopened gates", () => {
  let doc = field();
  doc = step(doc, setStage(doc, "rie", "Budbreak", D, NOW) as Op);
  doc = pheno(doc, "bloom", "2026-04-28", "bl");
  const del: Op = { id: "d", fieldId: "f", type: "pheno.delete", baseVersion: 0, entryId: "bl" };
  assert.deepEqual(reopenedByOp(doc, del, D), ["Zinc spray before bloom", "Soil potassium from 3-4 leaves to bloom"]);
  const edit: Op = { id: "e", fieldId: "f", type: "pheno.upsert", baseVersion: 0, entry: { id: "bl", varietalId: "rie", kind: "bloom", date: "2026-05-20", note: "" } };
  assert.equal(reopenedByOp(doc, edit, D).length, 2);
  const add: Op = { id: "a", fieldId: "f", type: "pheno.upsert", baseVersion: 0, entry: { id: "st", varietalId: "rie", kind: "set", date: "2026-04-30", note: "" } };
  assert.deepEqual(reopenedByOp(doc, add, D), []);
  let staged = field();
  staged = step(staged, setStage(staged, "rie", "Bloom", D, NOW) as Op);
  assert.deepEqual(reopenedByOp(staged, setStage(staged, "rie", "Budbreak", D, "2026-05-01T16:00:00.000Z") as Op, D), ["Zinc spray before bloom", "Soil potassium from 3-4 leaves to bloom"]);
  assert.deepEqual(reopenedByOp(staged, setStage(staged, "rie", "Set", D, "2026-05-01T16:00:00.000Z") as Op, D), []);
  const app = readFileSync(new URL("../../components/field/field-app.tsx", import.meta.url), "utf8");
  assert.equal(app.includes("const names = !confirmed && doc ? reopenedByOp(doc, op, todayInZone(fieldZone(doc, book.settings))) : [];"), true);
  assert.equal(app.includes('title="Reopen these windows?"'), true);
});

test("B3 Gauge note 3: the Zn window W1 sits on hidden BBCH 53-57 and stays DESIGN", () => {
  const w1 = GRAPE_RAIL.windows?.find((win) => win.id === "W1");
  assert.deepEqual(w1?.hidden, { bbchFrom: 53, bbchTo: 57 });
  assert.equal(w1?.basis, "DESIGN");
});

test("B3 a non-grape pack with a different stage list gates and budgets on its own data", () => {
  const berry: RailPack = {
    id: "test-berry-gates",
    stages: [{ name: "Rest", bbchFrom: 0, bbchTo: 9 }, { name: "Leaf", bbchFrom: 10, bbchTo: 59 }, { name: "Flower", bbchFrom: 60, bbchTo: 69 }, { name: "Fruit", bbchFrom: 70, bbchTo: 89 }],
    aliases: {},
    pace: { N: [0, 0.5, 0.8, 1] },
    logOrder: ["leaf", "flower", "fruit"],
    windows: [{ id: "B1", label: "Early nitrogen", nutrient: "N", routes: ["soil"], role: "only", stages: ["Leaf"], closeLog: "flower", basis: "DESIGN" }],
    foliarOff: ["Rest"],
  };
  assert.equal(railIssue(berry), null);
  assert.equal(routeOpen(berry, "soil", "N", "Leaf", [], D), true);
  assert.equal(routeOpen(berry, "soil", "N", "Leaf", [{ kind: "fruit", date: "2026-04-01" }], D), false);
  assert.equal(routeOpen(berry, "foliar", "N", "Rest", [], D), false);
  assert.deepEqual(reopenedWindows(berry, { stage: "Flower", logs: [] }, { stage: "Leaf", logs: [] }, D), ["Early nitrogen"]);
  const row = sharedRow({ nutrient: "N", pace: paceOf(berry, "Flower", "N"), annual: 40, acres: 1, soilLb: 10, foliarG: 0 });
  assert.equal(row.expected, 0.8 * 40);
  assert.match(railIssue({ ...berry, windows: [{ ...berry.windows![0], stages: ["Bloom"] }] }) ?? "", /missing stage/);
});
