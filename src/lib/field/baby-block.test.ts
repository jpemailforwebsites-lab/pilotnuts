import assert from "node:assert/strict";
import test from "node:test";
import { blankField, normalizeDoc } from "./doc.ts";
import { applyOp } from "./ops.ts";
import { freshVarietal, normalizeVarietal } from "./season.ts";
import { fromTransfer, toTransfer } from "./transfer.ts";
import type { FieldDoc, Varietal } from "./types.ts";
import { varietalYoung, youngCells } from "./vine-age.ts";
import {
  BABY_N_OZ,
  ageLabel,
  babyLb,
  babyOz,
  classAt,
  effectiveAge,
  oneDecimal,
  productLb,
  replantIndexes,
  stampPlanted,
  withAge,
  withOz,
} from "./baby-block.ts";

function grid(vines = 4): FieldDoc {
  const doc = blankField({
    id: "f",
    name: "Block",
    rows: 2,
    vinesPerRow: vines,
    vineFt: 6,
    rowFt: 8,
    headlandFt: 0,
    lat: 34,
    lon: -112,
    weatherZip: null,
    now: "2026-06-01T00:00:00.000Z",
  });
  return doc;
}

function plant(doc: FieldDoc, id: string, name: string, count: number, state: "live" | "baby" | "dead" | "vacant" = "live") {
  const varietal = freshVarietal({ id, name, color: "#7d9a78" });
  doc.varietals.push(varietal);
  for (let index = 0; index < count && index < doc.states.length; index += 1) {
    doc.states[index] = state;
    doc.varietalIds[index] = id;
  }
  return varietal;
}

test("the third age is labeled Producing", () => {
  assert.equal(ageLabel("baby1"), "Year 1");
  assert.equal(ageLabel("baby2"), "Year 2");
  assert.equal(ageLabel("mature"), "Producing");
});

test("a missing age stays mature and is never written back", () => {
  const varietal = freshVarietal({ id: "r", name: "Riesling", color: "#c4a574" });
  varietal.yearPlanted = 2026;
  assert.equal(effectiveAge(varietal, 2026), "mature");
  assert.equal(effectiveAge(varietal, 2027), "mature");
  const loaded = normalizeVarietal(varietal);
  assert.equal(loaded?.ageClass, undefined);
  assert.equal(Object.hasOwn(loaded ?? {}, "ageClass"), false);
  const doc = normalizeDoc(grid());
  assert.equal(doc.plantedSeason, undefined);
  assert.equal(doc.ageAsked, undefined);
  assert.equal(doc.newPlanting, undefined);
});

test("baby year 1 plans 0.5 oz and 12.5 lb on 400 vines", () => {
  let varietal = freshVarietal({ id: "r", name: "Riesling", color: "#c4a574" });
  varietal = withAge(varietal, "baby1", 2026);
  assert.equal(effectiveAge(varietal, 2026), "baby1");
  assert.equal(effectiveAge(varietal, 2027), "baby2");
  assert.equal(effectiveAge(varietal, 2028), "mature");
  assert.equal(babyOz(varietal, 2026, "baby1"), BABY_N_OZ.baby1);
  assert.equal(oneDecimal(babyLb(0.5, 400)), "12.5");
  assert.equal(oneDecimal(productLb(0.25, 400, 15.5)!), "40.3");
});

test("raising a no to the top of the year stores 1 oz and leaves the past season", () => {
  let varietal = withAge(freshVarietal({ id: "r", name: "Riesling", color: "#c4a574" }), "baby1", 2026);
  varietal.babyPlan = { "2026": { ozPerVine: 0.5 } };
  varietal = withOz(varietal, 2027, 1);
  assert.equal(babyOz(varietal, 2027, "baby2"), 1);
  assert.equal(varietal.babyPlan?.["2026"]?.ozPerVine, 0.5);
});

test("resetting year 2 back to year 1 keeps the earlier plan", () => {
  let varietal = withAge(freshVarietal({ id: "r", name: "Riesling", color: "#c4a574" }), "baby1", 2026);
  varietal = withOz(varietal, 2026, 0.5);
  varietal = withAge(varietal, "baby1", 2027);
  assert.equal(effectiveAge(varietal, 2026), "baby1");
  assert.equal(effectiveAge(varietal, 2027), "baby1");
  assert.equal(effectiveAge(varietal, 2028), "baby2");
  assert.equal(classAt({ cls: "baby1", from: 2026 }, 2026), "baby1");
  assert.equal(varietal.babyPlan?.["2026"]?.ozPerVine, 0.5);
});

test("a mature block counts replants in the block and turns them live the next harvest season", () => {
  const doc = grid(10);
  const pinot = plant(doc, "pinot", "Pinot noir", 10, "live");
  for (let index = 0; index < 8; index += 1) doc.states[index] = "dead";
  for (let index = 8; index < 10; index += 1) doc.states[index] = "baby";
  doc.plantedSeason = { "8": 2026, "9": 2026 };
  pinot.yearPlanted = 2010;
  assert.equal(effectiveAge(pinot, 2026), "mature");
  assert.deepEqual(replantIndexes(doc, "pinot", 2026), [8, 9]);
  const before = doc.varietals[0].babyPlan;
  stampPlanted(doc, [{ r: 1, v: 9, state: "live" }, { r: 1, v: 10, state: "live" }], 2027);
  assert.equal(doc.states[8], "baby");
  doc.states[8] = "live";
  doc.states[9] = "live";
  assert.equal(doc.plantedSeason, undefined);
  assert.equal(pinot.babyPlan, before);
});

test("paint sets the planted season and another state clears it", () => {
  const doc = grid();
  plant(doc, "r", "Riesling", 1, "vacant");
  const painted = applyOp(doc, {
    id: "p",
    fieldId: doc.id,
    type: "paint",
    baseVersion: 0,
    season: 2026,
    cells: [{ r: 1, v: 1, state: "baby", before: "vacant" }],
  });
  assert.equal(painted.ok, true);
  if (!painted.ok) return;
  assert.equal(painted.doc.plantedSeason?.["0"], 2026);
  const cleared = applyOp(painted.doc, {
    id: "c",
    fieldId: doc.id,
    type: "paint",
    baseVersion: 0,
    season: 2026,
    cells: [{ r: 1, v: 1, state: "live", before: "baby" }],
  });
  assert.equal(cleared.ok, true);
  if (!cleared.ok) return;
  assert.equal(cleared.doc.plantedSeason, undefined);
});

test("old undated young vines stay painted, stay mature, and are not prompted", () => {
  const doc = grid();
  plant(doc, "pinot", "Pinot noir", 2, "baby");
  const loaded = normalizeDoc(JSON.parse(JSON.stringify(doc)) as FieldDoc);
  assert.equal(loaded.plantedSeason, undefined);
  assert.equal(loaded.ageAsked, undefined);
  assert.equal(loaded.states[0], "baby");
  assert.equal(effectiveAge(loaded.varietals[0]!, 2026), "mature");
  assert.deepEqual(youngCells(loaded, 2026), []);
  const again = normalizeDoc(loaded);
  assert.equal(again.states[0], "baby");
  assert.equal(again.ageAsked, undefined);
  assert.equal(JSON.stringify(again.states), JSON.stringify(loaded.states));
});

test("saving a planted year does not change age", () => {
  const varietal = freshVarietal({ id: "r", name: "Riesling", color: "#c4a574" });
  varietal.yearPlanted = 2026;
  assert.equal(varietal.ageClass, undefined);
  assert.equal(effectiveAge(varietal, 2026), "mature");
  const kept = withAge({ ...varietal, yearPlanted: 2010 }, "baby2", 2026);
  kept.yearPlanted = 2026;
  assert.equal(kept.ageClass?.cls, "baby2");
  assert.equal(kept.ageClass?.from, 2026);
});

test("water reads the block age, and a dated replant stays young until it is live", () => {
  const doc = grid();
  const varietal = plant(doc, "r", "Riesling", 2, "live");
  varietal.yearPlanted = 2026;
  assert.equal(varietalYoung(doc, "r", 2026), false);
  varietal.ageClass = { cls: "mature", from: 2026 };
  assert.equal(varietalYoung(doc, "r", 2026), false);
  doc.states[0] = "baby";
  assert.deepEqual(youngCells(doc, 2026), []);
  doc.plantedSeason = { "0": 2026 };
  const cells = youngCells(doc, 2028);
  assert.deepEqual(cells, [{ r: 1, v: 1 }]);
});

test("age and planted years round-trip through export", () => {
  const doc = grid();
  const varietal = plant(doc, "r", "Riesling", 1, "baby");
  varietal.ageClass = { cls: "baby1", from: 2026 };
  varietal.babyPlan = { "2026": { ozPerVine: null } };
  doc.plantedSeason = { "0": 2026 };
  doc.ageAsked = { r: true };
  const back = fromTransfer(toTransfer(normalizeDoc(doc)), { id: "f2", now: "2026-06-01T00:00:00.000Z" });
  assert.equal(back.varietals.find((item) => item.id === "r")?.ageClass?.cls, "baby1");
  assert.equal(back.varietals.find((item) => item.id === "r")?.babyPlan?.["2026"]?.ozPerVine, null);
  assert.equal(back.plantedSeason?.["0"], 2026);
  assert.equal(back.ageAsked?.r, true);
  const planted = grid();
  planted.newPlanting = 2026;
  const round = fromTransfer(toTransfer(normalizeDoc(planted)), { id: "f3", now: "2026-06-01T00:00:00.000Z" });
  assert.equal(round.newPlanting, 2026);
  const junk = grid();
  (junk as { newPlanting: unknown }).newPlanting = 2026.5;
  assert.equal(normalizeDoc(junk).newPlanting, undefined);
  const earlier = withAge(freshVarietal({ id: "m", name: "Merlot", color: "#7d9a78" }), "baby1", 2027);
  assert.equal(effectiveAge(earlier, 2026), "mature");
});
