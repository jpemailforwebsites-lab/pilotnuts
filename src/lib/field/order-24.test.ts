import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { blankField, normalizeDoc } from "./doc.ts";
import { displayAcres, fieldAcres, formatFixed, planAcres } from "./math.ts";
import { planYieldChip, theoryAcres } from "./plan-basis.ts";
import { formatPlanShown, planMixLine, saveSeasonYieldEntry, scopeSummary, seasonTable, seasonYieldEntry, typedYieldTons } from "./season-plan.ts";
import type { FieldDoc } from "./types.ts";

const AT = "2026-11-15T12:00:00.000Z";
const quiet = { soilRetestYears: null };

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
}

function stress(): FieldDoc {
  const doc = blankField({
    id: "stress",
    name: "Stress Farm",
    rows: 20,
    vinesPerRow: 30,
    vineFt: 6,
    rowFt: 10,
    headlandFt: 12,
    lat: 33.4,
    lon: -112,
    weatherZip: "85001",
    now: AT,
  });
  doc.states = Array.from({ length: 600 }, (_, index) => (index < 25 ? "live" : index < 35 ? "baby" : "vacant"));
  const planted: Record<string, number> = {};
  for (let index = 25; index < 35; index += 1) planted[String(index)] = 2026;
  doc.plantedSeason = planted;
  doc.varietals = [];
  return doc;
}

function rates(doc: FieldDoc) {
  const acres = scopeSummary(doc, "field").acres;
  const rows = seasonTable(doc, "field", 2026);
  const cell = (nutrient: "N" | "P" | "K" | "Mg") => {
    const row = rows.find((item) => item.nutrient === nutrient)!;
    return {
      rate: formatPlanShown(row.plan.lbPerAc, nutrient),
      line: planMixLine(nutrient, row.plan, acres > 0 && row.plannedLb != null ? row.plannedLb / acres : null),
    };
  };
  return { acres, N: cell("N"), P: cell("P"), K: cell("K"), Mg: cell("Mg") };
}

test("a 0-varietal Stress Farm keeps label acres, planted plan acres, and a field-level 4.5 t", () => {
  memory();
  const doc = stress();
  assert.equal(doc.varietals.length, 0);
  assert.equal(formatFixed(fieldAcres(doc), 2), "0.83");
  assert.equal(formatFixed(displayAcres(doc).acres, 2), "1.05");
  assert.equal(displayAcres(doc).override, false);
  assert.equal(formatFixed(planAcres(doc), 2), "1.05");
  assert.equal(formatFixed(theoryAcres(doc, "field"), 2), "1.05");
  assert.equal(formatFixed(scopeSummary(doc, "field").acres, 2), "1.05");
  const summary = readFileSync(new URL("../../components/field/use-book.ts", import.meta.url), "utf8");
  const label = summary.slice(summary.indexOf("export function fieldSummary"), summary.indexOf("function normList"));
  assert.match(label, /displayAcres\(doc\)/);
  assert.match(label, /est\./);
  assert.doesNotMatch(label, /fieldAcres/);
  const setup = readFileSync(new URL("../../components/field/book-pages.tsx", import.meta.url), "utf8");
  assert.match(setup, /displayAcres\(\{ \.\.\.field, acresOverride: null/);
  assert.match(setup, /est\./);
  const plan = readFileSync(new URL("../../components/field/plan-screen.tsx", import.meta.url), "utf8");
  assert.match(plan, /est\."/);
  assert.doesNotMatch(plan, /\} planted|ac planted/);

  doc.yieldMigrated = true;
  saveSeasonYieldEntry(doc.id, 2026, "field", 4.5);
  const before = structuredClone(doc);
  const shown = rates(doc);
  assert.equal(typedYieldTons(doc, "field", 2026), 4.5);
  assert.equal(doc.lastYield, before.lastYield);
  assert.equal(seasonYieldEntry(doc.id, 2026, "field"), 4.5);
  assert.equal(planYieldChip(doc, "field", 2026, quiet).name, "Yield 2025");
  assert.equal(planYieldChip(doc, "field", 2026, quiet).sub, "4.5 t");
  assert.equal(formatFixed(shown.acres, 2), "1.05");
  assert.deepEqual(
    { N: shown.N.rate, P: shown.P.rate, K: shown.K.rate, Mg: shown.Mg.rate },
    { N: "12.7", P: "2.7", K: "26.6", Mg: "0.89" },
  );
  assert.equal(shown.N.line, "4.5 × 2.8 = 12.6 on 25 vines · 10 young at 0.5 oz · 12.7 lb/ac");

  const bare = stress();
  bare.yieldMigrated = true;
  const loose = bare as unknown as { lastYield: Record<string, number> };
  loose.lastYield = { "2026": 4.5 };
  const kept = normalizeDoc(bare);
  assert.equal(kept.lastYield?.["2026"]?.tons, 4.5);
  assert.equal(typedYieldTons(kept, "field", 2026), 4.5);
  assert.equal(rates(kept).N.rate, "12.7");

  doc.lastYield = { "2026": { tons: 6, savedAt: "2026-11-01T00:00:00.000Z" } };
  const moved = rates(doc);
  assert.deepEqual(
    { N: moved.N.rate, P: moved.P.rate, K: moved.K.rate, Mg: moved.Mg.rate },
    { N: "16.9", P: "3.6", K: "35.5", Mg: "1.2" },
  );
  assert.equal(seasonYieldEntry(doc.id, 2026, "field"), 4.5);
});
