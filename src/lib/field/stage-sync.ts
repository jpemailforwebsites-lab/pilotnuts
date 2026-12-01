import { createServerFn } from "@tanstack/react-start";
import { authMiddleware } from "@/lib/auth/middleware";
import { memberAccessOf } from "./member-access.ts";
import { memberCanWrite } from "./member-gate.ts";
import { activeFarmOf } from "./farm-access.ts";
import { getSql } from "@/lib/db";
import { type StageRecord } from "./stage-log.ts";
import { type SeasonSnapshot, type SnapshotIndexRow } from "./snapshot-log.ts";
import { asSnapshot, asStage, isoStamp } from "./stage-keys.ts";

export { absorbRemoteStages } from "./stage-log.ts";

type StageRow = {
  id: string;
  field_id: string;
  varietal_id: string | null;
  season: number;
  from_stage: string | null;
  to_stage: string;
  advanced_at: string;
  author_user_id: string | null;
  updated_at: string;
  deleted_at: string | null;
};

/** Signed-in stage advances + snapshots. Upsert only when the incoming stamp is newer. Author stamped server-side. */
export const syncStages = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: { records?: unknown; snapshots?: unknown; farmId?: string }) => input)
  .handler(async ({ context, data }): Promise<{ ok: true; records: StageRecord[]; snapshots: SnapshotIndexRow[] } | { ok: false; reason: string; records: StageRecord[]; snapshots: SnapshotIndexRow[] }> => {
    const sql = await getSql();
    // G-0: the shared member rule (editor or higher; no row or a removed row is refused). Refusal below unchanged.
    if (!memberCanWrite(await memberAccessOf(context.userId, undefined, data.farmId))) {
      return { ok: false, reason: "View only or no access", records: [], snapshots: [] };
    }
    const farm = await activeFarmOf(context.userId, undefined, data.farmId);
    if (!farm) return { ok: false, reason: "View only or no access", records: [], snapshots: [] };

    const fieldRows = await sql<{ id: string }>`select id from fields where farm_id = ${farm.farmId} and deleted_at is null`;
    const allowedFields = new Set(fieldRows.map((r) => r.id));

    const incoming = (Array.isArray(data.records) ? data.records : [])
      .map(asStage)
      .filter((row): row is StageRecord => row != null && allowedFields.has(row.fieldId));

    for (const rec of incoming) {
      await sql`insert into stage_records (farm_id, id, field_id, varietal_id, season, from_stage, to_stage, advanced_at, author_user_id, updated_at, deleted_at)
        values (${farm.farmId}, ${rec.id}, ${rec.fieldId}, ${rec.varietalId}, ${rec.season}, ${rec.fromStage}, ${rec.toStage}, ${rec.advancedAt}, ${context.userId}, ${rec.updatedAt}, ${rec.deletedAt})
        on conflict (id) do update set
          field_id = excluded.field_id,
          varietal_id = excluded.varietal_id,
          season = excluded.season,
          from_stage = excluded.from_stage,
          to_stage = excluded.to_stage,
          advanced_at = excluded.advanced_at,
          author_user_id = excluded.author_user_id,
          updated_at = excluded.updated_at,
          deleted_at = excluded.deleted_at
        where stage_records.farm_id = ${farm.farmId} and stage_records.updated_at < excluded.updated_at`;
    }

    const snaps = (Array.isArray(data.snapshots) ? data.snapshots : [])
      .map(asSnapshot)
      .filter((row): row is SeasonSnapshot => row != null && allowedFields.has(row.fieldId));

    for (const snap of snaps) {
      await sql`insert into season_snapshots (farm_id, id, field_id, varietal_id, season, kind, stage, taken_at, author_user_id, payload, updated_at, deleted_at)
        values (${farm.farmId}, ${snap.id}, ${snap.fieldId}, ${snap.varietalId}, ${snap.season}, ${snap.kind}, ${snap.stage}, ${snap.takenAt}, ${context.userId}, ${JSON.stringify(snap.payload)}::jsonb, ${snap.updatedAt}, ${snap.deletedAt ?? null})
        on conflict (id) do update set
          field_id = excluded.field_id,
          varietal_id = excluded.varietal_id,
          season = excluded.season,
          kind = excluded.kind,
          stage = excluded.stage,
          taken_at = case when excluded.deleted_at is not null then season_snapshots.taken_at else excluded.taken_at end,
          author_user_id = excluded.author_user_id,
          payload = case when excluded.deleted_at is not null then season_snapshots.payload else excluded.payload end,
          updated_at = excluded.updated_at,
          deleted_at = excluded.deleted_at
        where season_snapshots.farm_id = ${farm.farmId} and season_snapshots.updated_at < excluded.updated_at`;
    }

    const rows = await sql<StageRow>`
      select id, field_id, varietal_id, season, from_stage, to_stage, advanced_at::text as advanced_at, author_user_id, updated_at::text as updated_at, deleted_at::text as deleted_at
      from stage_records
      where field_id = any(${[...allowedFields]}) and farm_id = ${farm.farmId}
      order by updated_at asc`;
    const records = rows.map((row) => ({
      id: row.id,
      fieldId: row.field_id,
      varietalId: row.varietal_id,
      season: row.season,
      fromStage: row.from_stage,
      toStage: row.to_stage,
      advancedAt: row.advanced_at,
      authorUserId: row.author_user_id,
      updatedAt: row.updated_at,
      deletedAt: row.deleted_at,
    }));
    type SnapshotIndexDbRow = {
      id: string; field_id: string; varietal_id: string | null; season: number; kind: "stage" | "season_close";
      stage: string | null; taken_at: string; updated_at: string; deleted_at: string | null;
    };
    const snapRows = await sql<SnapshotIndexDbRow>`
      select id, field_id, varietal_id, season, kind, stage, taken_at::text as taken_at, updated_at::text as updated_at, deleted_at::text as deleted_at
      from season_snapshots
      where field_id = any(${[...allowedFields]}) and farm_id = ${farm.farmId}
      order by updated_at asc`;
    const snapshots = snapRows.map((row) => ({
      id: row.id,
      fieldId: row.field_id,
      varietalId: row.varietal_id,
      season: row.season,
      kind: row.kind,
      stage: row.stage,
      takenAt: isoStamp(row.taken_at, row.taken_at),
      updatedAt: isoStamp(row.updated_at, row.updated_at),
      deletedAt: row.deleted_at ? isoStamp(row.deleted_at, row.deleted_at) : null,
    }));
    return { ok: true, records, snapshots };
  });
