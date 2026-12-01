import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { reportQuery, testItems } from "./data-reports.ts";
import { blankField } from "./doc.ts";
import { applyOp } from "./ops.ts";
import { reportsFor, saveReport, type LabReport, type LabResult } from "./plan-evidence.ts";
import { freshVarietal } from "./season.ts";
import { buildSnapshotPayload } from "./snapshot-payload.ts";
import { testHistory } from "./test-history.ts";
import { timelineRows } from "./timeline.ts";
import type { FieldDoc, Op } from "./types.ts";
import { formatDay } from "./units.ts";

// Same localStorage shim as fx1.test.ts / dq2.test.ts (copied, not imported: importing a test file re-runs its tests).
const store = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", {
  configurable: true,
  value: {
    getItem: (key: string) => (store.has(key) ? store.get(key)! : null),
    setItem: (key: string, value: string) => { store.set(key, String(value)); },
    removeItem: (key: string) => { store.delete(key); },
    clear: () => { store.clear(); },
    key: (index: number) => [...store.keys()][index] ?? null,
    get length() { return store.size; },
  },
});

const F = "5e6fd41f-d5b6-4be9-9471-cda2bb29bff3";
const LAT = 34;
const DAY = "2026-11-17";

// dq2.test.ts L2 rows, unchanged (stress/plan.md). Nothing below asserts on them.
const L2: LabResult[] = [
  { nutrient: "K", value: "0.8", unit: "%" },
  { nutrient: "P", value: "0.20", unit: "%" },
  { nutrient: "Mg", value: "0.45", unit: "%" },
  { nutrient: "B", value: "20", unit: "ppm" },
  { nutrient: "Zn", value: "12", unit: "ppm" },
  { nutrient: "Mn", value: "50", unit: "ppm" },
];

// Copy of dq2.test.ts lab().
function lab(id: string, over: Partial<LabReport> = {}, season: number | null = 2026): LabReport {
  const report: LabReport = {
    id,
    fieldId: F,
    scopeId: "field",
    kind: "tissue",
    tissue: "petiole",
    timing: "bloom",
    date: "2026-05-28",
    lab: "ST1 Petiole Bloom S1",
    method: "",
    depth: "",
    fileName: "",
    fileData: "",
    results: L2.map((row) => ({ ...row })),
    savedAt: "2026-11-17T20:00:00.000Z",
    ...over,
  };
  if (season != null) report.season = season;
  return report;
}

// Copy of fx1.test.ts step()/vineyard() (Cab on row 1, lat 34, northern).
function step(doc: FieldDoc | null, op: Op | null): FieldDoc {
  if (!op) throw new Error("expected an op");
  const next = applyOp(doc, op);
  if (!next.ok) throw new Error(`${op.type}: ${next.reason}`);
  return next.doc;
}
function vineyard(): FieldDoc {
  const seed = blankField({
    id: F, name: "Block", rows: 2, vinesPerRow: 2, vineFt: 6, rowFt: 10, headlandFt: 0,
    lat: LAT, lon: -120, elevationFt: 100, weatherZip: "93446", timezone: "America/Los_Angeles", property: "Ranch", now: "2026-03-01T12:00:00.000Z",
  });
  seed.acresOverride = 0.65;
  let doc = step(null, { id: "create", fieldId: F, type: "field.create", doc: seed, baseVersion: 0 });
  doc = step(doc, {
    id: "va", fieldId: F, type: "varietal.create", baseVersion: 0,
    varietal: freshVarietal({ id: "cab", name: "Cabernet", color: "#7a1f2b" }),
    cells: [{ r: 1, v: 1, before: "" }, { r: 1, v: 2, before: "" }],
  });
  for (let i = 0; i < doc.states.length; i += 1) if (doc.states[i] !== "black") doc.states[i] = "live";
  return doc;
}

// The R10 probe: a soil lab saved on Season 2027 with a 2026 sample date, plus the same lab with no season.
const soil = { scopeId: "field", kind: "soil", tissue: "", timing: "", date: DAY } as const;
store.clear();
saveReport(lab("fx5-p27", { ...soil, lab: "FX-5 season probe" }, 2027), LAT);
saveReport(lab("fx5-p0", { ...soil, lab: "FX-5 no season" }, null), LAT);
const doc = vineyard();
const reports = reportsFor(F, "field");
const before = JSON.stringify(reports);

const labIds = (season: number) =>
  timelineRows(doc, "field", season, { reports })
    .filter((row) => row.type === "test" && row.id.startsWith("lab:"))
    .map((row) => row.id);
const items = (season: number) => testItems(reportQuery({ doc, scopeId: "field", season, today: "2026-11-18", reports }));
const wholeField = (season: number) => testHistory(doc, "field", season, { reports }).find((card) => card.id === "");

test("FX-5 1 Timeline All follows the stored season", () => {
  assert.equal(reports.length, 2);
  assert.deepEqual(labIds(2026), ["lab:fx5-p0"]);
  assert.deepEqual(labIds(2027), ["lab:fx5-p27"]);
  const row = timelineRows(doc, "field", 2027, { reports }).find((item) => item.id === "lab:fx5-p27");
  assert.equal(row?.date, DAY);
  assert.equal(row?.right, "Lab");
});

test("FX-5 2 No-season labs keep the old rule", () => {
  assert.equal(labIds(2025).includes("lab:fx5-p0"), false);
  assert.equal(labIds(2027).includes("lab:fx5-p0"), false);
  assert.equal(labIds(2026).includes("lab:fx5-p0"), true);
  assert.deepEqual(labIds(2025), []);
});

test("FX-5 3 Test history report follows the stored season", () => {
  const ids26 = items(2026).map((row) => row.id);
  const ids27 = items(2027).map((row) => row.id);
  assert.ok(ids26.includes("lab:fx5-p0"));
  assert.ok(!ids26.includes("lab:fx5-p27"));
  assert.ok(ids27.includes("lab:fx5-p27"));
  assert.ok(!ids27.includes("lab:fx5-p0"));
  const probe = items(2027).find((row) => row.id === "lab:fx5-p27");
  assert.equal(probe?.when, formatDay(DAY));
  assert.equal(probe?.title, "FX-5 season probe");
});

test("FX-5 4 All and Tests agree", () => {
  // Tests is cumulative: a reading counts in every season >= its own. The whole-field card has id "".
  assert.equal(wholeField(2026)?.count, labIds(2026).length);
  assert.equal(wholeField(2026)?.count, 1);
  assert.equal(wholeField(2027)?.count, new Set([...labIds(2026), ...labIds(2027)]).size);
  assert.equal(wholeField(2027)?.count, 2);
  assert.equal(wholeField(2025), undefined);
  assert.deepEqual(labIds(2025), []);
});

test("FX-5 5 Snapshot unchanged", () => {
  const s26 = buildSnapshotPayload(doc, null, 2026);
  assert.equal(s26.labIds.soil, "fx5-p0");
  assert.deepEqual(s26.labs.map((row) => row.id), ["fx5-p0"]);
  const s27 = buildSnapshotPayload(doc, null, 2027);
  assert.equal(s27.labIds.soil, "fx5-p27");
  assert.deepEqual(s27.labs.map((row) => row.id), ["fx5-p27"]);
});

test("FX-5 6 Season chips use labSeason (source check) and nothing stored changed", () => {
  const src = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
  const read = (path: string) => readFileSync(resolve(src, path), "utf8");
  // The text between `start` and the next `end`: one loop's body.
  const between = (text: string, start: string, end: string, from = 0): string[] => {
    const out: string[] = [];
    let at = text.indexOf(start, from);
    while (at >= 0) {
      const stop = text.indexOf(end, at + start.length);
      assert.ok(stop > at, `no ${end} after ${start}`);
      out.push(text.slice(at, stop));
      at = text.indexOf(start, stop);
    }
    return out;
  };
  const landing = read("components/field/data-landing.tsx");
  assert.ok(landing.includes("compareYear") && landing.includes("reportsFor("));
  const loops = between(landing, "of evidence.reports)", "of evidence.jars)");
  assert.equal(loops.length, 2, "the season-chip loop and the compare-list loop");
  for (const loop of loops) {
    assert.ok(/\b(labSeason|reportSeason)\(/.test(loop), loop);
    assert.ok(!loop.includes("seasonOf("), loop);
  }
  const timeline = read("lib/field/timeline.ts");
  const labRows = between(timeline, "function labRows(", "function jarRows(");
  assert.equal(labRows.length, 1);
  assert.ok(/\b(labSeason|reportSeason)\(/.test(labRows[0]!));
  assert.ok(!labRows[0]!.includes("seasonOf("));
  const reportsFile = read("lib/field/data-reports.ts");
  assert.ok(reportsFile.includes("export function testItems("));
  const labLoop = between(reportsFile, "of query.reports)", "of query.jars)", reportsFile.indexOf("export function testItems("));
  assert.equal(labLoop.length, 1);
  assert.ok(/\b(labSeason|reportSeason)\(/.test(labLoop[0]!));
  assert.ok(!labLoop[0]!.includes("seasonOf("));
  assert.equal(JSON.stringify(reports), before);
  assert.equal(JSON.stringify(reportsFor(F, "field")), before);
});
