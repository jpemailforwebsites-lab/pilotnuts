import assert from "node:assert/strict";
import test from "node:test";
import { advanceRun, beginRun, boardRows, conditioningPlan, finishRun, promoteRuns, textureFromLayers } from "./soil-unit.ts";
import type { SoilBook } from "./soil-status.ts";
import { CDFA_REMOVAL_LB_PER_TON, GRAPE_PACK, WINEWA_REMOVAL_KG_PER_T, grapePack, regionForZip, removalForLocal, type CropPack } from "./crop-pack.ts";
import { CROP_PACK_RULES_JSON_COUNT, CONDITIONING_RULES, textureClass } from "./conditioning.ts";

const now = "2026-11-01T12:00:00.000Z";

function empty(): SoilBook {
  return { readings: [], tests: [], notes: [], dismissed: [], labs: [], runs: [], results: [] };
}

const open = {
  crop: "Cabernet",
  texture: { name: "Clay loam", source: "jar" as const, date: "2026-11-01" },
  fizzPositive: null as boolean | null,
  ph: null as number | null,
  ec: null as number | null,
  slake: null as number | null,
  infiltrationMin: null as number | null,
  sodic: null as boolean | null,
  lowNutrients: [] as ("N" | "P" | "K" | "Fe")[],
};

/** Fixture only. These cutoffs are not the grape pack. */
function filled(): CropPack {
  return {
    ...GRAPE_PACK,
    pH: { min: 6, max: 7.5 },
    ec: { max: 2 },
    sar: { sodic_min: 13 },
    esp: { sodic_min: 15 },
    om: { min: 1 },
    cec: { min: 10 },
    tissue: { min: { ...GRAPE_PACK.tissue.min, Fe: 40, Zn: 20, Mn: 25 } },
  };
}

test("conditioning stays locked without a crop or a texture", () => {
  const noCrop = conditioningPlan({ ...open, crop: "  ", texture: null });
  assert.equal(noCrop.locked, true);
  if (!noCrop.locked) return;
  assert.deepEqual(noCrop.missing, ["crop", "texture"]);
  const noTexture = conditioningPlan({ ...open, texture: null });
  assert.equal(noTexture.locked, true);
});

test("a jar texture unlocks conditioning and does not invent a nutrient", () => {
  const plan = conditioningPlan(open);
  assert.equal(plan.locked, false);
  if (plan.locked) return;
  assert.deepEqual(plan.broadcast, []);
  assert.deepEqual(plan.fertigation, []);
});

test("grape pack null refs do not throw or emit lime, gypsum, or sulfur", () => {
  const plan = conditioningPlan({
    ...open,
    ph: 5,
    fizzPositive: true,
    sodic: true,
    ec: 9,
    sar: 40,
    lowNutrients: ["P"],
  });
  assert.equal(plan.locked, false);
  if (plan.locked) return;
  assert.equal(plan.broadcast.some((item) => item.id === "lime" || item.id === "gypsum" || item.id === "sulfur"), false);
  assert.equal(plan.salty, false);
  assert.deepEqual(plan.fertigation, ["P"]);
  assert.equal(plan.broadcast.every((item) => !item.name.includes("%")), true);
});

test("clay loam maps to clay, and a clay class can take compost", () => {
  assert.equal(textureClass("Clay loam"), "clay");
  assert.equal(textureClass("Clay"), "clay");
  const loam = conditioningPlan({ ...open, texture: { name: "Loam", source: "jar", date: "2026-11-01" }, sodic: false }, filled());
  assert.equal(loam.locked, false);
  if (!loam.locked) assert.equal(loam.broadcast.some((item) => item.id === "compost"), false);
  const clayLoam = conditioningPlan({ ...open, sodic: false }, filled());
  assert.equal(clayLoam.locked, false);
  if (!clayLoam.locked) assert.deepEqual(clayLoam.broadcast.map((item) => item.id), ["compost"]);
  const clay = conditioningPlan({ ...open, texture: { name: "Clay", source: "jar", date: "2026-11-01" }, sodic: false }, filled());
  assert.equal(clay.locked, false);
  if (!clay.locked) assert.deepEqual(clay.broadcast.map((item) => item.id), ["compost"]);
});

test("fizz blocks lime and gypsum needs a lab sodic plus a filled cutoff", () => {
  const pack = filled();
  const calcareous = conditioningPlan({
    ...open,
    texture: { name: "Clay", source: "jar", date: "2026-11-01" },
    ph: 5,
    fizzPositive: true,
    sodic: false,
  }, pack);
  assert.equal(calcareous.locked, false);
  if (!calcareous.locked) {
    assert.equal(calcareous.broadcast.some((item) => item.id === "lime"), false);
    assert.equal(calcareous.broadcast[0]?.id, "compost");
  }
  const lime = conditioningPlan({ ...open, ph: 5, fizzPositive: false, calcareous: false }, pack);
  assert.equal(lime.locked, false);
  if (!lime.locked) assert.deepEqual(lime.broadcast.map((item) => item.id), ["lime"]);
  const unsodic = conditioningPlan({ ...open, sodic: false, sar: 20, ph: 8 }, pack);
  assert.equal(unsodic.locked, false);
  if (!unsodic.locked) assert.equal(unsodic.broadcast.some((item) => item.id === "gypsum"), false);
  const flaggedOnly = conditioningPlan({ ...open, sodic: true, sar: 10 }, pack);
  assert.equal(flaggedOnly.locked, false);
  if (!flaggedOnly.locked) assert.equal(flaggedOnly.broadcast.some((item) => item.id === "gypsum"), false);
  const sodic = conditioningPlan({ ...open, sodic: true, sar: 13 }, pack);
  assert.equal(sodic.locked, false);
  if (!sodic.locked) assert.deepEqual(sodic.broadcast.map((item) => item.id), ["gypsum"]);
});

test("sulfur needs high pH, no fizz, and not calcareous", () => {
  const pack = filled();
  const sulfur = conditioningPlan({ ...open, ph: 8, fizzPositive: false, calcareous: false }, pack);
  assert.equal(sulfur.locked, false);
  if (!sulfur.locked) {
    assert.deepEqual(sulfur.broadcast.map((item) => item.id), ["sulfur"]);
    assert.equal(/\d/.test(sulfur.broadcast[0]?.because ?? ""), false);
  }
  const chalk = conditioningPlan({ ...open, ph: 8, fizzPositive: false, calcareous: true }, pack);
  assert.equal(chalk.locked, false);
  if (!chalk.locked) assert.equal(chalk.broadcast.some((item) => item.id === "sulfur" || item.id === "lime"), false);
  const fizz = conditioningPlan({ ...open, ph: 8, fizzPositive: true, calcareous: false }, pack);
  assert.equal(fizz.locked, false);
  if (!fizz.locked) assert.equal(fizz.broadcast.some((item) => item.id === "sulfur"), false);
});

test("broadcast stays at two and fertigation is only the nutrient", () => {
  const pack = filled();
  const plan = conditioningPlan({
    ...open,
    texture: { name: "Sand", source: "jar", date: "2026-11-01" },
    om: 0.2,
    cec: 4,
    lowNutrients: ["P", "Fe"],
  }, pack);
  assert.equal(plan.locked, false);
  if (plan.locked) return;
  assert.equal(plan.broadcast.length, 2);
  assert.deepEqual(plan.broadcast.map((item) => item.id), ["compost", "cover"]);
  assert.deepEqual(plan.fertigation, ["P"]);
  assert.equal(plan.broadcast.every((item) => item.rate === "from source" && !item.name.includes("%")), true);
  assert.equal(plan.broadcast.some((item) => item.id === "mulch"), false);
});

test("high EC names a cover, not a product, and only when the pack has a max", () => {
  const plan = conditioningPlan({ ...open, texture: { name: "Loam", source: "jar", date: "2026-11-01" }, ec: 2, sodic: false, lowNutrients: ["K"] }, filled());
  assert.equal(plan.locked, false);
  if (plan.locked) return;
  assert.equal(plan.salty, true);
  assert.deepEqual(plan.broadcast.map((item) => item.id), ["cover"]);
  assert.equal(plan.broadcast.some((item) => item.id === "gypsum"), false);
  assert.deepEqual(plan.fertigation, ["K"]);
});

test("the rules file is intact and sulfur is appended beside it", () => {
  assert.equal(CROP_PACK_RULES_JSON_COUNT, 16);
  assert.equal(CONDITIONING_RULES.length, 17);
  assert.equal(CONDITIONING_RULES.some((rule) => rule.id === "COND-ALKALINE-SULFUR"), true);
  assert.equal(CONDITIONING_RULES.some((rule) => rule.id === "COND-ALKALINE-SKIP-LIME"), true);
  assert.equal(GRAPE_PACK.biochar_allowed, false);
  assert.equal(GRAPE_PACK.system, "perennial_established");
  assert.equal(GRAPE_PACK.pH.min, null);
  assert.equal(GRAPE_PACK.cap.multiplier_of_max.VL, null);
  assert.equal(GRAPE_PACK.cap.multiplier_of_max.VH, null);
  assert.equal(regionForZip("85001"), "CA");
  assert.equal(regionForZip(""), "CA");
  assert.equal(grapePack("85001").theory.active, "CA");
  assert.equal(Object.keys(GRAPE_PACK.theory.regions).length, 6);
  assert.equal(CDFA_REMOVAL_LB_PER_TON.N.value, 2.9);
  assert.deepEqual([CDFA_REMOVAL_LB_PER_TON.N.min, CDFA_REMOVAL_LB_PER_TON.N.max], [1.8, 4.1]);
  assert.equal(CDFA_REMOVAL_LB_PER_TON.P.value, 0.56);
  assert.equal(CDFA_REMOVAL_LB_PER_TON.K.value, 4.9);
  assert.equal(CDFA_REMOVAL_LB_PER_TON.K.min, 3.2);
  assert.equal(WINEWA_REMOVAL_KG_PER_T.unit, "kg/t");
  assert.equal(WINEWA_REMOVAL_KG_PER_T.N.value, 1.5);
  assert.equal(WINEWA_REMOVAL_KG_PER_T.Mg.value, 0.1);
  assert.equal(removalForLocal("lb/ton").unit, "lb/ton");
  assert.equal(removalForLocal("kg/t").K.value, 3.1);
  assert.equal(GRAPE_PACK.cap.hooks.embrapa_preplant.p_kg_p2o5_ha.VL, 200);
  assert.equal(GRAPE_PACK.cap.hooks.embrapa_preplant.p_kg_p2o5_ha.L, null);
  assert.equal(GRAPE_PACK.cap.hooks.embrapa_preplant.p_kg_p2o5_ha.H, 0);
  assert.equal(GRAPE_PACK.cap.hooks.embrapa_preplant.k.VL, 120);
  assert.equal(GRAPE_PACK.cap.hooks.embrapa_preplant.k.VH, 0);
  assert.equal(GRAPE_PACK.cap.hooks.embrapa_preplant.k.H, null);
  assert.equal(GRAPE_PACK.cap.hooks.cdfa_n_vigor.drip[1][0], 10);
  assert.equal(GRAPE_PACK.cap.hooks.cdfa_n_vigor.furrow[2][1], 60);
  assert.equal(GRAPE_PACK.cap.hooks.embrapa_tissue.wine_n_max.value, 15);
  assert.equal(GRAPE_PACK.cap.hooks.embrapa_tissue.rows, null);
  assert.equal(GRAPE_PACK.gaps.foliar_micro_rates, null);
  assert.equal(GRAPE_PACK.gaps.decay_curve, null);
});

test("a short tissue iron is fertigation and does not take a broadcast slot", () => {
  const plan = conditioningPlan({
    ...open,
    ph: 8,
    fizzPositive: false,
    calcareous: false,
    tissue: { Fe: 10 },
  }, filled());
  assert.equal(plan.locked, false);
  if (plan.locked) return;
  assert.deepEqual(plan.broadcast.map((item) => item.id), ["sulfur"]);
  assert.deepEqual(plan.fertigation, ["Fe"]);
});

test("jar layers use the USDA texture names", () => {
  assert.equal(textureFromLayers(10, 20, 70), "Clay");
  assert.equal(textureFromLayers(80, 10, 10), "Sandy loam");
  assert.equal(textureFromLayers(20, 60, 20), "Silt loam");
});

test("settle waits, then the read step needs attention", () => {
  const book = empty();
  const run = beginRun(book, "f", "", "jar", now);
  assert.equal(boardRows(book, "f").find((row) => row.test === "jar")?.status, "attention");
  advanceRun(book, run.id, now);
  assert.equal(run.status, "waiting");
  assert.ok(run.settleUntil);
  const waiting = boardRows(book, "f").find((row) => row.test === "jar");
  assert.equal(waiting?.status, "waiting");
  run.settleUntil = "2026-11-01T12:00:00.000Z";
  assert.equal(promoteRuns(book, "2026-11-01T12:01:00.000Z"), true);
  assert.equal(run.status, "attention");
  assert.equal(run.step, 2);
});

test("a finished jar saves texture and method and does not write a nutrient", () => {
  const book = empty();
  book.readings.push({
    id: "p",
    fieldId: "f",
    zoneId: "",
    side: "soil",
    element: "P",
    value: 28,
    method: "Lab",
    date: "2026-03-01",
    status: "locked",
    test: "lab",
  });
  const run = beginRun(book, "f", "zone-1", "jar", now);
  advanceRun(book, run.id, now);
  run.step = 2;
  run.status = "attention";
  const error = finishRun(book, run.id, "2026-11-01", { sand: 20, silt: 30, clay: 50 });
  assert.equal(error, null);
  assert.equal(book.runs?.length, 0);
  assert.equal(book.results?.length, 1);
  assert.equal(book.results?.[0]?.texture, "Clay");
  assert.equal(book.results?.[0]?.method, "Jar");
  assert.equal(book.results?.[0]?.zoneId, "zone-1");
  assert.equal(book.readings.length, 1);
  assert.equal(boardRows(book, "f").some((row) => row.test === "jar"), false);
});

test("home lists a card only for a test that was started", () => {
  assert.equal(boardRows(empty(), "f").length, 0);
  const book = empty();
  const run = beginRun(book, "f", "zone-1", "slake", now);
  const rows = boardRows(book, "f");
  assert.equal(rows.length, 1);
  assert.equal(rows[0]?.name, "Slake");
  assert.equal(rows[0]?.zoneId, "zone-1");
  assert.equal(rows[0]?.runId, run.id);
  beginRun(book, "f", "zone-1", "slake", now);
  assert.equal(boardRows(book, "f").length, 1);
});
