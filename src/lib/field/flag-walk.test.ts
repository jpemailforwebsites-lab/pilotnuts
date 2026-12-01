import assert from "node:assert/strict";
import test from "node:test";
import { blankField, normalizeDoc } from "./doc.ts";
import { archiveFlagWalkOp, normalizeNutrientTags, restoreFlagWalkOp, savedFlagReports } from "./flag-walk.ts";
import { applyOp } from "./ops.ts";
import { cleanScout, normalizeScouts } from "./season.ts";
import type { FieldDoc, ScoutLog } from "./types.ts";
import { flagCards, filterFlagCards, flagCountLine, reportCountLine, reportList, reportQuery } from "./data-reports.ts";

function flag(id: string, note: string, date: string, extra: Partial<ScoutLog> = {}): ScoutLog {
  return {
    id,
    kind: "event",
    date,
    scope: "vines",
    varietalId: "",
    valveId: "",
    cells: [{ r: 1, v: 1 }],
    note,
    photos: [],
    pest: "",
    pestOther: "flag_walk",
    severityMode: "",
    incidencePct: null,
    severityPct: null,
    scale: null,
    replant: "",
    season: 2026,
    ...extra,
  };
}

function field(): FieldDoc {
  return blankField({
    id: "r6",
    name: "Flag Test",
    rows: 2,
    vinesPerRow: 3,
    vineFt: 6,
    rowFt: 8,
    headlandFt: 12,
    lat: 33.4,
    lon: -112.2,
    weatherZip: "89084",
    timezone: "America/Phoenix",
    now: "2026-11-17T12:00:00.000Z",
  });
}

test("normalizeNutrientTags keeps the eight keys in order and drops unknowns", () => {
  assert.deepEqual(normalizeNutrientTags(["K", "x", "Mg", "N", "K", "Ca"]), ["N", "K", "Mg"]);
  assert.equal(normalizeNutrientTags([]), undefined);
  assert.equal(normalizeNutrientTags(undefined), undefined);
  assert.equal(normalizeNutrientTags(["foo"]), undefined);
});

test("savedFlagReports keeps tags when present and omits the key when untagged", () => {
  const scouts = [
    flag("a", "Leaf yellowing check", "2026-11-17", { nutrientTags: ["Mg", "K", "junk"] }),
    flag("b", "Downy mildew check", "2026-11-16"),
    flag("c", "Hidden", "2026-11-18", { archived: true, nutrientTags: ["N"] }),
  ];
  const out = savedFlagReports(scouts);
  assert.deepEqual(out.map((row) => row.id), ["a", "b"]);
  assert.deepEqual(out[0]?.tags, ["K", "Mg"]);
  assert.equal(out[0]?.name, "Leaf yellowing check");
  assert.equal("tags" in (out[1] ?? {}), false);
});

test("archive and restore keep nutrient tags", () => {
  const log = flag("x", "Walk", "2026-11-17", { nutrientTags: ["N", "Fe"] });
  const archived = archiveFlagWalkOp("f", 1, log, "op1").log;
  assert.deepEqual(archived.nutrientTags, ["N", "Fe"]);
  assert.equal(archived.archived, true);
  const restored = restoreFlagWalkOp("f", 2, archived, "op2").log;
  assert.deepEqual(restored.nutrientTags, ["N", "Fe"]);
  assert.equal(restored.archived, undefined);
});

test("cleanScout and normalizeScouts keep tags, season, and archived", () => {
  const kept = cleanScout(flag("live", "Live", "2026-11-14", { nutrientTags: ["Mg", "junk", "K"], archived: true }));
  assert.deepEqual(kept.nutrientTags, ["K", "Mg"]);
  assert.equal(kept.season, 2026);
  assert.equal(kept.archived, true);
  const cleared = cleanScout(flag("empty", "Empty", "2026-11-14", { nutrientTags: [] }));
  assert.equal("nutrientTags" in cleared, false);
  assert.equal(cleared.season, 2026);
  const junk = cleanScout(flag("junk", "Junk", "2026-11-14", { nutrientTags: ["Ca", "S"] }));
  assert.equal("nutrientTags" in junk, false);

  const bad = flag("bad", "Bad", "2026-11-14");
  (bad as { nutrientTags?: unknown }).nutrientTags = "N";
  const loaded = normalizeScouts([
    flag("live", "Live", "2026-11-14", { nutrientTags: ["Fe", "B", "nope"], archived: true }),
    bad,
  ]);
  assert.deepEqual(loaded[0]?.nutrientTags, ["B", "Fe"]);
  assert.equal(loaded[0]?.archived, true);
  assert.equal(loaded[0]?.season, 2026);
  assert.equal("nutrientTags" in (loaded[1] ?? {}), false);
});

test("scout.upsert keeps nutrient tags through apply and a reload", () => {
  const doc = field();
  const log = flag("walk", "Leaf yellowing check", "2026-11-17", { nutrientTags: ["K", "Mg", "Ca"] });
  const saved = applyOp(doc, { id: "up", fieldId: doc.id, type: "scout.upsert", baseVersion: doc.version, log });
  assert.equal(saved.ok, true);
  if (!saved.ok) return;
  assert.deepEqual(saved.doc.scouts.find((item) => item.id === "walk")?.nutrientTags, ["K", "Mg"]);
  const reloaded = normalizeDoc(JSON.parse(JSON.stringify(saved.doc)));
  assert.deepEqual(reloaded.scouts.find((item) => item.id === "walk")?.nutrientTags, ["K", "Mg"]);
  const rows = savedFlagReports(reloaded.scouts);
  assert.deepEqual(rows[0]?.tags, ["K", "Mg"]);
  const plain = savedFlagReports([flag("plain", "Downy mildew check", "2026-11-16")]);
  assert.equal("tags" in (plain[0] ?? {}), false);
});

function cardsDoc(): FieldDoc {
  const doc = blankField({
    id: "flags",
    name: "Flag Test",
    rows: 4,
    vinesPerRow: 30,
    vineFt: 6,
    rowFt: 8,
    headlandFt: 12,
    lat: 33.4,
    lon: -112.2,
    weatherZip: "89084",
    timezone: "America/Phoenix",
    now: "2026-11-17T12:00:00.000Z",
  });
  doc.scouts = [
    flag("y", "Leaf yellowing check", "2026-11-17", {
      nutrientTags: ["K", "Mg"],
      cells: [{ r: 1, v: 1 }, { r: 1, v: 2 }, { r: 1, v: 3 }],
    }),
    flag("m", "Downy mildew check", "2026-11-16"),
  ];
  return doc;
}

function cardsQuery(doc: FieldDoc) {
  return reportQuery({
    doc,
    labor: [],
    scopeId: "field",
    season: 2026,
    today: "2026-11-17",
    rangeMode: "season",
    range: { start: "2026-01-01", end: "2026-12-31" },
    reports: [],
    jars: [],
    movements: [],
    bottles: [],
  });
}

test("flagCards keeps tags without changing the walk name", () => {
  const cards = flagCards(cardsQuery(cardsDoc()));
  const yellow = cards.find((card) => card.name === "Leaf yellowing check");
  const mildew = cards.find((card) => card.name === "Downy mildew check");
  assert.ok(yellow);
  assert.ok(mildew);
  assert.deepEqual(yellow.tags, ["K", "Mg"]);
  assert.equal("tags" in mildew, false);
  assert.equal(yellow.name, "Leaf yellowing check");
});

test("filterFlagCards is an OR filter and the count follows it", () => {
  const query = cardsQuery(cardsDoc());
  const cards = flagCards(query);
  assert.equal(filterFlagCards(cards, []).length, 2);
  const mg = filterFlagCards(cards, ["Mg"]);
  assert.deepEqual(mg.map((card) => card.name), ["Leaf yellowing check"]);
  assert.deepEqual(filterFlagCards(cards, ["Mg", "K"]).map((card) => card.name), ["Leaf yellowing check"]);
  assert.equal(filterFlagCards(cards, ["Zn"]).length, 0);
  assert.equal(filterFlagCards(cards, ["N"]).some((card) => card.name === "Downy mildew check"), false);
  assert.equal(flagCountLine(mg), "1 walk · 3 vines");
  assert.equal(flagCountLine(cards), reportList(query).find((row) => row.id === "flags")?.line);
  assert.equal(reportCountLine("flags", flagCountLine([])), "");
});

