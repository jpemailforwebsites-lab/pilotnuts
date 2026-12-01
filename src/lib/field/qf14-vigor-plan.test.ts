import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";

test("QF-14: missing Vigor chip always has onOpen and opens VigorCaptureSheet", () => {
  const src = readFileSync(new URL("../../components/field/plan-screen.tsx", import.meta.url), "utf8");
  assert.match(src, /chip\.id === "vigor" \? \(\) => \{/);
  assert.doesNotMatch(src, /chip\.id === "vigor" && chip\.state !== "missing"/);
  assert.match(src, /setVigorFor\(hit\.id\)/);
  assert.match(src, /VigorCaptureSheet/);
});

test("QF-14: budget .plan-row no longer collides with Home Plan something sheet", () => {
  const weather = readFileSync(new URL("../../plan-weather.css", import.meta.url), "utf8");
  const styles = readFileSync(new URL("../../styles.css", import.meta.url), "utf8");
  assert.match(weather, /\.plan-rows \.plan-row \{[\s\S]*?height: 36px;[\s\S]*?grid-template-columns: 118px 1fr auto auto auto;/);
  assert.doesNotMatch(weather, /^\.plan-row \{/m);
  assert.match(styles, /\.plan-row \{ display: grid; grid-template-columns: 88px 1fr;/);
});
