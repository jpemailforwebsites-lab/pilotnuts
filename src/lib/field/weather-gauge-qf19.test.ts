import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const src = fs.readFileSync("src/components/field/weather-panel.tsx", "utf8");

test("tabs are exactly Year GDD Gauge Alerts, no Refresh tab", () => {
  assert.match(src, /const TABS = \[\["year","Year"\],\["gdd","GDD"\],\["gauge","Gauge"\],\["alerts","Alerts"\]\]/);
  // A global /Refresh/ check cannot pass: the header icon is aria-label="Refresh weather".
  assert.doesNotMatch(src, />Refresh</);
  assert.doesNotMatch(src, /segment-wrap/);
});

test("Refresh icon in header", () => {
  assert.match(src, /aria-label="Refresh weather"/);
  assert.match(src, /onClick=\{onRefresh\}/);
  assert.match(src, /RefreshCw/);
});

test("Source footer from STATION_CAP_MI, no bare note", () => {
  assert.match(src, /Within \{STATION_CAP_MI\} mi · nearest first/);
  assert.doesNotMatch(src, /<p className="note">Open-Meteo is the grid/);
});

test("gauge card Date+Rain pair, four chips, Save primary, exact hint", () => {
  assert.match(src, /wx-pair/);
  assert.match(src, /\+ Low/);
  assert.match(src, /\+ Wind/);
  assert.match(src, /\+ Hail/);
  assert.match(src, /\+ Note/);
  assert.match(src, /btn btn-primary/);
  assert.match(src, /Overrides the grid for that day · 0 counts/);
});

test("old station chip row is gone; source name ellipsizes", () => {
  assert.match(src, /className="wx-src-row"/);
  assert.match(src, /className="wx-tabs"/);
  assert.doesNotMatch(src, /rain-station-row/);
  const css = fs.readFileSync("src/plan-weather.css", "utf8");
  assert.match(css, /\.wx-src-name\s*\{[^}]*text-overflow:\s*ellipsis/);
  assert.doesNotMatch(css, /rain-station-row/);
});
