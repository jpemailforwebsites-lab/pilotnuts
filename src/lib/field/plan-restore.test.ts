// RESTORE-LIVE-PARITY tests for the Plan tab engine, phenology display rail and weather stores.
// Fixture-only: no network (fetch is injected), no server, no live data.
import test from "node:test";
import assert from "node:assert/strict";
import { confidenceOf, laterReserve, markLabel, nextStep, planBudget, planWater, poundsFromAnalysis, stageShares, type PlanInputs } from "./plan-budget.ts";
import { advanceFrom, earliestStage, lookAt, nowFor, pacedView, railStageFor } from "./phenology.ts";
import { checkRain, normalizeWxModule, trustedRain, waterRunLine } from "./wx-module.ts";
import { fetchForecast, forecastUrl, wxHash, wxPageFromHash } from "./wx-forecast.ts";

const base: PlanInputs = {
  crop: "grape", texture: "Clay loam", acres: 1.82, yieldTPerAc: null, vigor: null, petioleNo3: null, tissue: {}, soil: {},
  hasSoilTest: true, ece: null, rdiPct: null, mad: null, shadePct: null, etoWeekIn: null, rootFt: null, emittersPerAc: null, gph: null, rainIn: 0, stage: "Bloom",
};

test("plan: cold-start N cap is retired at 0", () => {
  const plan = planBudget(base);
  const n = plan.rows.find((r) => r.element === "N")!;
  assert.equal(n.cap, 0);
  assert.equal(n.defaulted, true);
  assert.equal(markLabel(n.mark, false, false), "Soil says");
  assert.equal(plan.confidence, "Basic");
  assert.equal(plan.next.label, "Add last harvest weight");
});

test("plan: without a rail pace table the Bloom view keeps the season cap", () => {
  const cap = planBudget(base).rows.find((r) => r.element === "N")!.cap!;
  const view = pacedView({ applied: 0, seasonCap: cap, seasonExpected: cap, seasonLeft: cap, now: "Bloom", looking: null, nutrient: "N", renderedStage: "Dormant" });
  assert.equal(view.cap, cap);
});

test("plan: stage shares are empty until a pace table is drawn", () => {
  assert.deepEqual(stageShares("N").map((s) => s.pct), [0, 0, 0, 0, 0, 0]);
});

test("plan: B and Cu without data stay no data, not zero", () => {
  const rows = planBudget(base).rows;
  for (const el of ["B", "Cu"]) {
    const row = rows.find((r) => r.element === el)!;
    assert.equal(row.cap, null);
    assert.equal(row.category, "no_data");
  }
});

test("plan: Excess soil and high petiole cut the cap to 0", () => {
  const plan = planBudget({ ...base, soil: { K: "Excess" }, petioleNo3: 2500 });
  assert.equal(plan.rows.find((r) => r.element === "K")!.cap, 0);
  assert.equal(plan.rows.find((r) => r.element === "N")!.cap, 0);
});

test("plan: no varietal gates every cap", () => {
  const plan = planBudget({ ...base, crop: null });
  assert.equal(plan.gated, true);
  assert.ok(plan.rows.every((r) => r.cap === null));
  assert.equal(plan.water, null);
});

test("plan: confidence ladder and next step", () => {
  assert.equal(confidenceOf({ ...base, hasSoilTest: false }).level, "Starter");
  assert.equal(nextStep({ ...base, hasSoilTest: false }).opens, "test");
  assert.equal(nextStep({ ...base, texture: null }).opens, "texture");
  assert.equal(nextStep({ ...base, vigor: "medium" }).label, "Bloom is on. A bloom petiole is a diagnostic, not a rate.");
  assert.equal(confidenceOf({ ...base, vigor: "medium", petioleNo3: 900 }).level, "Dialed");
});

test("plan: later reserve sums later stages; unknown stage reserves nothing", () => {
  assert.equal(Math.round(laterReserve("N", "Bloom", 100)), 0);
  assert.equal(laterReserve("N", "Harvest", 100), 0);
});

test("plan: water stays locked until settings exist", () => {
  assert.equal(planWater(base).locked, true);
  const w = planWater({ ...base, rdiPct: 50, mad: 0.5, shadePct: 50, etoWeekIn: 1.5, emittersPerAc: 900, gph: 0.5 });
  assert.equal(w.locked, false);
  assert.ok(w.hours! > 0);
});

test("plan: stock analysis to pounds needs a linked product", () => {
  assert.deepEqual(poundsFromAnalysis(10, null), { ok: false, reason: "link a Stock product" });
  const r = poundsFromAnalysis(100, { N: 2, K: 1 });
  assert.equal(r.ok, true);
  if (r.ok) assert.deepEqual(r.lb, { N: 2, K: 1 });
});

test("phenology: look, advance and now", () => {
  assert.deepEqual(lookAt("Bloom", null, "Set"), { season: "Bloom", looking: "Set" });
  assert.deepEqual(lookAt("Bloom", "Set", "Set"), { season: "Bloom", looking: null });
  assert.deepEqual(advanceFrom("Post"), { season: "Post", changed: false });
  assert.deepEqual(advanceFrom("Bloom"), { season: "Set", changed: true });
  assert.equal(railStageFor("Lag"), "Set");
  assert.equal(earliestStage(["Veraison", "Lag", "Set", "Bloom"]), "Bloom");
  assert.equal(nowFor([{ id: "a", stage: "Set" }, { id: "b", stage: "Bloom" }], ["a"], null), "Set");
  assert.equal(nowFor([{ id: "a", stage: "Set" }], [], "Lag"), "Lag");
});

test("weather module: only gauge/station rain counts; gauges win", () => {
  assert.equal(checkRain({ source: "forecast" as never, unit: "in", at: "2026-11-01T08:00", scope: "f", inches: 1 }).ok, false);
  const rains = [
    { source: "station" as const, unit: "in" as const, at: "2026-11-01T08:00", scope: "f", inches: 0.4 },
    { source: "gauge" as const, unit: "in" as const, at: "2026-11-02T08:00", scope: "f", inches: 0.3 },
  ];
  assert.equal(trustedRain(rains, "f"), 0.3);
  assert.equal(trustedRain(rains, "other"), null);
  assert.deepEqual(normalizeWxModule(null).thresholds.windMaxMph, null);
});

test("weather module: water line names the first missing input", () => {
  const empty = { shadePct: null, etoWeekIn: null, etoRank: "none" as const, emittersPerAc: null, gph: null, rdiPct: null, mad: null, texture: null, rootFt: null, trustedRainIn: null };
  assert.equal(waterRunLine(empty).line, "Add emitter flow + spacing");
  assert.equal(waterRunLine({ ...empty, emittersPerAc: 900, gph: 0.5 }).line, "Add midday shade");
});

test("forecast: hash routes and mocked Open-Meteo fetch (no network)", async () => {
  assert.equal(wxHash("hub"), "#wx");
  assert.equal(wxPageFromHash("#wx-rain"), "rain");
  assert.equal(wxPageFromHash("#home"), null);
  assert.match(forecastUrl(36.7, -119.8, "America/Los_Angeles"), /api\.open-meteo\.com\/v1\/forecast\?latitude=36\.7/);
  const body = { current: { temperature_2m: 61 }, daily: { time: ["2026-11-06"], temperature_2m_max: [70], temperature_2m_min: [45], precipitation_sum: [0.1], et0_fao_evapotranspiration: [2], wind_speed_10m_max: [8], precipitation_probability_max: [20] }, hourly: { time: [] } };
  const fake = (async () => ({ ok: true, status: 200, json: async () => body })) as unknown as typeof fetch;
  const wx = await fetchForecast(36.7, -119.8, "America/Los_Angeles", fake);
  assert.equal(wx.status, "ok");
  assert.equal(wx.days[0].tmaxF, 70);
  const none = await fetchForecast(Number.NaN, 0, "", fake);
  assert.equal(none.status, "need-location");
  const down = (async () => ({ ok: false, status: 503 })) as unknown as typeof fetch;
  assert.equal((await fetchForecast(1, 1, "", down)).error, "Open-Meteo 503");
});

test("plan screen reads the shared season table and does not pace a fertilizer cap", async () => {
  const { readFileSync } = await import("node:fs");
  const src = readFileSync(new URL("../../components/field/plan-screen.tsx", import.meta.url), "utf8");
  assert.match(src, /seasonTable/);
  assert.doesNotMatch(src, /pacedView|coldYieldTAc|planBudget\(/);
});

test("nav: the soil tab is labelled Plan and renders PlanScreen", async () => {
  const { readFileSync } = await import("node:fs");
  const src = readFileSync(new URL("../../components/field/field-app.tsx", import.meta.url), "utf8");
  assert.match(src, /\{ id: "soil", label: "Plan" \}/);
  assert.doesNotMatch(src, /<SoilScreen /);
  assert.match(src, /<PlanScreen /);
});
