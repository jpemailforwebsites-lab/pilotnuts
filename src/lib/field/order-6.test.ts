import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { ageFromPlantedYear, ageLabel, classAt, effectiveAge, withAge, yearPlantedInRange } from "./baby-block.ts";
import { freshVarietal } from "./season.ts";

function read(path: string): string {
  return readFileSync(new URL(path, import.meta.url), "utf8");
}

test("Year 1 set in S reads Year 2 in S+1 and Producing from S+2", () => {
  const varietal = withAge(freshVarietal({ id: "r", name: "Riesling", color: "#7d9a78" }), "baby1", 2026);
  assert.equal(effectiveAge(varietal, 2026), "baby1");
  assert.equal(effectiveAge(varietal, 2027), "baby2");
  assert.equal(effectiveAge(varietal, 2028), "mature");
  assert.equal(ageLabel(effectiveAge(varietal, 2028)), "Producing");
});

test("Year 2 set in S reads Producing in S+1 and Producing never steps back", () => {
  const varietal = withAge(freshVarietal({ id: "r", name: "Riesling", color: "#7d9a78" }), "baby2", 2026);
  assert.equal(classAt({ cls: "baby2", from: 2026 }, 2026), "baby2");
  assert.equal(effectiveAge(varietal, 2026), "baby2");
  assert.equal(effectiveAge(varietal, 2027), "mature");
  const producing = withAge(freshVarietal({ id: "p", name: "Pinot", color: "#7d9a78" }), "mature", 2024);
  assert.equal(effectiveAge(producing, 2024), "mature");
  assert.equal(effectiveAge(producing, 2030), "mature");
  assert.equal(classAt({ cls: "mature", from: 2024 }, 2030), "mature");
});

test("the year default uses the same step, and only classAt handles it", () => {
  assert.equal(ageFromPlantedYear(2026, 2026), classAt({ cls: "baby1", from: 2026 }, 2026));
  assert.equal(ageFromPlantedYear(2026, 2027), "baby2");
  assert.equal(ageFromPlantedYear(2026, 2028), "mature");
  assert.equal(ageFromPlantedYear(2025, 2026), "baby2");
  assert.equal(ageFromPlantedYear(2025, 2027), "mature");
  assert.equal(ageFromPlantedYear(2010, 2026), "mature");
  assert.equal(ageFromPlantedYear(null, 2026), "mature");
  assert.match(ageFromPlantedYear.toString(), /classAt/);
  assert.doesNotMatch(ageFromPlantedYear.toString(), /year === season - 1/);
});

test("signed-out varietal details can write, Use year planted exists, and Mature reads Producing", () => {
  const labor = read("../../components/field/labor-sheet.tsx");
  assert.match(labor, /return Boolean\(editor \|\| !signedIn\)/);
  const details = read("../../components/field/book-pages.tsx");
  const screen = details.slice(details.indexOf("function VarietalDetails"), details.indexOf("export function NewValveScreen"));
  assert.match(screen, /canWriteBook\(!!props\.editor, props\.signedIn\)/);
  assert.match(details, />Use year planted</);
  assert.match(read("../../components/field/season-panel.tsx"), />Use year planted</);
  assert.match(read("../../components/field/baby-plan.tsx"), />Use year planted</);
  assert.match(read("../../components/field/season-panel.tsx"), /editor=\{write\}/);
  assert.equal(ageLabel("mature"), "Producing");
  assert.equal(ageLabel("baby1"), "Year 1");
  assert.equal(ageLabel("baby2"), "Year 2");
});

test("year planted accepts 1900 through the current season only", () => {
  assert.equal(yearPlantedInRange(1900, 2026), true);
  assert.equal(yearPlantedInRange(2026, 2026), true);
  assert.equal(yearPlantedInRange(1899, 2026), false);
  assert.equal(yearPlantedInRange(2027, 2026), false);
  assert.match(read("../../components/field/book-pages.tsx"), /yearPlantedInRange\(year, season\)/);
  assert.match(read("../../components/field/baby-plan.tsx"), /yearPlantedInRange\(planted, props\.season\)/);
  assert.match(read("./season.ts"), /yearPlantedInRange\(year, plantedCap\)/);
  assert.doesNotMatch(read("../../components/field/book-pages.tsx"), /1800 to 2100/);
  assert.doesNotMatch(read("../../components/field/season-panel.tsx"), /1800 to 2100/);
});
