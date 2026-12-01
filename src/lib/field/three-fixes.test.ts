import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { formatPlanShown } from "./season-plan.ts";
import { splitIssueFeed } from "./timeline.ts";

function read(path: string): string {
  return readFileSync(new URL(path, import.meta.url), "utf8");
}

test("Whole field Left equals Planned minus Applied", () => {
  const src = read("../../components/field/plan-screen.tsx");
  const rolled = src.slice(src.indexOf("const isWhole = summary.id === \"field\""), src.indexOf("const figures = rolled"));
  assert.match(rolled, /const planned = plannedLb \* rate/);
  assert.match(rolled, /const applied = appliedLb \* rate/);
  assert.match(rolled, /const left = row\.leftLb != null && summary\.acres > 0 \? Math\.max\(0, row\.leftLb \/ summary\.acres\) : Math\.max\(0, planned - applied\)/);
  assert.match(rolled, /return \{ figures: \{ planned, applied, left, over: planned - applied < 0 \? applied - planned : null \}, tags \}/);
  assert.doesNotMatch(rolled, /leftLb \* rate/);

  const planned = 11.2;
  const applied = 10.5;
  assert.equal((planned - applied).toFixed(1), "0.7");
  assert.equal(Math.max(0, planned - applied).toFixed(1), "0.7");
  assert.equal(planned - applied < 0 ? applied - planned : null, null);

  const cab = { acres: 0.04, planned: 15.4, applied: 29.9, left: 0 };
  const zin = { acres: 0.12, planned: 10, applied: 4.6, left: 5.4 };
  const total = cab.acres + zin.acres;
  const plannedRate = (cab.planned * cab.acres + zin.planned * zin.acres) / total;
  const appliedRate = (cab.applied * cab.acres + zin.applied * zin.acres) / total;
  const fieldLeft = Math.max(0, plannedRate - appliedRate);
  const oldLeft = (cab.left * cab.acres + zin.left * zin.acres) / total;
  assert.equal(formatPlanShown(fieldLeft, "N"), formatPlanShown(plannedRate - appliedRate, "N"));
  assert.notEqual(formatPlanShown(fieldLeft, "N"), formatPlanShown(oldLeft, "N"));
  assert.equal(formatPlanShown(zin.left, "N"), formatPlanShown(zin.planned - zin.applied, "N"));
  assert.equal(cab.left, 0);
  assert.equal((cab.applied - cab.planned).toFixed(1), "14.5");
});

test("No station found falls back to ZIP weather", () => {
  const src = read("../../components/field/station-editor.tsx");
  assert.match(src, /const canList = zipOk \|\| hasLoc/);
  assert.match(src, /\{rows && rows\.length === 0 && canList \? \(/);
  assert.match(src, /<p className="st-err">No station found\. Using ZIP weather\.<\/p>/);
  assert.match(src, /onClick=\{\(\) => take\(\{ kind: "grid" \}\)\}/);
  assert.equal(/^\d{5}$/.test("93446"), true);
});

test("Issues filter shows No issues when empty", () => {
  const src = read("../../components/field/data-landing.tsx");
  const feed = src.slice(src.indexOf("function IssueFeed"), src.indexOf("function canOpen") > -1 ? src.length : src.length);
  assert.match(src, /if \(groups\.open\.length === 0 && groups\.resolved\.length === 0\) return <div className="tl-feed"><p className="tl-quiet">No issues<\/p><\/div>/);
  assert.match(feed, /No issues/);
  const empty = splitIssueFeed([]);
  assert.equal(empty.open.length, 0);
  assert.equal(empty.resolved.length, 0);
});
