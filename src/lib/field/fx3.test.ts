import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { blankField } from "./doc.ts";
import { localDayOf, movementDay, sortByMovementDay } from "./local-day.ts";
import { applyOp } from "./ops.ts";
import { freshVarietal } from "./season.ts";
import { testHistory } from "./test-history.ts";
import type { FieldDoc, Op } from "./types.ts";

// Same localStorage shim as fx1.test.ts / fx2.test.ts.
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
const PHX = 420; // UTC-7, same sign as Date#getTimezoneOffset
const AKL = -780; // UTC+13
type VigorRow = NonNullable<FieldDoc["vigor"]>[number];

function at(minute: number): string {
  return new Date(Date.UTC(2026, 4, 20, 12, minute)).toISOString();
}

// Same fixture as fx1.test.ts (copied, not imported: importing a test file re-runs its tests).
function step(doc: FieldDoc | null, op: Op | null): FieldDoc {
  if (!op) throw new Error("expected an op");
  const next = applyOp(doc, op);
  if (!next.ok) throw new Error(`${op.type}: ${next.reason}`);
  return next.doc;
}
function vineyard(): FieldDoc {
  const seed = blankField({
    id: F, name: "Block", rows: 2, vinesPerRow: 2, vineFt: 6, rowFt: 10, headlandFt: 0,
    lat: 34, lon: -120, elevationFt: 100, weatherZip: "93446", timezone: "America/Los_Angeles", property: "Ranch", now: "2026-03-01T12:00:00.000Z",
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
// A vigor record shaped like the stage-bar write (fa4 21144-21157).
function vigorRow(id: string, season: number, vigor: "weak" | "medium" | "vigorous", savedAt: string): VigorRow {
  return { id, varietalId: "cab", season, date: "2026-11-17", read: "bloom", vigor, tips: null, laterals: null, canopy: null, photos: [], note: "", savedAt };
}

test("FX-3 1: localDayOf gives the device-local day of a stamped timestamp", () => {
  assert.equal(localDayOf("2026-11-18T04:05:00.000Z", PHX), "2026-11-17");
  assert.equal(localDayOf("2026-11-18T04:05:00+00:00", PHX), "2026-11-17");
  assert.equal(localDayOf("2026-11-18T04:05:00.000Z", AKL), "2026-11-18");
  assert.equal(localDayOf("2026-11-17T20:00:00.000Z", AKL), "2026-11-18");
  // Never Date.parse a date-only or zone-less string.
  assert.equal(localDayOf("2026-11-18", PHX), "2026-11-18");
  assert.equal(localDayOf("2026-11-18T04:05", PHX), "2026-11-18");
  assert.equal(localDayOf("not a date", PHX), "not a date");
  assert.equal(localDayOf("", PHX), "");
  assert.equal(localDayOf(undefined, PHX), "");
  assert.equal(localDayOf(null, PHX), "");
});

test("FX-3 2: a late-evening Used row shows the local day; the stored row is untouched", () => {
  const used = {
    id: "u1", productId: "sop", type: "Used", quantity: -99.3, unit: "lb", date: "2026-11-18",
    sourceId: "adb5a210", sourceLabel: "Apply send adb5a2", updatedAt: "2026-11-18T05:05:00.000Z",
  };
  const before = JSON.stringify(used);
  assert.equal(movementDay(used, PHX), "2026-11-17");
  assert.equal(movementDay(used, AKL), "2026-11-18");
  assert.equal(JSON.stringify(used), before);
});

test("FX-3 3: old or later-edited rows keep their stored date", () => {
  assert.equal(movementDay({ date: "2026-11-17", updatedAt: "2026-11-19T01:00:00.000Z" }, PHX), "2026-11-17");
  assert.equal(movementDay({ date: "2026-11-17" }, PHX), "2026-11-17");
  assert.equal(movementDay({ date: "2026-11-17", updatedAt: null }, PHX), "2026-11-17");
  assert.equal(movementDay({ date: "2026-11-17", updatedAt: "garbage" }, PHX), "2026-11-17");
});

test("FX-3 4: the Log order follows the shown day, not the stored day", () => {
  const counted = { id: "c", date: "2026-11-16" };
  const late = { id: "u1", date: "2026-11-18", updatedAt: "2026-11-18T05:05:00.000Z" }; // 10:05 PM Nov 17 Phoenix
  const received = { id: "r", date: "2026-11-17", updatedAt: "2026-11-17T20:00:00.000Z" }; // 1 PM Nov 17
  const morning = { id: "m", date: "2026-11-18", updatedAt: "2026-11-18T15:00:00.000Z" }; // 8 AM Nov 18
  const rows = [counted, late, received, morning];
  const sorted = sortByMovementDay(rows, PHX);
  // Stored-date order would keep u1 ahead of m (same stored day); shown-day order puts m first.
  assert.deepEqual(sorted.map((r) => r.id), ["m", "u1", "r", "c"]);
  assert.deepEqual(sorted.map((r) => movementDay(r, PHX)), ["2026-11-18", "2026-11-17", "2026-11-17", "2026-11-16"]);
  assert.deepEqual(rows.map((r) => r.id), ["c", "u1", "r", "m"]);
});

test("FX-3 5: the history views use the helper (source check)", () => {
  const src = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
  const files: string[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const path = join(dir, name);
      if (statSync(path).isDirectory()) walk(path);
      else if (/\.(ts|tsx)$/.test(name) && !/\.test\.tsx?$/.test(name)) files.push(path);
    }
  };
  walk(src);
  const hits = (re: RegExp) => files.filter((file) => re.test(readFileSync(file, "utf8")));
  assert.deepEqual(hits(/formatDay\(\s*[\w.?]*resolvedAt\s*\)/), []);
  assert.deepEqual(hits(/formatDay\(\s*[\w.?]*(created_at|deletedAt)\.slice\(0,\s*10\)\s*\)/), []);
  assert.deepEqual(hits(/\(\s*[\w.?]*completedAt\s*\?\?\s*[\w.?]*updatedAt\s*\)\.slice\(0,\s*10\)/), []);
  const log = hits(/Counted: "COUNT"/);
  assert.equal(log.length, 1, "exactly one Stock log file");
  const text = readFileSync(log[0]!, "utf8");
  assert.ok(text.includes("sortByMovementDay("));
  assert.ok(text.includes("formatDay(movementDay("));
  assert.ok(!/formatDay\(\s*\w+\.date\s*\)/.test(text), "the Log no longer prints the stored day");
});

test('FX-3 6: "Crop says" follows the selected season', () => {
  let doc = vineyard();
  doc = step(doc, { id: "u26", fieldId: F, type: "vigor.upsert", baseVersion: doc.version, record: vigorRow("v26", 2026, "vigorous", at(1)) });
  doc = step(doc, { id: "u27", fieldId: F, type: "vigor.upsert", baseVersion: doc.version, record: vigorRow("v27", 2027, "weak", at(2)) });
  const vigor0 = JSON.stringify(doc.vigor);
  const cab = (season: number) => testHistory(doc, "field", season).find((card) => card.id === "cab");
  assert.equal(cab(2026)?.line, "Crop says vigorous · 1 test");
  assert.equal(cab(2026)?.count, 1);
  assert.equal(cab(2027)?.line, "Crop says weak · 2 tests");
  assert.equal(cab(2027)?.count, 2);
  assert.equal(cab(2025)?.count, 0);
  assert.equal(cab(2025)?.line, null);
  assert.equal(JSON.stringify(doc.vigor), vigor0);
});
