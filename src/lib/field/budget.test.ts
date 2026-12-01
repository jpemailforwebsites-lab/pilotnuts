import assert from "node:assert/strict";
import test from "node:test";
import { BUDGET, budgetRow, formatBudget, mapBudgetGroups } from "./budget.ts";
import { GRAPE_RAIL, paceOf } from "./rail.ts";
import { blankField } from "./doc.ts";
import { cellAcres, cellIndex } from "./math.ts";
import { freshVarietal } from "./season.ts";
import { DEFAULT_DRIP } from "./types.ts";

test("expected is pace times cap, left is cap minus applied", () => {
  const acres = 1.82;
  const pace = 0.53;
  const row = budgetRow("foliar", pace, "N", acres);
  const cap = BUDGET.foliar.capsPerAcre.N * acres;
  assert.equal(row.applied, 0);
  assert.equal(row.cap, cap);
  assert.equal(row.expected, 0.53 * cap);
  assert.equal(row.left, cap - row.applied);
  assert.equal(row.inTank, null);
  const soil = budgetRow("soil", 0.79, "K", 2, 0);
  assert.equal(soil.expected, 0.79 * BUDGET.soil.capsPerAcre.K * 2);
  const zero = budgetRow("soil", 0.79, "K", 2, 0, 0);
  assert.equal(zero.cap, 0);
  assert.equal(zero.expected, 0);
  assert.equal(paceOf(GRAPE_RAIL, "Bloom", "N"), null);
  assert.equal(budgetRow("soil", null, "Fe", 2).expected, null);
  assert.equal(formatBudget(null), "–");
  assert.equal(BUDGET.foliar.unit, "g");
  assert.equal(BUDGET.soil.unit, "lb");
  assert.equal("stages" in BUDGET.foliar || "pace" in BUDGET.soil, false);
});

test("groups are varietal regions and saved valves, scaled by acres", () => {
  const doc = blankField({
    id: "f",
    name: "Block",
    rows: 2,
    vinesPerRow: 2,
    vineFt: 5,
    rowFt: 6,
    headlandFt: 0,
    lat: null,
    lon: null,
    weatherZip: null,
    now: "2026-01-01T00:00:00.000Z",
  });
  doc.acresOverride = 1.82;
  doc.varietals = [freshVarietal({ id: "cab", name: "Cabernet", color: "#6e7f99", berry: "red" })];
  doc.valves = [{
    id: "v1",
    name: "Valve 1",
    color: "#7d9a78",
    notes: "",
    deletedAt: null,
    settings: [{ emitters: DEFAULT_DRIP.emitters, gph: DEFAULT_DRIP.gph, from: "2026-01-01" }],
  }, {
    id: "gone",
    name: "Old",
    color: "#000",
    notes: "",
    deletedAt: "2026-01-02T00:00:00.000Z",
    settings: [],
  }];
  const live = cellIndex(2, 1, 1);
  const dead = cellIndex(2, 1, 2);
  doc.states[live] = "live";
  doc.states[dead] = "dead";
  doc.varietalIds[live] = "cab";
  doc.varietalIds[dead] = "cab";
  doc.valveIds[live] = "v1";
  doc.valveIds[dead] = "gone";
  const groups = mapBudgetGroups(doc);
  assert.deepEqual(groups.map((group) => group.name), ["Cabernet", "Valve 1"]);
  assert.equal(groups[0]?.kind, "varietal");
  assert.equal(groups[1]?.kind, "group");
  assert.equal(groups[0]?.vines, 2);
  assert.equal(groups[1]?.vines, 1);
  assert.ok(Math.abs((groups[0]?.acres ?? 0) - 1.82) < 1e-9);
  assert.ok(Math.abs((groups[1]?.acres ?? 0) - 0.91) < 1e-9);
});
