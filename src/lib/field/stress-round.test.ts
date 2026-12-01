import assert from "node:assert/strict";
import test from "node:test";
import { seasonOf, sendSeason } from "./budget.ts";
import {
  blockPlanStage,
  blockTimingStage,
  growAnswerLine,
  growthOpen,
  ozNPerVine,
  ozVineText,
  plantedLabel,
  stampPlanted,
  withAge,
  withGrowth,
  withOz,
} from "./baby-block.ts";
import { blankField, inheritProperty, normalizeDoc } from "./doc.ts";
import { appliedRead } from "./nutrient-ledger.ts";
import { applyOp } from "./ops.ts";
import { dataSeasonYears, planSeasonYears, stageScopeLabel } from "./phenology.ts";
import { freshVarietal, normalizeVarietal } from "./season.ts";
import { buildApplicationRecords, shownMet } from "./season-plan.ts";
import type { FieldDoc } from "./types.ts";

function grid(): FieldDoc {
  return blankField({
    id: "f",
    name: "Stress",
    rows: 2,
    vinesPerRow: 4,
    vineFt: 6,
    rowFt: 8,
    headlandFt: 0,
    lat: 34,
    lon: -112,
    weatherZip: null,
    property: "Ranch",
    now: "2026-11-12T00:00:00.000Z",
  });
}

test("a send keeps the plan season, and an unstamped send stays on its calendar year", () => {
  assert.equal(sendSeason({ date: "2026-11-12", planSeason: 2027 }, 34), 2027);
  assert.equal(sendSeason({ date: "2026-11-12" }, 34), seasonOf("2026-11-12", 34));
  assert.equal(sendSeason({ date: "2026-11-12", planSeason: 12 }, 34), 2026);
  let doc = grid();
  const varietal = freshVarietal({ id: "cab", name: "Cab Old", color: "#7d9a78" });
  const made = applyOp(doc, {
    id: "v",
    fieldId: doc.id,
    type: "varietal.create",
    baseVersion: 0,
    varietal,
    cells: [{ r: 1, v: 1, before: "" }, { r: 1, v: 2, before: "" }, { r: 1, v: 3, before: "" }, { r: 1, v: 4, before: "" }],
  });
  assert.equal(made.ok, true);
  if (!made.ok) return;
  doc = made.doc;
  for (let i = 0; i < doc.states.length; i += 1) if (doc.states[i] !== "black") doc.states[i] = "live";
  const built = buildApplicationRecords({
    eventId: "send-2027",
    doc,
    route: "soil",
    date: "2026-11-12",
    varietalIds: ["cab"],
    planSeason: 2027,
    planStages: { cab: "Grow" },
    lines: [{
      id: "cn",
      productId: "cn",
      product: "Calcium nitrate",
      nutrients: { N: 0.2 },
      containers: 1,
      quantity: 1,
      reiHours: 0,
      phiDays: 0,
    }],
  });
  assert.equal(built.ok, true);
  if (!built.ok) return;
  assert.equal(built.fertilizers[0]?.planSeason, 2027);
  assert.equal(built.fertilizers[0]?.planStages?.cab, "Grow");
  const saved = applyOp(doc, { id: "fert", fieldId: doc.id, type: "fert.upsert", baseVersion: doc.version, entry: built.fertilizers[0]! });
  assert.equal(saved.ok, true);
  if (!saved.ok) return;
  doc = saved.doc;
  assert.equal(doc.fertilizers[0]?.planSeason, 2027);
  assert.ok(appliedRead(doc, "soil", "cab", "N", 2027).amount > 0);
  assert.equal(appliedRead(doc, "soil", "cab", "N", 2026).amount, 0);
  const older = applyOp(doc, {
    id: "old",
    fieldId: doc.id,
    type: "fert.upsert",
    baseVersion: doc.version,
    entry: {
      id: "old-send",
      date: "2026-06-01",
      product: "Compost",
      lbNPerAcre: 1,
      varietalId: "cab",
      note: "",
      nutrients: { N: 0.05 },
    },
  });
  assert.equal(older.ok, true);
  if (!older.ok) return;
  assert.equal(older.doc.fertilizers.find((row) => row.id === "old-send")?.planSeason, undefined);
  assert.ok(appliedRead(older.doc, "soil", "cab", "N", 2026).amount > 0);
  assert.equal(appliedRead(older.doc, "soil", "field", "N", 2026).amount > 0 || appliedRead(older.doc, "soil", "cab", "N", 2026).amount > 0, true);
});

test("a saved Grow check keeps the answers, the choice, and the line", () => {
  let varietal = withAge(freshVarietal({ id: "pinot", name: "Pinot", color: "#c4a574" }), "baby1", 2026);
  varietal = withGrowth(varietal, 2026, { clustersDropped: true, green: "n", internodes: "y", wire: "y", choice: "keep" });
  varietal = withOz(varietal, 2026, 0.5);
  const loaded = normalizeVarietal(varietal);
  const kept = loaded?.growthCheck?.["2026"];
  assert.equal(kept?.choice, "keep");
  assert.equal(kept?.green, "n");
  assert.equal(kept?.clustersDropped, true);
  assert.equal(growAnswerLine(kept, 0.5), "Grow check · answered · kept 0.5 oz");
  varietal = withGrowth(varietal, 2027, { clustersDropped: false, green: "n", internodes: "n", wire: "y", choice: "raise" });
  varietal = withOz(varietal, 2027, 1.5);
  const raised = normalizeVarietal(varietal)?.growthCheck?.["2027"];
  assert.equal(growAnswerLine(raised, 1.5), "Grow check · answered · raised to 1.5 oz");
  const yes = { clustersDropped: false, green: "y" as const, internodes: "y" as const, wire: "y" as const };
  assert.equal(growAnswerLine(yes, 0.5), "Grow check · answered");
  assert.equal(growAnswerLine({ clustersDropped: false, green: null, internodes: "y", wire: "y" }, 0.5), null);
  assert.equal(growthOpen(undefined), true);
});

test("over-plan is not Met, and a left that prints as 0 still is", () => {
  assert.equal(shownMet(10, 0, "N"), true);
  assert.equal(shownMet(10, 1e-8, "N"), true);
  assert.equal(shownMet(10, 0, "N", 12), false);
  assert.equal(shownMet(0, 0, "N", 4), false);
});

test("a baby mix line keeps a real ounce under 1", () => {
  assert.equal(ozVineText(ozNPerVine(1, 15.5, 40)), "0.06");
  assert.equal(ozVineText(ozNPerVine(5, 15.5, 40)), "0.31");
  assert.equal(ozVineText(0), "0");
  assert.equal(ozVineText(1), "1");
  assert.equal(ozVineText(1.04), "1");
  assert.notEqual(ozVineText(0.062), "0");
});

test("a young vine keeps its planted day, and a hand Live clears it", () => {
  const doc = grid();
  stampPlanted(doc, [{ r: 1, v: 1, state: "baby" }], 2026);
  assert.equal(doc.plantedDate, undefined);
  assert.equal(doc.plantedSeason?.["0"], 2026);
  stampPlanted(doc, [{ r: 1, v: 1, state: "baby", plantedOn: "2026-11-12" }], 2027);
  assert.equal(doc.plantedDate?.["0"], "2026-11-12");
  assert.equal(doc.plantedSeason?.["0"], seasonOf("2026-11-12", doc.lat));
  assert.equal(plantedLabel("2026-11-12"), "Nov 12, 2026");
  doc.states[0] = "live";
  stampPlanted(doc, [{ r: 1, v: 1, state: "live", keepPlanted: true }], 2027);
  assert.equal(doc.plantedDate?.["0"], "2026-11-12");
  assert.equal(doc.states[0], "live");
  stampPlanted(doc, [{ r: 1, v: 1, state: "live", plantedOn: "2025-03-02", keepPlanted: true }], 2027);
  assert.equal(doc.states[0], "live");
  assert.equal(doc.plantedDate?.["0"], "2025-03-02");
  assert.equal(doc.plantedSeason?.["0"], 2025);
  const painted = applyOp(doc, {
    id: "hand",
    fieldId: doc.id,
    type: "paint",
    baseVersion: 0,
    season: 2026,
    cells: [{ r: 1, v: 1, state: "live", before: "live" }],
  });
  assert.equal(painted.ok, true);
  if (!painted.ok) return;
  assert.equal(painted.doc.plantedDate, undefined);
  assert.equal(painted.doc.plantedSeason, undefined);
  const young = applyOp(painted.doc, {
    id: "young",
    fieldId: doc.id,
    type: "paint",
    baseVersion: 0,
    season: 2028,
    cells: [{ r: 1, v: 2, state: "baby", before: "vacant", plantedOn: "2026-11-12" }],
  });
  assert.equal(young.ok, true);
  if (!young.ok) return;
  assert.equal(young.doc.states[1], "baby");
  assert.equal(young.doc.plantedDate?.["1"], "2026-11-12");
  assert.equal(normalizeDoc(young.doc).plantedDate?.["1"], "2026-11-12");
});

test("sample property does not copy onto a new field", () => {
  assert.equal(inheritProperty("Sample data"), "");
  assert.equal(inheritProperty("Home ranch"), "Home ranch");
  assert.equal(inheritProperty(undefined), "");
  assert.equal(inheritProperty(""), "");
  const doc = blankField({
    id: "n",
    name: "New",
    rows: 1,
    vinesPerRow: 1,
    vineFt: 6,
    rowFt: 8,
    headlandFt: 0,
    lat: 34,
    lon: -112,
    weatherZip: null,
    property: inheritProperty("Sample data"),
    now: "2026-11-12T00:00:00.000Z",
  });
  assert.equal(doc.property, "");
  assert.notEqual(doc.property, "Sample data");
});

test("season lists are newest first, and a stage check names the block", () => {
  assert.deepEqual(planSeasonYears(2026), [2027, 2026, 2025]);
  assert.deepEqual(planSeasonYears(2026, 2028), [2028, 2027, 2026, 2025]);
  assert.deepEqual(dataSeasonYears(2026, [2024, 2028]), [2028, 2027, 2026, 2025, 2024]);
  assert.equal(stageScopeLabel("Cab Old"), "Cab Old");
  assert.equal(stageScopeLabel("  "), "Whole field");
  assert.equal(stageScopeLabel(null), "Whole field");
  const baby = withAge(freshVarietal({ id: "pinot", name: "Pinot", color: "#c4a574" }), "baby1", 2027);
  baby.blockStage = { season: 2027, stage: "Grow", setAt: "2026-11-12T00:00:00.000Z" };
  assert.equal(blockPlanStage(baby, 2027, "Dormant"), "Grow");
  assert.equal(blockTimingStage(baby, 2027, "Dormant"), "Shoot");
});
