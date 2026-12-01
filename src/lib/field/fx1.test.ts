import assert from "node:assert/strict";
import test from "node:test";
import { seasonOf } from "./budget.ts";
import { blankField } from "./doc.ts";
import { currentFieldSeason, flagWalkSeason } from "./field-season.ts";
import { applyOp } from "./ops.ts";
import { fieldStage, seasonViewOp, stageSetOp, viewSeason } from "./phenology.ts";
import { freshVarietal } from "./season.ts";
import { stageRecordId } from "./stage-keys.ts";
import type { StageRecord } from "./stage-log.ts";
import type { FieldDoc, Op, ScoutLog } from "./types.ts";
import { reconnectOnVisible } from "../sync/reconnect.ts";
import { registerTask, resetSchedulerForTest, setLineForTest, taskFailures } from "../sync/scheduler.ts";

// Same localStorage shim as stage-keys.test.ts.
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
const TODAY = "2026-11-17";

function at(minute: number): string {
  return new Date(Date.UTC(2026, 4, 20, 12, minute)).toISOString();
}

// Same fixture as stage-keys.test.ts (copied, not imported: importing a test file re-runs its tests).
function step(doc: FieldDoc | null, op: Op): FieldDoc {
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

// R9 shape: 2026 advanced through Post, 2027 Dormant -> Bloom, then the chip set back to 2026.
function chipBehind(): FieldDoc {
  let doc = vineyard();
  let minute = 0;
  for (const stage of ["Dormant", "Budbreak", "Shoot", "Bloom", "Set", "Lag", "Veraison", "Harvest", "Post"] as const) {
    doc = step(doc, stageSetOp(doc, 2026, stage, at(minute++)));
  }
  for (const stage of ["Dormant", "Budbreak", "Shoot", "Bloom"] as const) {
    doc = step(doc, stageSetOp(doc, 2027, stage, at(minute++)));
  }
  return step(doc, seasonViewOp(doc, 2026));
}

function rec(fieldId: string, season: number, varietalId: string | null, toStage: string, deletedAt: string | null = null): StageRecord {
  return {
    id: stageRecordId(fieldId, season, varietalId ?? "field", toStage),
    fieldId, varietalId, season, fromStage: null, toStage,
    advancedAt: at(0), authorUserId: null, updatedAt: at(0), deletedAt,
  };
}

function walkLog(season: number, id: string): ScoutLog {
  return {
    kind: "event", date: TODAY, scope: "vines", varietalId: "", valveId: "", photos: [],
    pest: "", pestOther: "flag_walk", severityMode: "", incidencePct: null, severityPct: null,
    scale: null, replant: "", id, cells: [{ r: 1, v: 1 }], note: "Flag walk", season,
  };
}

// The Season chip's op. After FX-1, chooseSeasonOp (stage-bar.tsx) returns exactly seasonViewOp(doc, year)
// for every year; Node can't load .tsx, so the tests apply the same op.
function pickChip(doc: FieldDoc, year: number): FieldDoc {
  const op = seasonViewOp(doc, year);
  assert.equal(op.type, "season.view");
  return step(doc, op);
}

const tick = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

test("1. chip on 2026 while the field is in 2027 Bloom: field season is 2027", () => {
  const doc = chipBehind();
  assert.equal(viewSeason(doc, TODAY), 2026);
  assert.equal(currentFieldSeason(doc, [], TODAY), 2027);
});

test("2. live mature stage records count; tombstoned, baby-rail and other-field records do not", () => {
  const doc = vineyard();
  assert.equal(viewSeason(doc, TODAY), 2026);
  const live = [rec(F, 2026, null, "Bloom"), rec(F, 2027, null, "Budbreak")];
  assert.equal(currentFieldSeason(doc, live, TODAY), 2027);
  const noise = [...live, rec(F, 2028, null, "Bloom", at(5)), rec(F, 2028, "cab", "Bloom"), rec("other-field", 2029, null, "Bloom")];
  assert.equal(currentFieldSeason(doc, noise, TODAY), 2027);
  // A phone that has the 2027 record but not yet the 2027 mark still gets 2027 (max of both sources).
  const marked2026 = step(doc, stageSetOp(doc, 2026, "Post", at(1)));
  assert.equal(currentFieldSeason(marked2026, [rec(F, 2027, null, "Dormant")], TODAY), 2027);
});

test("3. no marks and no live records: falls back to viewSeason", () => {
  const base = vineyard();
  const doc = step(base, seasonViewOp(base, 2025));
  const ignored = [rec(F, 2028, null, "Bloom", at(5)), rec(F, 2028, "cab", "Bloom"), rec("other-field", 2029, null, "Bloom")];
  assert.equal(viewSeason(doc, TODAY), 2025);
  assert.equal(currentFieldSeason(doc, ignored, TODAY), 2025);
});

test("4. a new flag walk takes the field's season, not the chip", () => {
  const doc = chipBehind();
  assert.equal(flagWalkSeason(undefined, doc, [], TODAY), 2027);
});

test("5. a reopened walk keeps its stored season", () => {
  const doc = chipBehind();
  assert.equal(flagWalkSeason({ season: 2026, date: "2027-05-01" }, doc, [], TODAY), 2026);
});

test("6. a legacy walk with no season keeps the season Data shows (seasonOf its date)", () => {
  const doc = chipBehind();
  const got = flagWalkSeason({ date: "2026-06-10" }, doc, [], TODAY);
  assert.equal(got, seasonOf("2026-06-10", doc.lat));
  assert.notEqual(got, currentFieldSeason(doc, [], TODAY));
});

test("7. the reducer stores the flag walk under the field season with no planSeason", () => {
  const doc = chipBehind();
  const log: ScoutLog = {
    kind: "event", date: TODAY, scope: "vines", varietalId: "", valveId: "", photos: [],
    pest: "", pestOther: "flag_walk", severityMode: "", incidencePct: null, severityPct: null,
    scale: null, replant: "", id: "walk-1", cells: [{ r: 1, v: 1 }], note: "Flag walk",
    season: flagWalkSeason(undefined, doc, [], TODAY),
  };
  const saved = step(doc, { id: "op-walk", fieldId: F, type: "scout.upsert", baseVersion: doc.version, log });
  const stored = saved.scouts.find((row) => row.id === "walk-1");
  assert.equal(stored?.season, 2027);
  assert.equal((stored as { planSeason?: unknown } | undefined)?.planSeason, undefined);
});

test("8. reconnect predicate: only non-held ops count as edits waiting", () => {
  assert.equal(reconnectOnVisible([]), false);
  assert.equal(reconnectOnVisible([{ held: true }]), false);
  assert.equal(reconnectOnVisible([{ held: true }, {}]), true);
});

test("9. reconnect re-arms a backed-off field task (scheduler unchanged)", async () => {
  resetSchedulerForTest();
  try {
    let calls = 0;
    registerTask({
      name: "field",
      interval: 60_000,
      pendingInterval: 1_000,
      cap: 60_000,
      run: () => {
        calls += 1;
        return calls === 1 ? { ok: false, errorKind: "sync", status: 0, retryIn: 600_000 } : { ok: true };
      },
    });
    await tick();
    await tick();
    assert.equal(calls, 1);
    assert.equal(taskFailures("field"), 1);
    setLineForTest(false);
    setLineForTest(true);
    await tick();
    await tick();
    assert.equal(calls, 2);
    assert.equal(taskFailures("field"), 0);
  } finally {
    resetSchedulerForTest();
  }
});

test("10. a chip peek at a later year writes no stage mark, shows Dormant, and walks still save under the real season", () => {
  const doc = chipBehind();
  const marksBefore = JSON.stringify(doc.seasonStages);
  const peeked = pickChip(doc, 2028);
  assert.equal(JSON.stringify(peeked.seasonStages), marksBefore);
  assert.equal(viewSeason(peeked, TODAY), 2028);
  assert.equal(fieldStage(peeked, 2028), "Dormant");
  assert.equal(currentFieldSeason(peeked, [], TODAY), 2027);
  const back = pickChip(peeked, 2027);
  assert.equal(JSON.stringify(back.seasonStages), marksBefore);
  assert.equal(fieldStage(back, 2027), "Bloom");
  const saved = step(back, { id: "op-walk-10", fieldId: F, type: "scout.upsert", baseVersion: back.version, log: walkLog(flagWalkSeason(undefined, back, [], TODAY), "walk-10") });
  assert.equal(saved.scouts.find((row) => row.id === "walk-10")?.season, 2027);
});

test("11. a chip pick of an earlier year with no mark writes no mark and still shows Dormant", () => {
  const doc = chipBehind();
  const marksBefore = JSON.stringify(doc.seasonStages);
  const earlier = pickChip(doc, 2025);
  assert.equal(JSON.stringify(earlier.seasonStages), marksBefore);
  assert.equal(fieldStage(earlier, 2025), "Dormant");
  assert.equal(fieldStage(earlier, 2026), "Post");
  assert.equal(currentFieldSeason(earlier, [], TODAY), 2027);
});

test("12. Advance Post -> Dormant still starts the new season", () => {
  let doc = chipBehind();
  doc = step(doc, seasonViewOp(doc, 2027));
  let minute = 20;
  for (const stage of ["Set", "Lag", "Veraison", "Harvest", "Post"] as const) {
    doc = step(doc, stageSetOp(doc, 2027, stage, at(minute++)));
  }
  assert.equal(currentFieldSeason(doc, [], TODAY), 2027);
  // The Advance path writes stage.set (season + 1, Dormant) plus a mature stage record.
  doc = step(doc, stageSetOp(doc, 2028, "Dormant", at(minute++)));
  const records = [rec(F, 2028, null, "Dormant")];
  assert.equal(fieldStage(doc, 2028), "Dormant");
  assert.equal(viewSeason(doc, TODAY), 2028);
  assert.equal(currentFieldSeason(doc, records, TODAY), 2028);
  assert.equal(currentFieldSeason(doc, [], TODAY), 2028);
  assert.equal(flagWalkSeason(undefined, doc, records, TODAY), 2028);
});
