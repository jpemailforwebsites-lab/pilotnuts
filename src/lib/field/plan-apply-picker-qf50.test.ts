import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { blankField } from "./doc.ts";
import { applyOp } from "./ops.ts";
import { viewSeason, planSeasonYears, seasonViewOp } from "./phenology.ts";
import { seasonOf } from "./budget.ts";

function read(path: string): string {
  return readFileSync(new URL(path, import.meta.url), "utf8");
}

const plan = read("../../components/field/plan-screen.tsx");
const apply = read("../../components/apply/ApplyComposer.tsx");
const app = read("../../components/field/field-app.tsx");

test("Plan and Apply title rows render Field then Year selects", () => {
  const planHead = plan.slice(plan.indexOf('<header className="sp-head">'), plan.indexOf("</header>", plan.indexOf('<header className="sp-head">')));
  const planTitle = planHead.slice(planHead.indexOf('<div className="sp-title-line">'), planHead.indexOf("</div>", planHead.indexOf('<div className="sp-title-line">')) + 6);
  assert.match(planTitle, /aria-label="Field"/);
  assert.match(planTitle, /aria-label="Season"/);
  assert.match(planTitle, /className="sp-select sp-year"/);
  assert.doesNotMatch(planTitle, /tab-help|TipsButton/);
  const fieldIdx = planTitle.indexOf('aria-label="Field"');
  const seasonIdx = planTitle.indexOf('aria-label="Season"');
  assert.ok(fieldIdx > 0 && seasonIdx > fieldIdx, "Field select precedes Season select");

  const applyHead = apply.slice(apply.indexOf('<header className="ap-head">'), apply.indexOf("</header>", apply.indexOf('<header className="ap-head">')));
  const applyTitle = applyHead.slice(applyHead.indexOf('<div className="sp-title-line">'), applyHead.indexOf("</div>", applyHead.indexOf('<div className="sp-title-line">')) + 6);
  assert.match(applyTitle, /aria-label="Field"/);
  assert.match(applyTitle, /aria-label="Season"/);
  assert.match(applyTitle, /className="sp-select sp-year"/);
  assert.doesNotMatch(applyTitle, /tab-help|TipsButton/);
  const aField = applyTitle.indexOf('aria-label="Field"');
  const aSeason = applyTitle.indexOf('aria-label="Season"');
  assert.ok(aField > 0 && aSeason > aField, "Apply Field precedes Season");
});

test("Field select lists fields and is always present (no length>1 guard on Plan/Apply header)", () => {
  assert.doesNotMatch(plan.slice(plan.indexOf("page === \"plan\" ? ("), plan.indexOf(") : null}")), /fields\.length\s*>\s*1/);
  assert.match(plan, /props\.fields\.map\(\(field\) => <option key=\{field\.id\} value=\{field\.id\}>\{fieldLabel\(field\)\}<\/option>\)/);
  assert.match(apply, /props\.fields\.map\(\(field\) => <option key=\{field\.id\} value=\{field\.id\}>\{fieldLabel\(field\)\}<\/option>\)/);
  assert.doesNotMatch(apply.slice(apply.indexOf('<header className="ap-head">'), apply.indexOf("</header>")), /fields\.length\s*>\s*1/);
});

test("switching Field calls the shared onActive setter", () => {
  assert.match(plan, /onChange=\{\(event\) => props\.onActive\(event\.target\.value\)\}/);
  assert.match(apply, /onChange=\{\(event\) => props\.onActive\(event\.target\.value\)\}/);
  assert.match(app, /onActive=\{book\.selectField\}/);
});

test("Apply year change uses the same chooseSeasonOp / viewSeason as Plan", () => {
  assert.match(apply, /chooseSeasonOp\(doc, year, props\.today\)/);
  assert.match(apply, /planSeasonYears\(seasonOf\(props\.today, doc\.lat\), season\)/);
  const a = blankField({ id: "a", name: "QA A", rows: 1, vinesPerRow: 1, vineFt: 6, rowFt: 10, headlandFt: 0, lat: 34, lon: -120, weatherZip: null, now: "2026-06-15T00:00:00.000Z" });
  const b = blankField({ id: "b", name: "QA B", rows: 1, vinesPerRow: 1, vineFt: 6, rowFt: 10, headlandFt: 0, lat: 34, lon: -120, weatherZip: null, now: "2026-06-15T00:00:00.000Z" });
  const today = "2026-06-15";
  const start = viewSeason(a, today);
  const next = planSeasonYears(seasonOf(today, a.lat), start).find((y) => y !== start) ?? start + 1;
  const op = seasonViewOp(a, next);
  const applied = applyOp(a, op);
  assert.equal(applied.ok, true);
  if (applied.ok) assert.equal(viewSeason(applied.doc, today), next);
  assert.equal(op.type, "season.view");
  assert.equal(op.season, next);
});

test("? help is on the subtitle line, not the title row", () => {
  const planHead = plan.slice(plan.indexOf('<header className="sp-head">'), plan.indexOf("</header>", plan.indexOf('<header className="sp-head">')));
  const planTitle = planHead.slice(planHead.indexOf('<div className="sp-title-line">'), planHead.indexOf("</div>", planHead.indexOf('<div className="sp-title-line">')) + 6);
  assert.doesNotMatch(planTitle, /TipsButton|tab-help/);
  const planSub = planHead.slice(planHead.indexOf('className="sp-meta sp-subtitle"'), planHead.indexOf("</p>", planHead.indexOf('className="sp-meta sp-subtitle"')));
  assert.match(planSub, /TipsButton tab="Plan"/);
  assert.match(planSub, /seasonRunsNote/);

  const applyHead = apply.slice(apply.indexOf('<header className="ap-head">'), apply.indexOf("</header>", apply.indexOf('<header className="ap-head">')));
  const applyTitle = applyHead.slice(applyHead.indexOf('<div className="sp-title-line">'), applyHead.indexOf("</div>", applyHead.indexOf('<div className="sp-title-line">')) + 6);
  assert.doesNotMatch(applyTitle, /TipsButton|tab-help/);
  const applySub = applyHead.slice(applyHead.indexOf('className="fb-scope sp-subtitle"'), applyHead.indexOf("</p>", applyHead.indexOf('className="fb-scope sp-subtitle"')));
  assert.match(applySub, /TipsButton tab="Apply"/);
});

test("Plan header has no Wine grapes kicker", () => {
  const planHead = plan.slice(plan.indexOf('<header className="sp-head">'), plan.indexOf("</header>", plan.indexOf('<header className="sp-head">')));
  assert.match(planHead, /page === "plan" \? null : \(theory && !theory\.missing\.includes\("crop"\) \? <p className="sp-kicker">/);
  assert.doesNotMatch(planHead, /Wine grapes|WINE GRAPES/);
  assert.match(plan, /sp-kicker/);
});
