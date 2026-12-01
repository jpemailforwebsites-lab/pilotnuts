import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { ageFromPlantedYear } from "./baby-block.ts";
import { issueAgeLabel } from "./vine-tray.ts";

function read(path: string): string {
  return readFileSync(new URL(path, import.meta.url), "utf8");
}

test("evidence strips use direct copy and skip the empty soil sheet", () => {
  const plan = read("../../components/field/plan-screen.tsx");
  assert.match(plan, /Add a bloom petiole to sharpen N and K/);
  assert.match(plan, /sp-next-strip/);
  assert.match(plan, /Enter last season's \$\{missing\[0\]!\.name\} yield/);
  assert.match(plan, /Enter last season's yield · \$\{missing\.length\} varietals/);
  assert.doesNotMatch(plan, /Add last season's yield/);
  assert.doesNotMatch(plan, /<em>Next<\/em> \{label/);
  assert.match(plan, /onOpenVarietal\?\.\(id, "tests"\)/);
  assert.doesNotMatch(plan, /openLab\("tissue", "plan", "petiole"\)/);
  assert.match(plan, /SoilLabImport/);
});

test("a first vine tap stays closed, and open issues are one thin line", () => {
  const app = read("../../components/field/field-app.tsx");
  const tap = app.slice(app.indexOf("const onTap ="), app.indexOf("const advanceWalk"));
  assert.match(tap, /setVine\(cell\)/);
  assert.doesNotMatch(tap, /setTrayPanel/);
  const tray = read("../../components/field/vine-tray.tsx");
  assert.match(tray, /openIssues\.length === 1/);
  assert.match(tray, /\{openIssues\.length\} open issues/);
  assert.match(tray, /issueAgeLabel\(openIssues\[0\]!\.date, today\)/);
  assert.match(tray, />Resolve</);
  assert.equal(issueAgeLabel("2026-11-14", "2026-11-14"), "Today");
  assert.equal(issueAgeLabel("2026-11-11", "2026-11-14"), "3d");
  assert.equal(issueAgeLabel("2026-10-31", "2026-11-14"), "2w");
  assert.match(issueAgeLabel("2026-09-01", "2026-11-14"), /Sep/);
});

test("year planted defaults block age, and newPlanting does not", () => {
  assert.equal(ageFromPlantedYear(2026, 2026), "baby1");
  assert.equal(ageFromPlantedYear(2025, 2026), "baby2");
  assert.equal(ageFromPlantedYear(2020, 2026), "mature");
  assert.equal(ageFromPlantedYear(null, 2026), "mature");
  const sheet = read("../../components/field/new-field-sheet.tsx");
  const book = read("../../components/field/book-pages.tsx");
  assert.doesNotMatch(sheet, /newPlanting/);
  assert.doesNotMatch(book, /newPlanting/);
  assert.doesNotMatch(book, /Newly planted fields start at Year 1/);
});
