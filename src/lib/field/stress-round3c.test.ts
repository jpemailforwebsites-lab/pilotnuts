import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { planFact, overPrints, rateMet, rowMemo, stripModel, type SeasonRow } from "./season-plan.ts";
import { blockStampedStage, stampedSendStage, usedLines } from "./send-record.ts";
import { growAnswerLine, oneDecimal, ozVineText, withAge, withGrowth, withOz } from "./baby-block.ts";
import { freshVarietal } from "./season.ts";
import type { Nutrient } from "./budget.ts";
import type { PlanLevel } from "./season-plan.ts";

function row(nutrient: Nutrient, planned: number, applied: number, level: PlanLevel | null = null): SeasonRow {
  const plan = planFact({ nutrient, crop: "wine", own: null, level, from: null, yieldTons: 3, yieldLabel: "3 t/ac" });
  const over = applied > planned + 1e-9 ? applied - planned : null;
  return {
    nutrient,
    uptakeLbPerAc: null,
    uptakeLb: null,
    plannedLb: planned,
    appliedLb: applied,
    leftLb: over ? 0 : Math.max(0, planned - applied),
    overLb: over,
    uncertain: false,
    additionNote: plan.basis,
    plan: { ...plan, level, from: null, lbPerAc: planned },
  };
}

test("a multi-block receipt lists each product once and keeps each block stage", () => {
  const rows = [
    {
      product: "Calcium nitrate",
      bottleName: "Calcium nitrate",
      note: "Fertigation · 1 lb total · Grenache Baby 0.03 ac · 50%",
      varietalId: "gren",
      planStages: { gren: "Grow", zin: "Dormant" },
    },
    {
      product: "Calcium nitrate",
      bottleName: "Calcium nitrate",
      note: "Fertigation · 1 lb total · Zin Old 0.03 ac · 50%",
      varietalId: "zin",
      planStages: { gren: "Grow", zin: "Dormant" },
    },
  ];
  const used = usedLines(rows, "soil");
  assert.equal(used.length, 1);
  assert.equal(used[0]?.name, "Calcium nitrate");
  assert.equal(used[0]?.qty, "1 lb");
  assert.equal(stampedSendStage(rows), "");
  assert.equal(blockStampedStage(rows, "zin"), "Dormant");
  assert.equal(blockStampedStage(rows, "gren"), "Grow");
  const same = rows.map((row) => ({ ...row, planStages: { gren: "Dormant", zin: "Dormant" } }));
  assert.equal(stampedSendStage(same), "Dormant");
  assert.equal(blockStampedStage(same, "zin"), "Dormant");
  assert.equal(blockStampedStage([{}], "zin"), "");
  const sheet = readFileSync(new URL("../../components/field/send-sheet.tsx", import.meta.url), "utf8");
  assert.match(sheet, /usedLines\(rows, route\)/);
  assert.match(sheet, /blockStampedStage\(rows, share\.varietalId\)/);
  assert.match(sheet, /stampedSendStage\(rows\)/);
  assert.doesNotMatch(sheet, /rows\.map\(\(row\) => \(\s*<p className="sd-line"/);
});

test("plan and apply share two decimals under 1 and the current format at 1", () => {
  assert.equal(ozVineText(0.09), "0.09");
  assert.equal(ozVineText(0.41), "0.41");
  assert.equal(ozVineText(1), "1");
  assert.equal(ozVineText(1.5), "1.5");
  assert.equal(ozVineText(10), "10");
  const plan = readFileSync(new URL("../../components/field/baby-plan.tsx", import.meta.url), "utf8");
  const apply = readFileSync(new URL("../../components/apply/FoliarBudget.tsx", import.meta.url), "utf8");
  assert.match(plan, /const sentText = ozVineText\(sentOz\)/);
  assert.match(plan, /const leftFace = ozVineText\(leftOz\)/);
  assert.match(apply, /const sentText = ozVineText\(sentOz\)/);
  assert.match(apply, /const leftFace = ozVineText\(leftOz\)/);
  assert.doesNotMatch(plan, /oneDecimal\(sentOz\)/);
  assert.doesNotMatch(plan, /oneDecimal\(leftOz\)/);
});

test("an overage that prints as 0 is Met, and a real over is not Skip", () => {
  assert.equal(overPrints(0.002), false);
  assert.equal(overPrints(0.004), false);
  assert.equal(overPrints(0.079), true);
  assert.equal(overPrints(0), false);
  const dust = row("N", 10, 10.1);
  dust.overLb = 0.002;
  dust.leftLb = 0;
  assert.equal(rateMet(dust), true);
  assert.equal(rowMemo(dust, "Crop says · starter"), "Skip");
  assert.equal(stripModel(dust, "Bloom", "wine")?.met, true);
  assert.equal(stripModel(dust, "Bloom", "wine")?.over, 0);
  const real = row("K", 18, 18.079);
  assert.equal(rateMet(real), false);
  assert.equal(rowMemo(real, "Crop says · fruit upkeep"), "over plan");
  assert.equal(rowMemo(real, "Crop says · fruit upkeep").includes("Skip"), false);
  const big = row("K", 18, 24);
  assert.equal(rowMemo(big, "Crop says · fruit upkeep"), "over plan");
  assert.equal(stripModel(big, "Bloom", "wine")?.met, false);
  assert.ok((stripModel(big, "Bloom", "wine")?.over ?? 0) > 0);
  assert.equal(rowMemo(row("Ca", 0, 4), "Skip"), "Skip");
  const plan = readFileSync(new URL("../../components/field/plan-screen.tsx", import.meta.url), "utf8");
  assert.match(plan, /over plan/);
  assert.doesNotMatch(plan, /Skip · over plan/);
});

test("grow check Keep includes the unit and the answered line stays", () => {
  const plan = readFileSync(new URL("../../components/field/baby-plan.tsx", import.meta.url), "utf8");
  assert.match(plan, /Keep \{oneDecimal\(base\)\} oz/);
  assert.match(plan, /Raise to \{oneDecimal\(top\)\} oz/);
  assert.equal(oneDecimal(1), "1");
  assert.equal(oneDecimal(0.5), "0.5");
  assert.equal(oneDecimal(1.5), "1.5");
  let varietal = withAge(freshVarietal({ id: "g", name: "Grenache", color: "#c4a574" }), "baby2", 2027);
  varietal = withGrowth(varietal, 2027, { clustersDropped: true, green: "n", internodes: "y", wire: "y", choice: "keep" });
  varietal = withOz(varietal, 2027, 1);
  assert.equal(growAnswerLine(varietal.growthCheck?.["2027"], 1), "Grow check · answered · kept 1 oz");
  assert.equal(growAnswerLine({ clustersDropped: false, green: "n", internodes: "n", wire: "y", choice: "raise" }, 1.5), "Grow check · answered · raised to 1.5 oz");
  assert.equal(growAnswerLine({ clustersDropped: true, green: "n", internodes: "y", wire: "y", choice: "keep" }, 0.5), "Grow check · answered · kept 0.5 oz");
});

test("apply status clears when the scope or the mix changes", () => {
  const apply = readFileSync(new URL("../../components/apply/ApplyComposer.tsx", import.meta.url), "utf8");
  assert.match(apply, /statusHold/);
  assert.match(apply, /seenMix\.current !== mixKey/);
  assert.match(apply, /seenScope\.current !== scopeKey/);
  assert.match(apply, /setMessage\(""\)/);
  assert.match(apply, /Load at least one product and enter its quantity\./);
  const hold = apply.indexOf("statusHold.current = true");
  const recorded = apply.indexOf("Recorded one");
  assert.ok(hold > 0 && recorded > hold);
});

test("the vine tray closes when leaving the field tab", () => {
  const app = readFileSync(new URL("../../components/field/field-app.tsx", import.meta.url), "utf8");
  assert.match(app, /if \(tab !== "field"\) \{ setVine\(null\); setTrayPanel\(null\);/);
  assert.match(app, /<VineTray/);
  assert.doesNotMatch(app, /<VineSheet/);
  assert.doesNotMatch(app, /sheet === "vine" && doc && vine/);
});

test("the home project card has no resting Discard button", () => {
  const labor = readFileSync(new URL("../../components/field/labor-sheet.tsx", import.meta.url), "utf8");
  const css = readFileSync(new URL("../../styles.css", import.meta.url), "utf8");
  const card = labor.slice(labor.indexOf("function BoardProjectCard"), labor.indexOf("export function ProjectList"));
  const name = card.slice(card.indexOf("fx-proj-top"), card.indexOf("fx-proj-meta"));
  assert.doesNotMatch(name, /Discard/);
  assert.match(card, /visibility: shift < 0 \? "visible" : "hidden"/);
  assert.match(card, /hb-swipe-discard/);
  assert.match(card, /role="menuitem" className="is-discard"/);
  assert.match(card, /-current\.last > width \/ 2/);
  assert.match(css, /\.hb-card \{ position: relative; z-index: 1; width: 100%/);
});
