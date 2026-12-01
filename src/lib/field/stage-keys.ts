import { applyOp } from "./ops.ts";
import type { FieldDoc, Op } from "./types.ts";
import type { StageRecord } from "./stage-log.ts";
import type { SeasonSnapshot } from "./snapshot-log.ts";

/** Scope of a stage move: "field" for the mature rail (stage.set is field-wide), the varietal id for a baby block. */
export function stageScope(babyVarietalId: string | null): string {
  return babyVarietalId || "field";
}

export function stageRecordId(fieldId: string, season: number, scope: string, toStage: string): string {
  return `stg:${fieldId}:${season}:${scope}:${toStage}`;
}

export function snapshotId(fieldId: string, season: number, scope: string, kind: string, stage: string): string {
  return `snp:${fieldId}:${season}:${scope}:${kind}:${stage}`;
}

/**
 * Milliseconds for a device ISO stamp or a Postgres `timestamptz::text` stamp
 * ("2026-11-17 17:05:00.123456+00", "…:00.5+00"). Unreadable → 0. Never compare stamps as strings.
 */
export function stampMs(value: string | null | undefined): number {
  if (typeof value !== "string" || !value.trim()) return 0;
  let text = value.trim().replace(" ", "T");
  text = text.replace(/\.(\d+)/, (_match, digits: string) => `.${`${digits}00`.slice(0, 3)}`);
  text = text.replace(/([+-]\d{2})$/, "$1:00");
  const ms = Date.parse(text);
  return Number.isFinite(ms) ? ms : 0;
}

/** The same instant as ISO (`…Z`), or `fallback` when unreadable. */
export function isoStamp(value: string | null | undefined, fallback: string): string {
  const ms = stampMs(value);
  return ms > 0 ? new Date(ms).toISOString() : fallback;
}

export type PlanStageMoveInput = {
  fieldId: string;
  season: number;
  scope: string;
  fromStage: string | null;
  toStage: string;
  forward: boolean;
  rail: readonly string[];
  kind: "stage" | "season_close";
  snapshotSeason: number;
  payload: unknown;
  nowIso: string;
};

export type PlanStageMoveResult = {
  upsert: StageRecord[];
  tombstoneIds: string[];
  snapshots: SeasonSnapshot[];
};

/** Pure. Forward → one record + one snapshot (deterministic ids). Step back → tombstones only, no new record. */
export function planStageMove(input: PlanStageMoveInput): PlanStageMoveResult {
  const { fieldId, season, scope, fromStage, toStage, forward, rail, kind, snapshotSeason, payload, nowIso } = input;
  const varietalId = scope === "field" ? null : scope;
  if (forward) {
    return {
      upsert: [{
        id: stageRecordId(fieldId, season, scope, toStage),
        fieldId, varietalId, season, fromStage, toStage,
        advancedAt: nowIso, authorUserId: null, updatedAt: nowIso, deletedAt: null,
      }],
      tombstoneIds: [],
      snapshots: [{
        id: snapshotId(fieldId, snapshotSeason, scope, kind, toStage),
        fieldId, varietalId, season: snapshotSeason, kind, stage: toStage,
        takenAt: nowIso, authorUserId: null, payload, updatedAt: nowIso, deletedAt: null,
      }],
    };
  }
  const tombstoneIds: string[] = [];
  const snapshots: SeasonSnapshot[] = [];
  const fromIdx = fromStage ? rail.indexOf(fromStage) : -1;
  const toIdx = rail.indexOf(toStage);
  if (fromIdx >= 0 && toIdx >= 0 && fromIdx > toIdx) {
    for (let index = toIdx + 1; index <= fromIdx; index += 1) {
      const stage = rail[index]!;
      tombstoneIds.push(stageRecordId(fieldId, season, scope, stage));
      snapshots.push({
        id: snapshotId(fieldId, snapshotSeason, scope, "stage", stage),
        fieldId, varietalId, season: snapshotSeason, kind: "stage", stage,
        takenAt: nowIso, authorUserId: null, payload: null, updatedAt: nowIso, deletedAt: nowIso,
      });
    }
  }
  return { upsert: [], tombstoneIds, snapshots };
}

/**
 * FX-12. Full tombstone rows for a step back, one per `planStageMove(input).tombstoneIds` id, in the same order,
 * so a row this device never pulled is still undone on the server. Forward → [].
 */
export function stageTombstoneRows(input: PlanStageMoveInput): StageRecord[] {
  if (input.forward) return [];
  const ids = planStageMove(input).tombstoneIds;
  if (ids.length === 0) return [];
  const { fieldId, season, scope, rail, toStage, nowIso } = input;
  const varietalId = scope === "field" ? null : scope;
  const first = rail.indexOf(toStage) + 1;
  return ids.map((id, offset) => ({
    id,
    fieldId,
    varietalId,
    season,
    fromStage: rail[first + offset - 1] ?? null,
    toStage: rail[first + offset]!,
    advancedAt: nowIso,
    authorUserId: null,
    updatedAt: nowIso,
    deletedAt: nowIso,
  }));
}

/** The doc after the ops a move committed, through the same reducer. A fold that fails keeps the doc it had. */
export function foldOps(doc: FieldDoc, ops: readonly Op[]): FieldDoc {
  let after = doc;
  for (const op of ops) {
    const next = applyOp(after, { ...op, baseVersion: after.version } as Op);
    if (next.ok) after = next.doc;
  }
  return after;
}

/** Read-time collapse for legacy random-id rows. Writes nothing. */
export function liveStageRecords(rows: readonly StageRecord[]): StageRecord[] {
  const groups = new Map<string, StageRecord>();
  for (const row of rows) {
    if (!row || row.deletedAt) continue;
    const key = `${row.fieldId}|${row.season}|${row.varietalId ?? "field"}|${row.toStage}`;
    const have = groups.get(key);
    if (!have || stampMs(row.advancedAt) > stampMs(have.advancedAt)) groups.set(key, row);
  }
  return [...groups.values()];
}

export function liveSnapshots(rows: readonly SeasonSnapshot[]): SeasonSnapshot[] {
  const groups = new Map<string, SeasonSnapshot>();
  for (const row of rows) {
    if (!row || row.deletedAt) continue;
    const key = `${row.fieldId}|${row.season}|${row.varietalId ?? "field"}|${row.kind}|${row.stage ?? ""}`;
    const have = groups.get(key);
    if (!have || stampMs(row.takenAt) > stampMs(have.takenAt)) groups.set(key, row);
  }
  return [...groups.values()];
}

/** Moved here from stage-sync.ts unchanged, except: id cap 160 (a baby id is ~93 chars). */
export function asStage(value: unknown): StageRecord | null {
  if (!value || typeof value !== "object") return null;
  const row = value as Partial<StageRecord>;
  if (typeof row.id !== "string" || !row.id) return null;
  if (typeof row.fieldId !== "string" || !row.fieldId) return null;
  if (typeof row.toStage !== "string" || !row.toStage) return null;
  if (typeof row.season !== "number") return null;
  return {
    id: row.id.slice(0, 160),
    fieldId: row.fieldId.slice(0, 80),
    varietalId: typeof row.varietalId === "string" ? row.varietalId.slice(0, 80) : null,
    season: row.season,
    fromStage: typeof row.fromStage === "string" ? row.fromStage : null,
    toStage: row.toStage.slice(0, 40),
    advancedAt: typeof row.advancedAt === "string" && row.advancedAt ? row.advancedAt : new Date().toISOString(),
    authorUserId: null,
    updatedAt: typeof row.updatedAt === "string" && row.updatedAt ? row.updatedAt : new Date().toISOString(),
    deletedAt: typeof row.deletedAt === "string" ? row.deletedAt : null,
  };
}

/** Moved here from stage-sync.ts unchanged, except: id cap 160 and deletedAt is read. */
export function asSnapshot(value: unknown): SeasonSnapshot | null {
  if (!value || typeof value !== "object") return null;
  const row = value as Partial<SeasonSnapshot>;
  if (typeof row.id !== "string" || !row.id) return null;
  if (typeof row.fieldId !== "string" || !row.fieldId) return null;
  if (row.kind !== "stage" && row.kind !== "season_close") return null;
  if (typeof row.season !== "number") return null;
  return {
    id: row.id.slice(0, 160),
    fieldId: row.fieldId.slice(0, 80),
    varietalId: typeof row.varietalId === "string" ? row.varietalId.slice(0, 80) : null,
    season: row.season,
    kind: row.kind,
    stage: typeof row.stage === "string" ? row.stage.slice(0, 40) : null,
    takenAt: typeof row.takenAt === "string" && row.takenAt ? row.takenAt : new Date().toISOString(),
    authorUserId: null,
    payload: row.payload ?? {},
    updatedAt: typeof row.updatedAt === "string" && row.updatedAt ? row.updatedAt : new Date().toISOString(),
    deletedAt: typeof row.deletedAt === "string" ? row.deletedAt : null,
  };
}
