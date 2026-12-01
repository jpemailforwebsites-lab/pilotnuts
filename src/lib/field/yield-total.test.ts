import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { budgetBlocks, reportQuery } from "./data-reports.ts";
import { mapBudgetGroups } from "./budget.ts";
import { blankField } from "./doc.ts";
import { seasonScopeFigures } from "./nutrient-ledger.ts";
import { harvestRates } from "./season.ts";
import { formatPlanShown, seasonTable, typedYieldTons, withSeasonYield } from "./season-plan.ts";
import { freshVarietal } from "./season.ts";
import { vinesOnVarietal } from "./water.ts";

function read(path: string): string {
  return readFileSync(new URL(path, import.meta.url), "utf8");
}

test("Last season yield sheet takes total harvest and divides by acres", () => {
  const src = read("../../components/field/book-pages.tsx");
  const sheet = src.slice(src.indexOf("function LastYieldSheet"), src.indexOf("function StagesBlock"));
  const face = src.slice(src.indexOf("function yieldTonsFace"), src.indexOf("function budbreakEntry"));
  assert.match(src, /const YIELD_NOTE = \/\^\(\\d\+\(\?:\\\.\\d\+\)\?\)\\s\+\(t\\\/ac\|lb\\\/vine\|t\)\$\//);
  assert.match(src, /if \(!\(row\.tons > 0\)\) continue/);
  assert.match(src, /amount: yieldAmountText\(row\.tons\), unit: "t"/);
  assert.match(face, /tons \/ acres/);
  assert.match(sheet, /<span>Total harvest<\/span>/);
  assert.match(sheet, /aria-label="Total harvest tons"/);
  assert.match(sheet, /const totalTons = n/);
  assert.match(sheet, /const tonsPerAc = props\.acres > 0 \? totalTons \/ props\.acres : null/);
  assert.match(sheet, /const face = `\$\{yieldAmountText\(totalTons\)\} t`/);
  assert.match(sheet, /\(Number\(amount\) \/ props\.acres\)\.toFixed\(2\)\} t\/ac on \{props\.acres\.toFixed\(2\)\} ac/);
  assert.doesNotMatch(sheet, /aria-label="Yield unit"/);
  assert.doesNotMatch(sheet, /lb\/vine/);
  assert.doesNotMatch(sheet, /aria-label="Yield amount"/);

  const acres = 0.16;
  const total = 0.8;
  const perAc = total / acres;
  assert.equal(perAc, 5);
  assert.equal(`${perAc.toFixed(2)} t/ac on ${acres.toFixed(2)} ac`, "5.00 t/ac on 0.16 ac");
  assert.equal(harvestRates({ tons: total, plantedAcres: acres, plantedVines: 32 }).tonsPerAcre, 5);

  const doc = blankField({
    id: "f", name: "Block", rows: 2, vinesPerRow: 2, vineFt: 6, rowFt: 10, headlandFt: 0,
    lat: 33.4, lon: -112, weatherZip: "85001", now: "2026-06-01T12:00:00.000Z",
  });
  doc.states = ["live", "live", "live", "live"];
  doc.varietalIds = ["cab", "cab", "cab", "cab"];
  doc.varietals = [freshVarietal({ id: "cab", name: "QA Cab", color: "#7a1f2b", use: "wine" })];
  doc.harvests = [{
    id: "ys:cab:2025",
    date: "2025-10-15",
    varietalId: "cab",
    tons: total,
    plantedAcres: acres,
    plantedVines: 32,
    note: "0.8 t",
  }];
  const saved = withSeasonYield(doc, "cab", 2026, perAc, "2026-06-01T00:00:00.000Z");
  assert.equal(typedYieldTons(saved, "cab", 2026), 5);
  const row = seasonTable(saved, "cab", 2026).find((item) => item.nutrient === "N")!;
  assert.equal(row.plan.yieldTons, 5);
  assert.match(row.plan.equation ?? "", /^5 × /);
  assert.equal(formatPlanShown(row.plan.lbPerAc, "N"), formatPlanShown(row.plan.yieldTons! * (row.plan.removalPerTon ?? 0), "N"));
  const figures = seasonScopeFigures(saved, "soil", "cab", 2026, row.plannedLb, row.plan.lbPerAc, "N");
  assert.equal(formatPlanShown(figures.planned, "N"), formatPlanShown(row.plan.lbPerAc, "N"));
  const block = budgetBlocks(reportQuery({ doc: saved, scopeId: "cab", season: 2026, today: "2026-06-01" }))[0]!;
  assert.equal(block.rows.find((item) => item.nutrient === "N")!.budget, formatPlanShown(row.plan.lbPerAc, "N"));
});

test("Last season yield uses map acres even when vines are 0", () => {
  const src = read("../../components/field/book-pages.tsx");
  const crop = src.slice(src.indexOf("function CropBlock"), src.indexOf("function yieldTonsFace"));
  const sheet = src.slice(src.indexOf("function LastYieldSheet"), src.indexOf("function StagesBlock"));
  assert.match(crop, /const group = mapBudgetGroups\(doc\)\.find\(\(item\) => item\.id === `varietal:\$\{varietal\.id\}`\)/);
  assert.match(crop, /const acres = group && group\.acres > 0 \? group\.acres : vines \* cellAcres\(doc\.vineFt, doc\.rowFt\)/);
  assert.doesNotMatch(crop, /const acres = vines \* cellAcres/);
  assert.match(sheet, /<button type="button" className="btn btn-primary btn-lg" onClick=\{save\}>Save<\/button>/);
  assert.doesNotMatch(sheet, /disabled=\{!props\.editor\}/);

  const doc = blankField({
    id: "f", name: "Block", rows: 5, vinesPerRow: 19, vineFt: 6, rowFt: 10, headlandFt: 0,
    lat: 33.4, lon: -112, weatherZip: "85001", now: "2026-06-01T12:00:00.000Z",
  });
  doc.acresOverride = 0.475;
  doc.states = Array.from({ length: 95 }, (_, index) => (index >= 8 && index < 32 ? "vacant" : "live") as "live" | "vacant");
  doc.varietalIds = Array.from({ length: 95 }, (_, index) => (index < 8 ? "cab" : index < 32 ? "zin" : ""));
  doc.varietals = [
    freshVarietal({ id: "cab", name: "QA Cab", color: "#7a1f2b", use: "wine" }),
    freshVarietal({ id: "zin", name: "QA Zin", color: "#5a2a44", use: "wine" }),
  ];
  assert.equal(vinesOnVarietal(doc, "zin").planted, 0);
  const group = mapBudgetGroups(doc).find((item) => item.id === "varietal:zin");
  assert.ok(group && Math.abs(group.acres - 0.12) < 1e-9, `map acres ${group?.acres}`);
  const vines = vinesOnVarietal(doc, "zin").planted;
  const acres = group && group.acres > 0 ? group.acres : 0;
  const total = 0.6;
  assert.equal(vines, 0);
  assert.equal(`${(total / acres).toFixed(2)} t/ac on ${acres.toFixed(2)} ac`, "5.00 t/ac on 0.12 ac");
  const saved = withSeasonYield(doc, "zin", 2026, total / acres, "2026-06-01T00:00:00.000Z");
  assert.equal(typedYieldTons(saved, "zin", 2026), 5);
  const row = seasonTable(saved, "zin", 2026).find((item) => item.nutrient === "N")!;
  assert.equal(row.plan.yieldTons, 5);
  assert.equal(formatPlanShown(row.plan.lbPerAc, "N"), formatPlanShown(5 * (row.plan.removalPerTon ?? 0), "N"));
});

