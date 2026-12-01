import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { blankField } from "./doc.ts";
import { pickId, seasonTons } from "./harvest-picks.ts";
import { carryText, harvestView } from "./harvest-view.ts";
import { harvestTons } from "./n-report.ts";
import { planYieldChip } from "./plan-basis.ts";
import { seasonCompare } from "./season-compare.ts";
import { seasonTable } from "./season-plan.ts";
import { freshVarietal } from "./season.ts";
import { timelineRows, timelineTotals } from "./timeline.ts";
import type { FieldDoc, HarvestRecord } from "./types.ts";

// Opaque fixtures only: a throwaway field, R11's stored pick tons, and planted acres to store them. No rate table.
const CAB = "a1b50b6c-fx11";
const MER = "mer-fx11";
const DATE = "2026-10-06";
const ACRES = 0.14;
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
  Object.defineProperty(globalThis, "window", { value: { localStorage, dispatchEvent: () => true }, configurable: true });
}

function field(two = false): FieldDoc {
  const doc = blankField({
    id: "fx11-field", name: "ST4 Edge", rows: 1, vinesPerRow: two ? 2 : 1, vineFt: 6, rowFt: 10, headlandFt: 0,
    lat: 33.4, lon: -112, weatherZip: "85001", now: "2026-11-08T12:00:00.000Z",
  });
  doc.varietals = [freshVarietal({ id: CAB, name: "Cabernet Sauvignon", color: "#7a1f2b" })];
  doc.varietalIds = [CAB];
  doc.states = ["live"];
  if (two) {
    doc.varietals.push(freshVarietal({ id: MER, name: "Merlot", color: "#5a2a38" }));
    doc.varietalIds = [CAB, MER];
    doc.states = ["live", "live"];
  }
  return doc;
}

function pick(scope: string, tons: number, date = DATE, plantedAcres = ACRES): HarvestRecord {
  return { id: pickId(scope, date), date, varietalId: scope, tons, plantedAcres, plantedVines: 100 };
}

/** Every on-screen harvest total for one scope and season. */
function shown(doc: FieldDoc, scopeId: string, season = 2026) {
  const rows = timelineRows(doc, scopeId, season);
  return {
    header: timelineTotals(rows, "gal", { doc, scopeId, season }).tons,
    footer: harvestView(doc, scopeId, season).total,
    chip: planYieldChip(doc, scopeId, season, quiet),
    compare: seasonCompare({ doc, scopeId, season, other: season - 1 }).yield.left,
  };
}

function same(view: ReturnType<typeof shown>, text: string) {
  assert.equal(view.header, text, "Data header");
  assert.equal(view.footer, text, "harvest footer");
  assert.equal(view.chip.sub, text, "Plan Yield chip");
  assert.equal(view.compare, text, "season compare Yield");
}

test("FX-11 A1 R11 overlap: both picks 0.964 t show 0.96 t, not 1.9 t", () => {
  const doc = field();
  doc.harvests = [pick("", 0.964), pick(CAB, 0.964)];
  const rows = timelineRows(doc, "field", 2026).filter((row) => row.type === "harvest");
  assert.equal(rows.length, 2, "the feed still lists both picks");
  const view = shown(doc, "field");
  same(view, "0.96 t");
  assert.equal(view.chip.name, "Yield 2026");
  for (const text of [view.header, view.footer, view.chip.sub, view.compare]) {
    assert.notEqual(text, "1.9 t");
    assert.notEqual(text, "1.93 t");
  }
  assert.equal(seasonTons(doc, "field", 2026), 0.964);
  assert.equal(harvestTons(doc, "field", 2026), 0.964);
  assert.equal(view.header, carryText(seasonTons(doc, "field", 2026)!));
  // Data's header strip is wired to the same scope and season (data-landing.tsx can't load under Node).
  const landing = readFileSync(new URL("../../components/field/data-landing.tsx", import.meta.url), "utf8");
  assert.match(landing, /timelineTotals\(allRows, settings\.volumeUnit, \{ doc, scopeId, season \}\)/);
  assert.doesNotMatch(landing, /timelineTotals\(allRows, settings\.volumeUnit\)/);
});

test("FX-11 A2 mismatch: Whole field 7 t/ac vs Cab 5 t/ac shows the Cab total everywhere, and it is what dosing reads", () => {
  memory();
  const doc = field();
  doc.harvests = [pick("", 0.98), pick(CAB, 0.7)];
  const view = shown(doc, "field");
  same(view, "0.7 t");
  for (const text of [view.header, view.footer, view.chip.sub, view.compare]) {
    assert.notEqual(text, "0.98 t", "not the Whole field pick");
    assert.notEqual(text, "1.68 t", "not the plain sum");
  }
  assert.equal(seasonTons(doc, "field", 2026), 0.7);
  assert.equal(view.header, carryText(seasonTons(doc, "field", 2026)!));
  assert.equal(shown(doc, "field", 2027).chip.sub, "0.7 t", "next season's prior-year chip too");
  // Dosing for 2027 reads this harvest through the Planned path (seasonTable → planYield). It is the Cab rate, not the field pick's.
  const dosing = seasonTable(doc, "field", 2027).find((row) => row.nutrient === "K")!;
  assert.equal(dosing.plan.yieldLabel, "from 2026 harvest");
  assert.ok(Math.abs(dosing.plan.yieldTons! - 0.7 / ACRES) < 1e-9, `dosing t/ac ${dosing.plan.yieldTons}`);
  assert.ok(Math.abs(dosing.plan.yieldTons! - 0.98 / ACRES) > 1, "not the Whole field rate");
  // The tons on screen are the tons dosing used: its t/ac times the Cab planted acres.
  assert.ok(Math.abs(dosing.plan.yieldTons! * ACRES - seasonTons(doc, "field", 2026)!) < 1e-9);
});

test("FX-11 A3 Whole-field-only still counts", () => {
  const doc = field();
  doc.harvests = [pick("", 0.964)];
  same(shown(doc, "field"), "0.96 t");
  assert.equal(shown(doc, "field").header, carryText(seasonTons(doc, "field", 2026)!));
  // A varietal pick in another season does not hide this season's Whole field pick.
  doc.harvests.push(pick(CAB, 0.5, "2025-09-20"));
  same(shown(doc, "field"), "0.96 t");
  const empty = field();
  const none = shown(empty, "field");
  assert.equal(none.header, "—");
  assert.equal(none.footer, "—");
  assert.equal(none.compare, "—");
  assert.equal(none.chip.sub, "not saved");
});

test("FX-11 A4 varietal picks add when there is no field pick, and a varietal scope stays its own", () => {
  const doc = field(true);
  doc.harvests = [pick(CAB, 0.4), pick(MER, 0.3)];
  same(shown(doc, "field"), "0.7 t");
  doc.harvests.push(pick("", 2));
  same(shown(doc, "field"), "0.7 t");
  const cab = shown(doc, CAB);
  assert.equal(cab.header, "0.4 t");
  assert.equal(cab.chip.sub, "0.4 t");
  assert.equal(cab.compare, "0.4 t");
  assert.equal(cab.footer, "0.7 t", "the sheet footer always totals the whole field");
  assert.equal(timelineRows(doc, CAB, 2026).filter((row) => row.type === "harvest").length, 1);
});

test("FX-11 B1 sheet and feed row tons match the footer digits", () => {
  const doc = field();
  doc.harvests = [pick(CAB, 0.964)];
  const view = harvestView(doc, "field", 2026);
  assert.equal(view.groups[0]!.picks[0]!.tons, "0.96");
  assert.equal(view.total, "0.96 t");
  assert.equal(`${view.groups[0]!.picks[0]!.tons} t`, view.total);
  const feed = timelineRows(doc, "field", 2026).find((row) => row.type === "harvest")!;
  assert.equal(feed.right, "0.96 t");
  doc.harvests = [pick(CAB, 2.1)];
  assert.equal(harvestView(doc, "field", 2026).groups[0]!.picks[0]!.tons, "2.1");
  doc.harvests = [pick(CAB, 3)];
  assert.equal(harvestView(doc, "field", 2026).groups[0]!.picks[0]!.tons, "3");
  assert.equal(timelineRows(doc, "field", 2026).find((row) => row.type === "harvest")!.right, "3 t");
});
