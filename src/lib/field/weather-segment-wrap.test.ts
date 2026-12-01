import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const panel = readFileSync(new URL("../../components/field/weather-panel.tsx", import.meta.url), "utf8");
const css = readFileSync(new URL("../../plan-weather.css", import.meta.url), "utf8");
const styles = readFileSync(new URL("../../styles.css", import.meta.url), "utf8");

test("Weather tabs are one row and the source is a single ellipsizing row", () => {
  assert.match(panel, /<div className="wx-tabs" ref=\{viewRef\}>/);
  assert.match(panel, /className="wx-src-row"/);
  assert.doesNotMatch(panel, /segment-wrap/);
  assert.doesNotMatch(panel, /rain-station-row/);
  // short toolbars stay plain .segment
  assert.match(panel, /<div className="segment">\s*<button type="button" className=\{book\.gddMode === "apr1"/);
});

test("plan-weather.css styles the new tabs and source name, not the old chip row", () => {
  assert.match(css, /\.wx-tabs\s*\{[^}]*display:\s*flex/);
  assert.match(css, /\.wx-src-name\s*\{[^}]*overflow:\s*hidden[^}]*text-overflow:\s*ellipsis[^}]*white-space:\s*nowrap/);
  assert.doesNotMatch(css, /\.rain-station-row/);
  assert.doesNotMatch(css, /\.segment\.segment-wrap/);
  assert.equal(styles.includes("segment-wrap"), false);
  assert.equal(styles.includes(".segment"), false);
});

test("GddView and other short .segment toolbars are not given the wrap class", () => {
  const gdd = panel.slice(panel.indexOf("function GddView"), panel.indexOf("function Gauge"));
  assert.equal(gdd.includes("segment-wrap"), false);
  const alerts = panel.slice(panel.indexOf("function AlertsView"), panel.length);
  assert.equal(alerts.includes("segment-wrap"), false);
});
