import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { blankField } from "./doc.ts";
import { applyOp } from "./ops.ts";
import { appliedOpRepeat, opRowsForField } from "./paint-chunks.ts";
import { sendRecordId } from "./season-plan.ts";
import { readSnapshotIndex, readSnapshotLog, upsertSnapshots, type SeasonSnapshot, type SnapshotIndexRow } from "./snapshot-log.ts";
import { addMissingStageTombstones, readStageLog, tombstoneStages, upsertStages, type StageRecord } from "./stage-log.ts";
import { liveStageRecords, planStageMove, stageRecordId, stageTombstoneRows, stampMs, type PlanStageMoveInput } from "./stage-keys.ts";
import { runStageSync, type StageSyncState } from "./stage-pull.ts";
import type { FertilizerEntry, FieldDoc, Op } from "./types.ts";

// Same localStorage shim as stage-keys.test.ts, plus a write counter. Cleared per test.
const store = new Map<string, string>();
let writes = 0;
Object.defineProperty(globalThis, "localStorage", {
  configurable: true,
  value: {
    getItem: (key: string) => (store.has(key) ? store.get(key)! : null),
    setItem: (key: string, value: string) => { writes += 1; store.set(key, String(value)); },
    removeItem: (key: string) => { store.delete(key); },
    clear: () => { store.clear(); },
    key: (index: number) => [...store.keys()][index] ?? null,
    get length() { return store.size; },
  },
});
function fresh() {
  store.clear();
  writes = 0;
}

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const F = "fx12-field";
const S = 2026;
const RAIL = ["Dormant", "Budbreak", "Shoot", "Bloom", "Set", "Lag", "Veraison", "Harvest", "Post"];

function at(minute: number): string {
  return new Date(Date.UTC(2026, 4, 20, 12, minute)).toISOString();
}
/** The same instant as Postgres `timestamptz::text`, with microseconds. */
function pg(iso: string | null): string | null {
  return iso ? iso.replace("T", " ").replace("Z", "123+00") : null;
}
function row(stage: string, minute: number, deletedMinute: number | null = null, fieldId = F): StageRecord {
  const index = RAIL.indexOf(stage);
  return {
    id: stageRecordId(fieldId, S, "field", stage),
    fieldId,
    varietalId: null,
    season: S,
    fromStage: index > 0 ? RAIL[index - 1]! : null,
    toStage: stage,
    advancedAt: at(minute),
    authorUserId: null,
    updatedAt: at(deletedMinute ?? minute),
    deletedAt: deletedMinute == null ? null : at(deletedMinute),
  };
}
function indexRow(stage: string, minute: number): SnapshotIndexRow {
  return { id: `snp:${F}:${S}:field:stage:${stage}`, fieldId: F, varietalId: null, season: S, kind: "stage", stage, takenAt: at(minute), updatedAt: at(minute), deletedAt: null };
}
function snapshot(stage: string, minute: number): SeasonSnapshot {
  return { id: `snp:${F}:${S}:field:stage:${stage}`, fieldId: F, varietalId: null, season: S, kind: "stage", stage, takenAt: at(minute), authorUserId: null, payload: { opaque: 1 }, updatedAt: at(minute), deletedAt: null };
}

type Sent = { records: StageRecord[]; snapshots: SeasonSnapshot[] };
/** Fake syncStages: newest-wins store, answers with every row (Postgres text stamps) and the index. A row for a field it doesn't have is dropped. */
function server(initial: StageRecord[] = [], index: SnapshotIndexRow[] = [], fields = new Set([F])) {
  const rows = new Map(initial.map((item) => [item.id, item]));
  const calls: Sent[] = [];
  const box = { fail: false };
  const send = async (data: Sent) => {
    calls.push(JSON.parse(JSON.stringify(data)) as Sent);
    if (box.fail) return { ok: false, records: [] as StageRecord[], snapshots: [] as SnapshotIndexRow[] };
    for (const item of data.records) {
      if (!fields.has(item.fieldId)) continue;
      const have = rows.get(item.id);
      if (!have || stampMs(have.updatedAt) < stampMs(item.updatedAt)) rows.set(item.id, item);
    }
    const records = [...rows.values()].map((item) => ({ ...item, advancedAt: pg(item.advancedAt)!, updatedAt: pg(item.updatedAt)!, deletedAt: pg(item.deletedAt) }));
    return { ok: true, records, snapshots: index.slice() };
  };
  return { rows, calls, send, box };
}
const idle = { ok: true, pending: false };

test("FX-12 A1 Fresh device pulls once", async () => {
  fresh();
  const remote = server([row("Budbreak", 1), row("Shoot", 2), row("Bloom", 3, 4)], [indexRow("Budbreak", 1)]);
  const state: StageSyncState = { acked: null };
  assert.deepEqual(await runStageSync(state, remote.send), idle);
  assert.equal(remote.calls.length, 1);
  assert.deepEqual(remote.calls[0], { records: [], snapshots: [] });
  const log = readStageLog();
  assert.equal(log.length, 3);
  assert.equal(new Set(log.map((item) => item.id)).size, 3);
  assert.equal(liveStageRecords(log).length, 2);
  assert.equal(log.find((item) => item.toStage === "Bloom")?.deletedAt, at(4));
  assert.equal(readSnapshotIndex().length, 1);
  assert.notEqual(state.acked, null);
  assert.deepEqual(await runStageSync(state, remote.send), idle);
  assert.equal(remote.calls.length, 1);

  fresh();
  const twice = { ok: true, records: [{ ...row("Set", 5), updatedAt: pg(at(5))! }, row("Set", 6)], snapshots: [] };
  let asked = 0;
  await runStageSync({ acked: null }, async () => { asked += 1; return twice; });
  assert.equal(asked, 1);
  assert.equal(readStageLog().length, 1);
  assert.equal(readStageLog()[0]?.updatedAt, at(6));

  const app = read("../../components/field/field-app.tsx");
  assert.match(app, /return runStageSync\(stageSync, \(data\) => syncStages\(\{ data: \{ \.\.\.data, farmId: readActiveFarmId\(/);
  assert.match(app, /const stageSync: StageSyncState = \{ acked: null \};/);
  assert.doesNotMatch(app, /records\.length === 0 && snapshots\.length === 0/);
});

test("FX-12 A2 Only changed rows are pushed", async () => {
  fresh();
  const remote = server([row("Budbreak", 1), row("Shoot", 2)], [indexRow("Budbreak", 1)]);
  const state: StageSyncState = { acked: null };
  await runStageSync(state, remote.send);
  assert.equal(remote.calls.length, 1);

  const added = row("Bloom", 10);
  upsertStages([added]);
  assert.deepEqual(await runStageSync(state, remote.send), idle);
  assert.equal(remote.calls.length, 2);
  assert.deepEqual(remote.calls[1], { records: [added], snapshots: [] });
  assert.deepEqual(await runStageSync(state, remote.send), idle);
  assert.equal(remote.calls.length, 2);

  tombstoneStages([row("Shoot", 2).id], at(11));
  await runStageSync(state, remote.send);
  assert.equal(remote.calls.length, 3);
  assert.deepEqual(remote.calls[2]?.records.map((item) => [item.toStage, item.deletedAt]), [["Shoot", at(11)]]);

  const queued = snapshot("Bloom", 10);
  upsertSnapshots([queued]);
  assert.equal(readSnapshotLog().length, 1);
  assert.deepEqual(await runStageSync(state, remote.send), idle);
  assert.equal(remote.calls.length, 4);
  assert.deepEqual(remote.calls[3], { records: [], snapshots: [queued] });
  assert.equal(readSnapshotLog().length, 0);
  await runStageSync(state, remote.send);
  assert.equal(remote.calls.length, 4);
});

test("FX-12 A3 Undone rows respected both ways", async () => {
  fresh();
  upsertStages([row("Bloom", 10)]);
  upsertStages([row("Veraison", 5, 30)]);
  const remote = server([row("Bloom", 10, 20), row("Veraison", 5)]);
  const state: StageSyncState = { acked: null };
  await runStageSync(state, remote.send);
  assert.equal(remote.calls.length, 1);
  assert.deepEqual(remote.calls[0]?.records.map((item) => item.toStage).sort(), ["Bloom", "Veraison"]);
  const log = new Map(readStageLog().map((item) => [item.toStage, item]));
  assert.equal(log.get("Bloom")?.deletedAt, at(20));
  assert.equal(log.get("Veraison")?.deletedAt, at(30));
  assert.equal(liveStageRecords(readStageLog()).length, 0);
  assert.equal(remote.rows.get(row("Bloom", 0).id)?.deletedAt, at(20));
  assert.equal(remote.rows.get(row("Veraison", 0).id)?.deletedAt, at(30));
  await runStageSync(state, remote.send);
  assert.equal(remote.calls.length, 1);

  upsertStages([row("Bloom", 40)]);
  await runStageSync(state, remote.send);
  assert.equal(remote.calls.length, 2);
  assert.deepEqual(remote.calls[1]?.records.map((item) => [item.toStage, item.deletedAt]), [["Bloom", null]]);
  assert.equal(remote.rows.get(row("Bloom", 0).id)?.deletedAt, null);
});

test("FX-12 A4 Failure retries the pull, and a dropped row isn't resent", async () => {
  fresh();
  const remote = server([row("Budbreak", 1)]);
  const state: StageSyncState = { acked: null };
  remote.box.fail = true;
  assert.deepEqual(await runStageSync(state, remote.send), { ok: false, pending: false });
  assert.equal(state.acked, null);
  assert.equal(readStageLog().length, 0);
  await runStageSync(state, remote.send);
  assert.equal(remote.calls.length, 2);
  remote.box.fail = false;
  assert.deepEqual(await runStageSync(state, remote.send), idle);
  assert.equal(remote.calls.length, 3);
  assert.equal(readStageLog().length, 1);

  upsertStages([row("Budbreak", 7, null, "deleted-field")]);
  await runStageSync(state, remote.send);
  assert.equal(remote.calls.length, 4);
  assert.equal(remote.calls[3]?.records.length, 1);
  assert.equal(remote.rows.has(stageRecordId("deleted-field", S, "field", "Budbreak")), false);
  assert.deepEqual(await runStageSync(state, remote.send), idle);
  assert.equal(remote.calls.length, 4);
});

test("FX-12 A5 Step-back tombstones a row this device never had", async () => {
  fresh();
  const nowIso = at(50);
  const back: PlanStageMoveInput = { fieldId: F, season: S, scope: "field", fromStage: "Bloom", toStage: "Budbreak", forward: false, rail: RAIL, kind: "stage", snapshotSeason: S, payload: null, nowIso };
  const plan = planStageMove(back);
  const rows = stageTombstoneRows(back);
  assert.deepEqual(rows.map((item) => item.id), plan.tombstoneIds);
  assert.deepEqual(rows.map((item) => item.id), [row("Shoot", 0).id, row("Bloom", 0).id]);
  assert.deepEqual(rows.map((item) => [item.fromStage, item.toStage, item.varietalId]), [["Budbreak", "Shoot", null], ["Shoot", "Bloom", null]]);
  for (const item of rows) {
    assert.equal(item.deletedAt, nowIso);
    assert.equal(item.updatedAt, nowIso);
    assert.equal(item.advancedAt, nowIso);
  }
  tombstoneStages(plan.tombstoneIds, nowIso);
  assert.equal(addMissingStageTombstones(rows).length, 2);
  assert.equal(readStageLog().length, 2);
  assert.equal(readStageLog().every((item) => item.deletedAt === nowIso), true);
  assert.equal(liveStageRecords(readStageLog()).length, 0);
  const before = writes;
  assert.deepEqual(addMissingStageTombstones(rows), []);
  assert.equal(writes, before);

  fresh();
  upsertStages([row("Bloom", 5)]);
  tombstoneStages(plan.tombstoneIds, nowIso);
  assert.deepEqual(addMissingStageTombstones(rows).map((item) => item.toStage), ["Shoot"]);
  const log = new Map(readStageLog().map((item) => [item.toStage, item]));
  assert.equal(log.size, 2);
  assert.equal(log.get("Bloom")?.advancedAt, at(5));
  assert.equal(log.get("Bloom")?.fromStage, "Shoot");
  assert.equal(log.get("Bloom")?.deletedAt, nowIso);
  assert.equal(log.get("Shoot")?.deletedAt, nowIso);

  assert.deepEqual(stageTombstoneRows({ ...back, fromStage: "Budbreak", toStage: "Bloom", forward: true }), []);
  const baby = stageTombstoneRows({ ...back, scope: "vr-1", fromStage: "Grow", toStage: "Dormant", rail: ["Dormant", "Budbreak", "Grow", "Post"] });
  assert.deepEqual(baby.map((item) => [item.toStage, item.varietalId]), [["Budbreak", "vr-1"], ["Grow", "vr-1"]]);

  fresh();
  const remote = server([row("Budbreak", 1), row("Shoot", 2), row("Bloom", 3)]);
  const state: StageSyncState = { acked: new Map() };
  tombstoneStages(plan.tombstoneIds, nowIso);
  addMissingStageTombstones(rows);
  await runStageSync(state, remote.send);
  assert.deepEqual(remote.calls[0]?.records.map((item) => item.toStage), ["Shoot", "Bloom"]);
  assert.equal(remote.rows.get(row("Bloom", 0).id)?.deletedAt, nowIso);
  assert.equal(liveStageRecords(readStageLog()).map((item) => item.toStage).join(), "Budbreak");

  const bar = read("../../components/field/stage-bar.tsx");
  assert.match(bar, /tombstoneStages\(plan\.tombstoneIds, nowIso\);\n\s*addMissingStageTombstones\(stageTombstoneRows\(\{ \.\.\.move, fieldId: props\.doc\.id, payload, nowIso \}\)\);/);
});

test("FX-12 B1 Same op id on two fields is not a replay", () => {
  const id = "sync-fert-recover-x";
  const rows = [{ op_id: id, status: "applied", field_id: "A" }];
  assert.equal(appliedOpRepeat(rows, id, "", false), true);
  assert.equal(appliedOpRepeat(opRowsForField(rows, "B"), id, "", false), false);
  assert.equal(appliedOpRepeat(opRowsForField(rows, "A"), id, "", false), true);
  const labor = [{ op_id: "client-1", status: "applied", field_id: "A" }];
  assert.equal(appliedOpRepeat(opRowsForField(labor, "B"), "labor-1", "client-1", false), false);
  assert.equal(appliedOpRepeat(opRowsForField(labor, "A"), "labor-1", "client-1", false), true);
  assert.deepEqual(opRowsForField([{ op_id: id, status: "rejected", field_id: "A" }], "B"), []);
});

function field(id: string): FieldDoc {
  return blankField({ id, name: `FX12 ${id}`, rows: 2, vinesPerRow: 2, vineFt: 6, rowFt: 10, headlandFt: 0, lat: null, lon: null, weatherZip: null, now: "2026-11-15T05:00:00.000Z" });
}

test("FX-12 B2 Simulated syncBatch stores both fields", () => {
  const server = read("./server.ts");
  assert.match(server, /select op_id, status, reason, field_id from applied_ops/);
  assert.match(server, /const existing = opRowsForField\(raw, op\.fieldId\);/);
  assert.doesNotMatch(server, /select op_id, status, reason from applied_ops/);

  type Row = { op_id: string; status: string; reason: string | null; field_id: string };
  const applied = new Map<string, Row>();
  const docs = new Map<string, FieldDoc>([["A", field("A")], ["B", field("B")]]);
  // Mirrors syncBatch: lookup by id, keep this field's rows, skip a repeat, else applyOp and insert ... on conflict (op_id) do nothing.
  const send = (op: Op) => {
    const raw = [...applied.values()].filter((item) => item.op_id === op.id);
    const existing = opRowsForField(raw, op.fieldId);
    if (appliedOpRepeat(existing, op.id, "", false)) return "skipped";
    const doc = docs.get(op.fieldId)!;
    const result = applyOp(doc, { ...op, baseVersion: doc.version } as Op);
    if (!result.ok) return result.reason;
    result.doc.version = doc.version + 1;
    docs.set(op.fieldId, result.doc);
    if (!applied.has(op.id)) applied.set(op.id, { op_id: op.id, status: "applied", reason: null, field_id: op.fieldId });
    return "wrote";
  };
  // Fixture: export-sheet.test.ts "spray CSV …" fertilizer row, without its nutrients.
  const entryId = sendRecordId("evt-fx12-apply", "prod-1", "");
  const entry: FertilizerEntry = { id: entryId, date: "2026-05-01", product: "Compost", lbNPerAcre: 0, varietalId: "", note: "" };
  const opFor = (fieldId: string): Op => ({ id: `fert-${sendRecordId("evt-fx12-apply", "prod-1", "")}`, fieldId, type: "fert.upsert", baseVersion: 1, entry });
  assert.equal(opFor("A").id, opFor("B").id);

  assert.equal(send(opFor("A")), "wrote");
  assert.equal(appliedOpRepeat([...applied.values()], opFor("B").id, "", false), true);
  assert.equal(send(opFor("B")), "wrote");
  assert.equal(docs.get("A")!.fertilizers.filter((item) => item.id === entryId).length, 1);
  assert.equal(docs.get("B")!.fertilizers.filter((item) => item.id === entryId).length, 1);
  assert.equal(applied.size, 1);
  assert.equal(applied.get(opFor("A").id)?.field_id, "A");

  const versionA = docs.get("A")!.version;
  assert.equal(send(opFor("A")), "skipped");
  assert.equal(docs.get("A")!.version, versionA);
  assert.equal(send(opFor("B")), "wrote");
  assert.equal(docs.get("B")!.fertilizers.filter((item) => item.id === entryId).length, 1);

  const repair = (fieldId: string): Op => ({ id: `sync-fert-${entryId}`.slice(0, 80), fieldId, type: "fert.upsert", baseVersion: 1, entry: { ...entry, id: "recover-x" } });
  assert.equal(send(repair("A")), "wrote");
  assert.equal(send(repair("B")), "wrote");
  assert.equal(docs.get("B")!.fertilizers.some((item) => item.id === "recover-x"), true);
});
