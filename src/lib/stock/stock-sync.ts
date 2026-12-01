import { createServerFn } from "@tanstack/react-start";
import { authMiddleware } from "@/lib/auth/middleware";
import { getSql } from "@/lib/db";
import type { StockKind, StockRecord } from "./merge.ts";
import { activeFarmOf } from "../field/farm-access.ts";
import { memberAccessOf } from "../field/member-access.ts";
import { memberCanWrite } from "../field/member-gate.ts";

function asRecord(value: unknown): StockRecord | null {
  if (!value || typeof value !== "object") return null;
  const row = value as Partial<StockRecord>;
  if (typeof row.id !== "string" || !row.id) return null;
  if (row.kind !== "movement" && row.kind !== "lot" && row.kind !== "bottle") return null;
  const updatedAt = typeof row.updatedAt === "string" && row.updatedAt ? row.updatedAt : "1970-01-01T00:00:00.000Z";
  return {
    id: row.id.slice(0, 80),
    kind: row.kind,
    updatedAt,
    deletedAt: typeof row.deletedAt === "string" ? row.deletedAt : null,
    body: row.body ?? {},
  };
}

/** Signed-in stock. Upsert only when the incoming stamp is newer, so a repeat upload is a no-op. */
export const syncStock = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: { records?: unknown; farmId?: string }) => input)
  .handler(async ({ context, data }): Promise<{ ok: true; records: StockRecord[] } | { ok: false; reason: string; records: StockRecord[] }> => {
    const sql = await getSql();
    // G-0: editor or higher. A caller with no members row, or a removed row, is refused too.
    if (!memberCanWrite(await memberAccessOf(context.userId, undefined, data.farmId))) return { ok: false, reason: "View only", records: [] };
    const farm = await activeFarmOf(context.userId, undefined, data.farmId);
    if (!farm) return { ok: false, reason: "View only", records: [] };
    const incoming = (Array.isArray(data.records) ? data.records : []).slice(0, 500).map(asRecord).filter((row): row is StockRecord => row != null);
    for (const rec of incoming) {
      const deleted = rec.deletedAt;
      await sql`insert into stock_records (farm_id, id, kind, body, updated_at, deleted_at)
        values (${farm.farmId}, ${rec.id}, ${rec.kind}, ${JSON.stringify(rec.body)}::jsonb, ${rec.updatedAt}, ${deleted})
        on conflict (id) do update set
          kind = excluded.kind,
          body = excluded.body,
          updated_at = excluded.updated_at,
          deleted_at = excluded.deleted_at
        where stock_records.farm_id = ${farm.farmId} and stock_records.updated_at < excluded.updated_at`;
    }
    const rows = await sql<{ id: string; kind: StockKind; body: unknown; updated_at: string; deleted_at: string | null }>`
      select id, kind, body, updated_at::text as updated_at, deleted_at::text as deleted_at
      from stock_records
      where farm_id = ${farm.farmId}
      order by updated_at asc`;
    const records: StockRecord[] = rows.map((row) => ({
      id: row.id,
      kind: row.kind,
      updatedAt: row.updated_at,
      deletedAt: row.deleted_at,
      body: row.body,
    }));
    return { ok: true, records };
  });
