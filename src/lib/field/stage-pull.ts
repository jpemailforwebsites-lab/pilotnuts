/**
 * FX-12: stage sync pulls on a new device and pushes only what changed.
 * The first run of each session always asks the server (empty logs included). After a good answer,
 * only rows the server hasn't seen at that stamp are sent, and an idle run makes no request.
 */
import { absorbRemoteStages, readStageLog, type StageRecord } from "./stage-log.ts";
import { clearAckedSnapshotRows, readSnapshotLog, writeSnapshotIndex, type SeasonSnapshot, type SnapshotIndexRow } from "./snapshot-log.ts";
import { stampMs } from "./stage-keys.ts";

/** In memory only. `acked` is null until the first good answer of this session. */
export type StageSyncState = { acked: Map<string, number> | null };

export type StageSyncSend = (data: { records: StageRecord[]; snapshots: SeasonSnapshot[] }) => Promise<{
  ok: boolean;
  records?: readonly StageRecord[];
  snapshots?: readonly SnapshotIndexRow[];
}>;

/** Rows newer than the stamp the server last confirmed for their id. With no confirmation yet, every row. */
export function stagesToPush(rows: readonly StageRecord[], acked: ReadonlyMap<string, number> | null): StageRecord[] {
  if (acked === null) return rows.slice();
  return rows.filter((row) => {
    const have = acked.get(row.id);
    return have === undefined || stampMs(row.updatedAt) > have;
  });
}

/** A new map with the newest stamp per id from what was sent and what the server returned. */
export function noteStagesAcked(
  acked: Map<string, number> | null,
  sent: readonly StageRecord[],
  remote: readonly StageRecord[],
): Map<string, number> {
  const next = new Map(acked ?? []);
  for (const row of [...sent, ...remote]) {
    if (!row?.id) continue;
    const ms = stampMs(row.updatedAt);
    const have = next.get(row.id);
    if (have === undefined || ms > have) next.set(row.id, ms);
  }
  return next;
}

/** One run of the `stages` task after the offline check. A failed answer leaves `acked` as it was, so a fresh session pulls again. */
export async function runStageSync(state: StageSyncState, send: StageSyncSend): Promise<{ ok: boolean; pending: boolean }> {
  const records = stagesToPush(readStageLog(), state.acked);
  const snapshots = readSnapshotLog();
  if (state.acked !== null && records.length === 0 && snapshots.length === 0) return { ok: true, pending: false };
  const result = await send({ records, snapshots });
  if (result.ok) {
    const remote = result.records ?? [];
    absorbRemoteStages(remote);
    writeSnapshotIndex(result.snapshots ?? []);
    clearAckedSnapshotRows(snapshots);
    state.acked = noteStagesAcked(state.acked, records, remote);
  }
  return { ok: result.ok, pending: readSnapshotLog().length > 0 };
}
