import assert from "node:assert/strict";
import test from "node:test";
import { blankField } from "./doc.ts";
import { applyOp } from "./ops.ts";
import { freshVarietal } from "./season.ts";
import { buildSnapshotPayload } from "./snapshot-payload.ts";
import { clearAckedSnapshotRows, readSnapshotLog, upsertSnapshots } from "./snapshot-log.ts";
import { absorbRemoteStages, readStageLog, tombstoneStages, upsertStages, type StageRecord } from "./stage-log.ts";
import { asSnapshot, asStage, foldOps, liveStageRecords, planStageMove, snapshotId, stageRecordId, stampMs } from "./stage-keys.ts";
import type { FieldDoc, Op, VigorRecord } from "./types.ts";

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
const S = 2026;
const RAIL = ["Dormant", "Budbreak", "Shoot", "Bloom", "Set", "Lag", "Veraison", "Harvest", "Post"];

function at(minute: number): string {
  return new Date(Date.UTC(2026, 4, 20, 12, minute)).toISOString();
}

function move(fromStage: string | null, toStage: string, forward: boolean, nowIso: string) {
  const plan = planStageMove({ fieldId: F, season: S, scope: "field", fromStage, toStage, forward, rail: RAIL, kind: "stage", snapshotSeason: S, payload: forward ? { at: nowIso } : null, nowIso });
  upsertStages(plan.upsert);
  tombstoneStages(plan.tombstoneIds, nowIso);
  upsertSnapshots(plan.snapshots);
  return plan;
}

// Same fixture as season-plan.test.ts field(), with this file's field id.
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

test("re-advance x3 into Bloom leaves one Bloom record and one Bloom snapshot", () => {
  store.clear();
  move(null, "Budbreak", true, at(0));
  move("Budbreak", "Shoot", true, at(1));
  let minute = 2;
  for (let i = 0; i < 3; i += 1) {
    move("Shoot", "Bloom", true, at(minute++));
    move("Bloom", "Shoot", false, at(minute++));
  }
  move("Shoot", "Bloom", true, at(minute));
  const log = readStageLog().filter((row) => row.fieldId === F);
  assert.equal(log.length, 3);
  const bloom = log.filter((row) => row.toStage === "Bloom");
  assert.equal(bloom.length, 1);
  assert.equal(bloom[0]!.id, stageRecordId(F, S, "field", "Bloom"));
  assert.equal(bloom[0]!.deletedAt, null);
  assert.equal(bloom[0]!.updatedAt, at(8));
  const shoot = log.find((row) => row.toStage === "Shoot")!;
  assert.equal(shoot.deletedAt, null);
  assert.equal(shoot.updatedAt, at(1));
  const snaps = readSnapshotLog().filter((row) => row.fieldId === F && row.stage === "Bloom");
  assert.equal(snaps.length, 1);
  assert.equal(snaps[0]!.id, snapshotId(F, S, "field", "stage", "Bloom"));
  assert.equal(snaps[0]!.deletedAt, null);
  assert.deepEqual(snaps[0]!.payload, { at: at(8) });
});

test("step back tombstones the left stage, writes no new row, and re-advance revives the same id", () => {
  store.clear();
  move("Budbreak", "Shoot", true, at(0));
  move("Shoot", "Bloom", true, at(1));
  move("Bloom", "Shoot", false, at(2));
  const id = stageRecordId(F, S, "field", "Bloom");
  assert.equal(readStageLog().length, 2);
  assert.equal(readStageLog().find((row) => row.id === id)!.deletedAt, at(2));
  const snap = readSnapshotLog().find((row) => row.id === snapshotId(F, S, "field", "stage", "Bloom"))!;
  assert.equal(snap.payload, null);
  assert.equal(snap.deletedAt, at(2));
  move("Shoot", "Bloom", true, at(3));
  assert.equal(readStageLog().length, 2);
  assert.equal(readStageLog().find((row) => row.id === id)!.deletedAt, null);
});

test("a step back across two stages tombstones both", () => {
  store.clear();
  move("Shoot", "Bloom", true, at(0));
  move("Bloom", "Set", true, at(1));
  const plan = move("Set", "Shoot", false, at(2));
  assert.deepEqual(plan.upsert, []);
  assert.deepEqual(plan.tombstoneIds, [stageRecordId(F, S, "field", "Bloom"), stageRecordId(F, S, "field", "Set")]);
  assert.ok(readStageLog().every((row) => row.deletedAt === at(2)));
});

test("offline replay plus an older server echo in Postgres text leaves one row with the newer local data", () => {
  store.clear();
  const plan = move("Shoot", "Bloom", true, at(10));
  upsertStages(plan.upsert);
  upsertSnapshots(plan.snapshots);
  const echo: StageRecord = { ...plan.upsert[0]!, updatedAt: "2026-05-20 12:05:00.123456+00", advancedAt: "2026-05-20 12:05:00.123456+00" };
  assert.equal(absorbRemoteStages([echo]), 0);
  assert.equal(readStageLog().length, 1);
  assert.equal(readStageLog()[0]!.updatedAt, at(10));
  assert.equal(readSnapshotLog().length, 1);
});

test("a newer server row wins and is stored as ISO", () => {
  store.clear();
  move("Shoot", "Bloom", true, at(10));
  const remote: StageRecord = { ...readStageLog()[0]!, updatedAt: "2026-05-20 12:20:00.5+00", deletedAt: "2026-05-20 12:20:00.5+00" };
  assert.equal(absorbRemoteStages([remote]), 1);
  assert.equal(readStageLog()[0]!.updatedAt, "2026-05-20T12:20:00.500Z");
  assert.equal(readStageLog()[0]!.deletedAt, "2026-05-20T12:20:00.500Z");
  assert.equal(stampMs("2026-05-20 12:20:00.123456+00"), Date.parse("2026-05-20T12:20:00.123Z"));
  assert.equal(stampMs("not a time"), 0);
});

test("two tabs writing the same move keep one row; newest wins in either order", () => {
  for (const order of [[1, 2], [2, 1]]) {
    store.clear();
    for (const n of order) {
      const plan = planStageMove({ fieldId: F, season: S, scope: "field", fromStage: "Shoot", toStage: "Bloom", forward: true, rail: RAIL, kind: "stage", snapshotSeason: S, payload: { tab: n }, nowIso: at(n) });
      upsertStages(plan.upsert);
      upsertSnapshots(plan.snapshots);
    }
    assert.equal(readStageLog().length, 1);
    assert.equal(readStageLog()[0]!.updatedAt, at(2));
    assert.equal(readSnapshotLog().length, 1);
    assert.deepEqual(readSnapshotLog()[0]!.payload, { tab: 2 });
  }
});

test("a newer live server row revives a local tombstone", () => {
  store.clear();
  move("Shoot", "Bloom", true, at(0));
  move("Bloom", "Shoot", false, at(1));
  const id = stageRecordId(F, S, "field", "Bloom");
  const local = readStageLog().find((row) => row.id === id)!;
  absorbRemoteStages([{ ...local, deletedAt: null, updatedAt: "2026-05-20 12:02:00+00" }]);
  assert.equal(readStageLog().filter((row) => row.toStage === "Bloom").length, 1);
  assert.equal(readStageLog().find((row) => row.id === id)!.deletedAt, null);
});

test("an ack clears only the snapshot rows that were sent", () => {
  store.clear();
  move("Shoot", "Bloom", true, at(0));
  const sent = readSnapshotLog();
  move("Bloom", "Shoot", false, at(1));
  clearAckedSnapshotRows(sent);
  const left = readSnapshotLog();
  assert.equal(left.length, 1);
  assert.equal(left[0]!.deletedAt, at(1));
});

test("mature moves are field-scoped, baby moves carry the varietal, and long ids survive the server cap", () => {
  const mature = planStageMove({ fieldId: F, season: S, scope: "field", fromStage: "Shoot", toStage: "Bloom", forward: true, rail: RAIL, kind: "stage", snapshotSeason: S, payload: {}, nowIso: at(0) });
  assert.equal(mature.upsert[0]!.varietalId, null);
  assert.equal(mature.snapshots[0]!.varietalId, null);
  const babyId = "0b6f3c1e-2a4d-4e8f-9c7b-5d1a2e3f4a5b";
  const baby = planStageMove({ fieldId: F, season: S, scope: babyId, fromStage: "Dormant", toStage: "Budbreak", forward: true, rail: RAIL, kind: "stage", snapshotSeason: S, payload: {}, nowIso: at(0) });
  const rec = baby.upsert[0]!;
  const snap = baby.snapshots[0]!;
  assert.equal(rec.varietalId, babyId);
  assert.ok(rec.id.length > 80 && rec.id.length < 160);
  assert.ok(snap.id.length > 80 && snap.id.length < 160);
  assert.equal(asStage(rec)?.id, rec.id);
  assert.equal(asSnapshot(snap)?.id, snap.id);
  assert.equal(asSnapshot({ ...snap, payload: null, deletedAt: at(1) })?.deletedAt, at(1));
});

test("the snapshot is built from the doc after this Advance, with this season's vigor", () => {
  store.clear();
  const pre = vineyard();
  const record: VigorRecord = { id: "vr1", varietalId: "cab", season: S, date: "2026-05-20", read: "bloom", vigor: "vigorous", tips: null, laterals: null, canopy: null, photos: [], note: "", savedAt: "2026-05-20T12:00:00.000Z" };
  const stageOp: Op = { id: "s1", fieldId: F, type: "stage.set", season: S, stage: "Bloom", setAt: "2026-05-20T12:00:00.000Z", baseVersion: pre.version };
  const vigorOp: Op = { id: "v1", fieldId: F, type: "vigor.upsert", baseVersion: pre.version, record };
  const after = foldOps(pre, [stageOp, vigorOp]);
  assert.equal((after.seasonStages ?? []).find((row) => row.season === S)?.stage, "Bloom");
  const payload = buildSnapshotPayload(after, null, S);
  assert.deepEqual(payload.vigor, [{ varietalId: "cab", read: "bloom", vigor: "vigorous" }]);
  assert.deepEqual(buildSnapshotPayload(pre, null, S).vigor, []);
  assert.notDeepEqual(payload, buildSnapshotPayload(pre, null, S));
  const mixed: FieldDoc = { ...after, vigor: [...(after.vigor ?? []), { ...record, id: "vr-last-year", season: 2025, vigor: "weak" }] };
  assert.deepEqual(buildSnapshotPayload(mixed, null, S).vigor, [{ varietalId: "cab", read: "bloom", vigor: "vigorous" }]);
  assert.deepEqual(buildSnapshotPayload(mixed, "cab", S).vigor, [{ varietalId: "cab", read: "bloom", vigor: "vigorous" }]);
});

test("legacy random-id rows collapse at read time, one per stage, newest kept, nothing written", () => {
  store.clear();
  const pairs: [string | null, string][] = [[null, "Budbreak"], ["Budbreak", "Shoot"], ["Shoot", "Bloom"], ["Bloom", "Shoot"], ["Shoot", "Bloom"], ["Bloom", "Shoot"], ["Shoot", "Bloom"], ["Bloom", "Shoot"], ["Shoot", "Bloom"]];
  const rows: StageRecord[] = pairs.map(([fromStage, toStage], i) => ({ id: `rand${i + 1}`, fieldId: F, varietalId: null, season: S, fromStage, toStage, advancedAt: at(i), authorUserId: null, updatedAt: at(i), deletedAt: null }));
  const live = liveStageRecords(rows);
  assert.deepEqual(live.map((row) => row.toStage).sort(), ["Bloom", "Budbreak", "Shoot"]);
  assert.equal(live.find((row) => row.toStage === "Bloom")!.advancedAt, at(8));
  assert.equal(readStageLog().length, 0);
});
