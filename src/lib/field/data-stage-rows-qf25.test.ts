import assert from "node:assert/strict";
import test from "node:test";
import { blankField } from "./doc.ts";
import { applyOp } from "./ops.ts";
import { freshVarietal } from "./season.ts";
import { timelineRows } from "./timeline.ts";
import { absorbRemoteStages, readStageLog, tombstoneStages, upsertStages, type StageRecord } from "./stage-log.ts";
import { liveStageRecords, planStageMove, stageRecordId } from "./stage-keys.ts";
import type { FieldDoc } from "./types.ts";

const store = new Map<string, string>();
const memory = {
  getItem: (key: string) => store.get(key) ?? null,
  setItem: (key: string, value: string) => { store.set(key, String(value)); },
  removeItem: (key: string) => { store.delete(key); },
  clear: () => { store.clear(); },
  key: (i: number) => [...store.keys()][i] ?? null,
  get length() { return store.size; },
};

function withLog(run: () => void) {
  const previous = globalThis.localStorage;
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: memory });
  store.clear();
  try {
    run();
  } finally {
    Object.defineProperty(globalThis, "localStorage", { configurable: true, value: previous });
  }
}

const NOW = "2026-05-20T12:00:00.000Z";
const SEASON = 2026;
const RAIL = ["Dormant", "Budbreak", "Shoot", "Bloom", "Set", "Lag", "Veraison", "Harvest", "Post"];

function field(): FieldDoc {
  return blankField({
    id: "qa-f", name: "QA Otter", rows: 2, vinesPerRow: 4, vineFt: 6, rowFt: 10, headlandFt: 0,
    lat: null, lon: null, weatherZip: null, now: NOW,
  });
}

function stageTitles(doc: FieldDoc, scope: string, stages: StageRecord[]) {
  return timelineRows(doc, scope, SEASON, { stages }).filter((row) => row.type === "stage").map((row) => row.title).sort();
}

test("QF-25 young/field: two Advances → exactly Stage to Budbreak + Stage to Shoot", () => {
  withLog(() => {
    let doc = field();
    const created = applyOp(doc, {
      id: "c1", fieldId: doc.id, type: "varietal.create", baseVersion: 0,
      varietal: freshVarietal({ id: "V", name: "QA Varietal B", color: "#9caf88" }),
      cells: [{ r: 1, v: 1, before: "" }, { r: 1, v: 2, before: "" }],
    });
    assert.equal(created.ok, true);
    if (!created.ok) return;
    doc = created.doc;
    upsertStages(planStageMove({
      fieldId: doc.id, season: SEASON, scope: "V", fromStage: "Dormant", toStage: "Budbreak",
      forward: true, rail: RAIL, kind: "stage", snapshotSeason: SEASON, payload: null, nowIso: NOW,
    }).upsert);
    upsertStages(planStageMove({
      fieldId: doc.id, season: SEASON, scope: "V", fromStage: "Budbreak", toStage: "Shoot",
      forward: true, rail: RAIL, kind: "stage", snapshotSeason: SEASON, payload: null, nowIso: "2026-05-20T12:00:01.000Z",
    }).upsert);
    const found = doc.varietals.find((item) => item.id === "V");
    assert.ok(found);
    const patched = applyOp(doc, {
      id: "p1", fieldId: doc.id, type: "varietal.patch", baseVersion: doc.version,
      varietal: { ...found!, stage: { name: "Budbreak", display: "Shoot", season: SEASON, setAt: NOW, setBy: "user" } },
    });
    assert.equal(patched.ok, true);
    if (!patched.ok) return;
    doc = patched.doc;
    const log = readStageLog();
    assert.deepEqual(stageTitles(doc, "field", log), ["Stage to Budbreak", "Stage to Shoot"]);
    assert.deepEqual(stageTitles(doc, "V", log), ["Stage to Budbreak", "Stage to Shoot"]);
  });
});

test("QF-25 no duplicates on re-advance / absorb / field+record", () => {
  withLog(() => {
    const doc = field();
    const rec: StageRecord = {
      id: stageRecordId("qa-f", SEASON, "V", "Shoot"), fieldId: "qa-f", varietalId: "V", season: SEASON,
      fromStage: "Budbreak", toStage: "Shoot", advancedAt: NOW, authorUserId: null, updatedAt: NOW, deletedAt: null,
    };
    upsertStages([rec]);
    upsertStages([{ ...rec, updatedAt: "2026-05-21T12:00:00.000Z" }]);
    assert.equal(liveStageRecords(readStageLog()).length, 1);
    absorbRemoteStages([rec]);
    assert.equal(liveStageRecords(readStageLog()).length, 1);
    upsertStages([{
      ...rec,
      id: stageRecordId("qa-f", SEASON, "field", "Budbreak"),
      varietalId: null,
      toStage: "Budbreak",
    }]);
    const titles = stageTitles(doc, "field", readStageLog());
    assert.equal(new Set(titles).size, titles.length);
    assert.deepEqual(titles, ["Stage to Budbreak", "Stage to Shoot"]);
  });
});

test("QF-25 step back tombstones Shoot row", () => {
  withLog(() => {
    const doc = field();
    upsertStages([
      { id: stageRecordId("qa-f", SEASON, "V", "Budbreak"), fieldId: "qa-f", varietalId: "V", season: SEASON, fromStage: null, toStage: "Budbreak", advancedAt: NOW, authorUserId: null, updatedAt: NOW, deletedAt: null },
      { id: stageRecordId("qa-f", SEASON, "V", "Shoot"), fieldId: "qa-f", varietalId: "V", season: SEASON, fromStage: "Budbreak", toStage: "Shoot", advancedAt: NOW, authorUserId: null, updatedAt: NOW, deletedAt: null },
    ]);
    tombstoneStages([stageRecordId("qa-f", SEASON, "V", "Shoot")]);
    assert.deepEqual(stageTitles(doc, "V", readStageLog()), ["Stage to Budbreak"]);
  });
});

test("QF-25 fallback: empty log + display uses fine name", () => {
  withLog(() => {
    const doc = field();
    const created = applyOp(doc, {
      id: "c", fieldId: doc.id, type: "varietal.create", baseVersion: 0, cells: [],
      varietal: {
        ...freshVarietal({ id: "V", name: "QA Varietal B", color: "#9caf88" }),
        stage: { name: "Budbreak", display: "Shoot", season: SEASON, setAt: NOW, setBy: "user" },
      },
    });
    assert.equal(created.ok, true);
    if (!created.ok) return;
    assert.deepEqual(stageTitles(created.doc, "V", []), ["Stage to Shoot"]);
  });
});

test("QF-25 mature path one Advance → one row", () => {
  withLog(() => {
    const doc = field();
    upsertStages(planStageMove({
      fieldId: doc.id, season: SEASON, scope: "field", fromStage: "Dormant", toStage: "Budbreak",
      forward: true, rail: RAIL, kind: "stage", snapshotSeason: SEASON, payload: null, nowIso: NOW,
    }).upsert);
    assert.deepEqual(stageTitles(doc, "field", readStageLog()), ["Stage to Budbreak"]);
  });
});
