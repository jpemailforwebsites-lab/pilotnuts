import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import test from "node:test";
import { join } from "node:path";
import { BABY_N_OZ, babyLb } from "./baby-block.ts";
import type { Nutrient } from "./budget.ts";
import { blankField } from "./doc.ts";
import { cellAcres, cellIndex } from "./math.ts";
import { seasonScopeFigures } from "./nutrient-ledger.ts";
import { applyOp } from "./ops.ts";
import { saveReport, type LabReport } from "./plan-evidence.ts";
import { freshVarietal } from "./season.ts";
import { planMixLine, saveSeasonTarget, scopeSummary, seasonTable, withSeasonYield } from "./season-plan.ts";
import type { FieldDoc, Op } from "./types.ts";
import { youngCells } from "./vine-age.ts";

const SINGULAR = "Young vines only · 1 young vine, paced to growth goals";
const PLURAL = "Young vines only · 2 young vines, paced to growth goals";

function memory() {
  const store = new Map<string, string>();
  const localStorage = {
    getItem: (key: string) => (store.has(key) ? store.get(key)! : null),
    setItem: (key: string, value: string) => { store.set(key, String(value)); },
    removeItem: (key: string) => { store.delete(key); },
    clear: () => { store.clear(); },
    key: (index: number) => [...store.keys()][index] ?? null,
    get length() { return store.size; },
  };
  Object.defineProperty(globalThis, "localStorage", { value: localStorage, configurable: true });
  Object.defineProperty(globalThis, "window", { value: { localStorage, dispatchEvent: () => true }, configurable: true });
}

function step(doc: FieldDoc | null, op: Op): FieldDoc {
  const next = applyOp(doc, op);
  if (!next.ok) throw new Error(`${op.type}: ${next.reason}`);
  return next.doc;
}

function makeField(id: string, vines: number): FieldDoc {
  const seed = blankField({
    id, name: "QA Field", rows: 1, vinesPerRow: vines, vineFt: 6, rowFt: 10, headlandFt: 0,
    lat: 34, lon: -120, elevationFt: 100, weatherZip: "93446", timezone: "America/Los_Angeles", property: "Ranch", now: "2026-03-01T12:00:00.000Z",
  });
  seed.acresOverride = 1;
  let doc = step(null, { id: `create-${id}`, fieldId: id, type: "field.create", doc: seed, baseVersion: 0 });
  const cells = [];
  for (let v = 1; v <= vines; v += 1) cells.push({ r: 1, v, before: "" });
  doc = step(doc, {
    id: `va-${id}`, fieldId: id, type: "varietal.create", baseVersion: 0,
    varietal: freshVarietal({ id: "cab", name: "Cabernet", color: "#7a1f2b" }),
    cells,
  });
  for (let i = 0; i < doc.states.length; i += 1) if (doc.states[i] !== "black") doc.states[i] = "live";
  return doc;
}

function paintYoung(doc: FieldDoc, vines: number[]): FieldDoc {
  return step(doc, {
    id: `young-${doc.id}-${vines.join("-")}`,
    fieldId: doc.id,
    type: "paint",
    baseVersion: doc.version,
    season: 2026,
    cells: vines.map((v) => ({ r: 1, v, state: "baby" as const, before: "live" as const })),
  });
}

function saveBloom(doc: FieldDoc, ppm: number, id: string): void {
  const report: LabReport = {
    id,
    fieldId: doc.id,
    scopeId: "cab",
    kind: "tissue",
    tissue: "petiole",
    timing: "bloom",
    date: "2026-05-15",
    lab: "Lab",
    method: "nitrate",
    depth: "",
    fileName: "",
    fileData: "",
    savedAt: "2026-05-15T00:00:00.000Z",
    results: [{ nutrient: "nitrate-n", value: String(ppm), unit: "ppm" }],
  };
  const saved = saveReport(report);
  if (!saved.ok) throw new Error(saved.reason);
}

function vigor(doc: FieldDoc, level: "medium" | "vigorous", savedAt: string): FieldDoc {
  return step(doc, {
    id: `vig-${doc.id}-${savedAt}`,
    fieldId: doc.id,
    type: "vigor.upsert",
    baseVersion: doc.version,
    record: {
      id: `rec-${doc.id}-${savedAt}`,
      varietalId: "cab",
      season: 2026,
      date: "2026-05-20",
      read: "bloom",
      vigor: level,
      tips: null,
      laterals: null,
      canopy: null,
      photos: [],
      note: "",
      savedAt,
    },
  });
}

function rowOf(doc: FieldDoc, scope: string, nutrient: Nutrient = "N") {
  return seasonTable(doc, scope, 2026).find((row) => row.nutrient === nutrient)!;
}

function youngVines(doc: FieldDoc, scope: string): number {
  let vines = 0;
  for (const spot of youngCells(doc, 2026)) {
    const index = cellIndex(doc.vinesPerRow, spot.r, spot.v);
    if (index < 0 || index >= doc.states.length) continue;
    if (scope !== "field" && (doc.varietalIds[index] ?? "") !== scope) continue;
    vines += 1;
  }
  return vines;
}

/** Same split the plan uses: mature acres at the no-young rate, plus the baby1 pounds already in the tree. */
function expectedPlanned(mixed: FieldDoc, mature: FieldDoc, scope = "cab"): number {
  const rate = rowOf(mature, scope).plan.lbPerAc ?? 0;
  const acres = scopeSummary(mixed, scope).acres;
  const vines = youngVines(mixed, scope);
  const youngAcres = vines * cellAcres(mixed.vineFt, mixed.rowFt);
  return rate * Math.max(0, acres - youngAcres) + babyLb(BABY_N_OZ.baby1, vines);
}

function cardBetweenRateAndBar(): string {
  const src = readFileSync(new URL("../../components/field/plan-screen.tsx", import.meta.url), "utf8");
  const big = src.indexOf('className="sp-big"');
  const bar = src.indexOf("HeatStrip", big);
  assert.ok(big > 0 && bar > big);
  return src.slice(big, bar);
}

test("QF-42: one young vine on a high petiole shows the singular line", () => {
  memory();
  const doc = paintYoung(makeField("one", 2), [2]);
  saveBloom(doc, 1500, "one-n");
  const row = rowOf(doc, "cab");
  assert.equal(row.plan.youngOnly?.youngVines, 1);
  assert.equal(youngVines(doc, "cab"), 1);
  assert.ok((row.plannedLb ?? 0) > 0);
  const between = cardBetweenRateAndBar();
  assert.match(between, /youngOnlyLine\(plan\.youngOnly\.youngVines\)/);
  assert.match(between, /className="sp-quiet"/);
  assert.match(between, /plan\.youngOnly/);
});

test("QF-42: two young vines use the plural line", () => {
  memory();
  const doc = paintYoung(makeField("two", 3), [2, 3]);
  saveBloom(doc, 1500, "two-n");
  const row = rowOf(doc, "cab");
  assert.equal(row.plan.youngOnly?.youngVines, 2);
  assert.equal(youngVines(doc, "cab"), 2);
});

test("QF-42: the whole-field row shows the same young-vine count", () => {
  memory();
  const one = paintYoung(makeField("field-one", 2), [2]);
  saveBloom(one, 1500, "field-one-n");
  assert.equal(rowOf(one, "field").plan.youngOnly?.youngVines, 1);
  assert.equal(rowOf(one, "cab").plan.youngOnly?.youngVines, rowOf(one, "field").plan.youngOnly?.youngVines);

  const two = paintYoung(makeField("field-two", 3), [2, 3]);
  saveBloom(two, 1500, "field-two-n");
  assert.equal(rowOf(two, "field").plan.youngOnly?.youngVines, 2);
  assert.equal(rowOf(two, "cab").plan.youngOnly?.youngVines, 2);
});

test("QF-42: all mature high petiole stays 0 and hides the line", () => {
  memory();
  const doc = makeField("mature", 2);
  saveBloom(doc, 1500, "mature-n");
  const row = rowOf(doc, "cab");
  assert.equal(row.plannedLb, 0);
  assert.equal(row.plan.lbPerAc, 0);
  assert.equal(row.plan.youngOnly, null);
  assert.equal(youngVines(doc, "cab"), 0);
});

test("QF-42: the line stays hidden when mature N is above 0", () => {
  memory();
  const bare = paintYoung(makeField("bare", 2), [2]);
  assert.equal(rowOf(bare, "cab").plan.youngOnly, null);
  assert.ok((rowOf(bare, "cab").plan.lbPerAc ?? 0) > 0);

  const low = paintYoung(makeField("low", 2), [2]);
  saveBloom(low, 300, "low-n");
  assert.equal(rowOf(low, "cab").plan.youngOnly, null);

  const fine = paintYoung(makeField("fine", 2), [2]);
  saveBloom(fine, 800, "fine-n");
  assert.equal(rowOf(fine, "cab").plan.lbPerAc, 0);
  assert.equal(rowOf(fine, "cab").plan.basis, "Petiole says enough · fruit removal");
  assert.equal(rowOf(fine, "cab").plan.youngOnly?.youngVines, 1);

  const medium = vigor(paintYoung(makeField("med", 2), [2]), "medium", "2026-05-20T12:00:00.000Z");
  saveBloom(medium, 800, "med-n");
  const medRow = rowOf(medium, "cab");
  assert.equal(medRow.plan.lbPerAc, 17.5);
  assert.equal(medRow.plan.basis, "Vigor says medium · 17.5 lb/ac");
  assert.equal(medRow.plan.youngOnly, null);

  const own = paintYoung(makeField("own", 2), [2]);
  saveBloom(own, 1500, "own-n");
  saveSeasonTarget(own.id, 2026, "cab", "N", 22);
  const ownRow = rowOf(own, "cab");
  assert.equal(ownRow.plan.lbPerAc, 22);
  assert.equal(ownRow.plan.basis, "Your target");
  assert.equal(ownRow.plan.youngOnly, null);
});

test("QF-42: vigorous hold and P K Mg do not show the line", () => {
  memory();
  const held = vigor(paintYoung(makeField("held", 2), [2]), "vigorous", "2026-05-20T12:00:00.000Z");
  saveBloom(held, 1500, "held-n");
  const n = rowOf(held, "cab");
  assert.equal(n.plannedLb, 0);
  assert.ok(n.nHold);
  assert.equal(n.plan.youngOnly, null);
  for (const nutrient of ["P", "K", "Mg"] as const) {
    assert.equal(rowOf(held, "cab", nutrient).plan.youngOnly, null, nutrient);
  }
});

test("QF-42: planned pounds, rate, left, and the Apply figure stay on today's young math", () => {
  memory();
  const matureHigh = makeField("num-mature", 2);
  saveBloom(matureHigh, 1500, "num-mature-n");
  const one = paintYoung(makeField("num-one", 2), [2]);
  saveBloom(one, 1500, "num-one-n");
  const two = paintYoung(makeField("num-two", 3), [2, 3]);
  saveBloom(two, 1500, "num-two-n");
  const bareMature = makeField("num-bare-m", 2);
  const bareYoung = paintYoung(makeField("num-bare-y", 2), [2]);
  const lowMature = makeField("num-low-m", 2);
  saveBloom(lowMature, 300, "num-low-m");
  const lowYoung = paintYoung(makeField("num-low-y", 2), [2]);
  saveBloom(lowYoung, 300, "num-low-y");
  const fineMature = makeField("num-fine-m", 2);
  saveBloom(fineMature, 800, "num-fine-m");
  const fineYoung = paintYoung(makeField("num-fine-y", 2), [2]);
  saveBloom(fineYoung, 800, "num-fine-y");

  const highMature = rowOf(matureHigh, "cab");
  assert.equal(highMature.plannedLb, 0);
  assert.equal(highMature.plan.lbPerAc, 0);
  assert.equal(highMature.leftLb, 0);

  for (const [mixed, twin] of [[one, matureHigh], [two, makeField("num-two-m", 3)], [bareYoung, bareMature], [lowYoung, lowMature], [fineYoung, fineMature]] as const) {
    if (twin.id === "num-two-m") saveBloom(twin, 1500, "num-two-m");
    const row = rowOf(mixed, "cab");
    const expected = expectedPlanned(mixed, twin);
    assert.equal(row.plannedLb, expected, mixed.id);
    assert.equal(row.leftLb, expected, `${mixed.id} left`);
    const acres = scopeSummary(mixed, "cab").acres;
    const figures = seasonScopeFigures(mixed, "soil", "cab", 2026, row.plannedLb, row.plan.lbPerAc, "N");
    assert.equal(figures.planned, expected / acres, `${mixed.id} apply`);
  }
  assert.equal(rowOf(one, "cab").plannedLb, babyLb(BABY_N_OZ.baby1, 1));
  assert.equal(rowOf(two, "cab").plannedLb, babyLb(BABY_N_OZ.baby1, 2));
  assert.equal(rowOf(one, "cab").plan.lbPerAc, 0);
  assert.equal(rowOf(two, "cab").plan.lbPerAc, 0);
});

test("QF-42: a removal mix keeps the old young line and does not add this one", () => {
  memory();
  let doc = paintYoung(makeField("mix", 4), [4]);
  doc = withSeasonYield(doc, "cab", 2026, 4.5, "2026-01-01T00:00:00.000Z");
  const row = rowOf(doc, "cab");
  const acres = scopeSummary(doc, "cab").acres;
  const rate = row.plannedLb != null && acres > 0 ? row.plannedLb / acres : null;
  const line = planMixLine("N", row.plan, rate);
  assert.ok(row.plan.youngMix);
  assert.match(line ?? "", /1 young at 0\.5 oz/);
  assert.equal(row.plan.youngOnly, null);
});

test("QF-42: the young-only copy is only the helper, and the card calls it once under the rate", () => {
  const hits: string[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      if (name === "node_modules" || name === ".git") continue;
      const path = join(dir, name);
      if (statSync(path).isDirectory()) walk(path);
      else if (/\.(ts|tsx|css|md)$/.test(name) && readFileSync(path, "utf8").includes("Young vines only")) hits.push(path);
    }
  };
  walk("src");
  hits.sort();
  assert.deepEqual(hits, [
    "src/lib/field/season-plan.ts",
    "src/lib/field/young-vine-n-line-qf42.test.ts",
  ]);
  const plan = readFileSync("src/lib/field/season-plan.ts", "utf8");
  assert.equal(plan.split("Young vines only").length - 1, 2);
  assert.match(plan, /export function youngOnlyLine\(n: number\): string/);
  assert.match(plan, /Young vines only · \$\{n\} young vine, paced to growth goals/);
  assert.match(plan, /Young vines only · \$\{n\} young vines, paced to growth goals/);
  const between = cardBetweenRateAndBar();
  assert.equal(between.split("youngOnlyLine").length - 1, 1);
  assert.match(between, /sp-quiet/);
});
