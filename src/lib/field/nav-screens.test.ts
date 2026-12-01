import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { usedFace } from "./send-record.ts";
import { sampleLotNumber } from "../stock/seed-sample-lots.ts";

function source(path: string): string {
  return readFileSync(new URL(path, import.meta.url), "utf8");
}

test("Tests children name the destination, not the current screen", () => {
  const plan = source("../../components/field/plan-screen.tsx");
  assert.equal(plan.includes("‹ Add lab report"), false);
  assert.equal(plan.includes(">‹ Tests<"), false);
  assert.match(plan, /backLabel=\{labBack === "tests" \? "‹ Tests & reports" : "‹ Plan"\}/);
  assert.match(plan, /‹ Tests & reports/);
});

test("Weather and Stock sheets push the same in-tab history as other sheets", () => {
  const weather = source("../../components/field/weather-panel.tsx");
  const focus = source("../../components/field/focus.tsx");
  const product = source("../../components/stock/ProductLotsSheet.tsx");
  const cabinets = source("../../components/stock/StockCabinets.tsx");
  const log = source("../../components/stock/MovementLog.tsx");
  const app = source("../../components/field/field-app.tsx");
  assert.match(weather, /<Sheet title="Weather"/);
  assert.match(focus, /useBackLayer\("page", props\.visible !== false && route\.name !== "hub"/);
  assert.match(focus, /route\.name === "weather"/);
  assert.match(focus, /route\.name === "changes"/);
  assert.match(product, /useBackLayer\("sheet", true, onClose\)/);
  assert.match(cabinets, /useBackLayer\("page", openId != null/);
  assert.match(log, /useBackLayer\("page", true, onClose\)/);
  assert.doesNotMatch(app, /StockScreen|stockShelf/);
  assert.match(app, /setStockEdit\("basis"\)/);
});

test("Today line says how many more vigor items are due", () => {
  const today = source("../../components/home/TodayLine.tsx");
  assert.match(today, /\+\{extra\} more/);
  assert.equal(today.includes("+{extra}</span>"), false);
});

test("used face shows zero, a real amount, or a dash only when unknown", () => {
  assert.equal(usedFace({ note: "Sample data", containers: 0 }), "0");
  assert.equal(usedFace({ note: "Spray · 1.5 gal total", containers: 0 }), "1.5 gal");
  assert.equal(usedFace({ note: "Sample data", containers: 0.4 }), "0.4");
  assert.equal(usedFace({ note: "Sample data" }), "—");
});

test("valve sheet uses one decimal for gal/vine and thousands for flow", () => {
  const water = source("../../components/field/water-panel.tsx");
  assert.match(water, /function valveSheetTitle/);
  assert.match(water, /return `\$\{weekGalText\(gal\)\} gal\/vine`/);
  assert.match(water, /Math\.round\(value\)\.toLocaleString\("en-US"\)/);
});

test("sample lot numbers keep the full product id", () => {
  assert.equal(sampleLotNumber("sample-bottle-kelp"), "SAMPLE-sample-bottle-kelp");
  assert.notEqual(sampleLotNumber("sample-bottle-kelp"), "SAMPLE-samp");
});
