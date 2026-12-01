import assert from "node:assert/strict";
import test from "node:test";
import { blankField, normalizeDoc } from "./doc.ts";
import { applyOp, sameLaborEntry } from "./ops.ts";
import { freshVarietal } from "./season.ts";
import { fromTransfer, toTransfer } from "./transfer.ts";
import type { FieldDoc, LaborEntry, ScoutLog } from "./types.ts";
import { seasonAge, varietalWaterShare, varietalYoung, waterSharePctFor, youngCells } from "./vine-age.ts";

const NOW = "2026-06-03T15:00:00.000Z";

function field(): FieldDoc {
  const doc = blankField({
    id: "f",
    name: "Block",
    rows: 2,
    vinesPerRow: 4,
    vineFt: 5,
    rowFt: 8,
    headlandFt: 0,
    lat: 34,
    lon: -112,
    weatherZip: null,
    now: NOW,
  });
  doc.varietals = [freshVarietal({ id: "cab", name: "Cabernet", color: "#7d9a78" })];
  return doc;
}

function replant(id: string, cells: { r: number; v: number }[], done: boolean): ScoutLog {
  return {
    id,
    kind: "replant",
    date: "2026-05-01",
    scope: "vines",
    varietalId: "cab",
    valveId: "",
    cells,
    note: "",
    photos: [],
    pest: "",
    pestOther: "",
    severityMode: "",
    incidencePct: null,
    severityPct: null,
    scale: null,
    replant: done ? "done" : "needed",
    resolvedAt: done ? "2026-06-03T15:00:00.000Z" : null,
  };
}

function plant(id: string, issueId: string | undefined, date: string, category: LaborEntry["category"] = "plant"): LaborEntry {
  return {
    id,
    date,
    task: "Plant",
    crew: 1,
    workers: "",
    hours: 2,
    category,
    varietalId: "cab",
    valveId: "",
    ...(issueId ? { issueId } : {}),
  };
}

const three = [{ r: 1, v: 1 }, { r: 1, v: 2 }, { r: 1, v: 3 }];

test("seasonAge is season minus planted season plus one", () => {
  assert.equal(seasonAge(2026, 2026), 1);
  assert.equal(seasonAge(2025, 2026), 2);
  assert.equal(seasonAge(2024, 2026), 3);
});

test("year planted alone is mature, and a saved baby class is young", () => {
  const doc = field();
  doc.varietals[0].yearPlanted = 2026;
  assert.equal(varietalYoung(doc, "cab", 2026), false);
  doc.varietals[0].ageClass = { cls: "baby1", from: 2026 };
  assert.equal(varietalYoung(doc, "cab", 2026), true);
  doc.varietals[0].yearPlanted = 2024;
  delete doc.varietals[0].ageClass;
  assert.equal(varietalYoung(doc, "cab", 2026), false);
  doc.varietals[0].yearPlanted = null;
  assert.equal(varietalYoung(doc, "cab", 2026), false);
});

test("a young varietal is treated as 100 percent without rewriting the stored share", () => {
  const doc = field();
  doc.varietals[0].yearPlanted = 2026;
  doc.varietals[0].ageClass = { cls: "baby1", from: 2026 };
  doc.varietals[0].waterSharePct = 60;
  assert.equal(varietalWaterShare(doc, "cab", 2026), 100);
  assert.equal(doc.varietals[0].waterSharePct, 60);
  assert.equal(waterSharePctFor(60, false), 60);
  assert.equal(waterSharePctFor(undefined, false), null);
});

test("youngCells follows the labor plant date for three vines, and a done issue with no labor is not young", () => {
  const doc = field();
  const cells = three;
  doc.scouts = [
    replant("need", cells, true),
    replant("bare", [{ r: 2, v: 1 }], true),
    replant("open", [{ r: 2, v: 2 }], false),
  ];
  doc.labor = [plant("hours", "need", "2026-06-03")];
  const before = JSON.stringify({ states: doc.states, scouts: doc.scouts, phenology: doc.phenology });
  assert.deepEqual(youngCells(doc, 2026), cells);
  assert.deepEqual(youngCells(doc, 2027), cells);
  assert.deepEqual(youngCells(doc, 2028), []);
  assert.equal(JSON.stringify({ states: doc.states, scouts: doc.scouts, phenology: doc.phenology }), before);
});

test("a plant entry that is deleted or not category plant does not age the vines", () => {
  const doc = field();
  doc.scouts = [replant("need", three, true)];
  doc.labor = [plant("hours", "need", "2026-06-03", "field")];
  assert.deepEqual(youngCells(doc, 2026), []);
  doc.labor = [{ ...plant("hours", "need", "2026-06-03"), deletedAt: "2026-06-04T00:00:00.000Z" }];
  assert.deepEqual(youngCells(doc, 2026), []);
});

test("a missing issueId stays unset through normalize, and a set one round-trips", () => {
  const doc = field();
  doc.labor = [plant("hours", undefined, "2026-06-03")];
  const bare = normalizeDoc(doc);
  assert.equal(bare.labor[0].issueId, undefined);
  assert.equal(Object.hasOwn(bare.labor[0], "issueId"), false);
  doc.labor = [plant("hours", "need", "2026-06-03")];
  const kept = normalizeDoc(doc);
  assert.equal(kept.labor[0].issueId, "need");
  const back = fromTransfer(toTransfer(kept), { id: "f2", now: NOW });
  assert.equal(back.labor[0].issueId, "need");
  const states = kept.states.slice();
  const wrote = applyOp(kept, {
    id: "lab",
    fieldId: kept.id,
    type: "labor.upsert",
    baseVersion: kept.version,
    entry: plant("other", "need", "2026-06-04"),
  });
  assert.equal(wrote.ok, true);
  if (!wrote.ok) return;
  assert.deepEqual(wrote.doc.states, states);
  assert.equal(wrote.doc.labor.find((entry) => entry.id === "other")?.issueId, "need");
  assert.equal(sameLaborEntry(plant("hours", "need", "2026-06-03"), plant("hours", undefined, "2026-06-03")), false);
  assert.equal(sameLaborEntry(plant("hours", undefined, "2026-06-03"), plant("hours", undefined, "2026-06-03")), true);
});
