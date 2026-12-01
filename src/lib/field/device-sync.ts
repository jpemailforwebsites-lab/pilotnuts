import { createServerFn } from "@tanstack/react-start";
import { authMiddleware } from "@/lib/auth/middleware";
import { getSql } from "@/lib/db";
import { DEVICE_BATCH, type DeviceRecord } from "./device-records.ts";
import { activeFarmOf } from "./farm-access.ts";
import { memberAccessOf } from "./member-access.ts";
import { memberCanRead, memberCanWrite } from "./member-gate.ts";

function asRecord(value: unknown): DeviceRecord | null {
  if (!value || typeof value !== "object") return null;
  const row = value as Partial<DeviceRecord>;
  if (typeof row.store !== "string" || !row.store) return null;
  if (typeof row.id !== "string" || !row.id) return null;
  if (typeof row.updatedAt !== "string" || !row.updatedAt) return null;
  const body = row.body && typeof row.body === "object" ? row.body : {};
  return {
    store: row.store.slice(0, 80),
    id: row.id.slice(0, 200),
    fieldId: typeof row.fieldId === "string" ? row.fieldId.slice(0, 200) : "",
    body,
    updatedAt: row.updatedAt,
    deletedAt: typeof row.deletedAt === "string" && row.deletedAt ? row.deletedAt : null,
  };
}

/** G-0: true for anyone who may not write (viewer, removed, or no members row). The name is kept for its callers. */
async function viewer(userId: string, preferredFarmId?: string | null): Promise<boolean> {
  return !memberCanWrite(await memberAccessOf(userId, undefined, preferredFarmId));
}

/** Signed-in device settings. A newer stamp replaces the row. Tombstones stay. */
export const syncDeviceRecords = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: { records?: unknown; deviceId?: string; farmId?: string }) => input)
  .handler(async ({ context, data }): Promise<{ ok: true; records: DeviceRecord[] } | { ok: false; reason: string; records: DeviceRecord[] }> => {
    if (await viewer(context.userId, data.farmId)) return { ok: false, reason: "View only", records: [] };
    const farm = await activeFarmOf(context.userId, undefined, data.farmId);
    if (!farm) return { ok: false, reason: "View only", records: [] };
    const sql = await getSql();
    const deviceId = typeof data.deviceId === "string" ? data.deviceId.slice(0, 80) : "";
    const incoming = (Array.isArray(data.records) ? data.records : []).slice(0, DEVICE_BATCH).map(asRecord).filter((row): row is DeviceRecord => row != null);
    for (const rec of incoming) {
      const deleted = rec.deletedAt;
      await sql`insert into device_records (farm_id, store, id, field_id, body, updated_at, deleted_at, user_id, device_id)
        values (${farm.farmId}, ${rec.store}, ${rec.id}, ${rec.fieldId}, ${JSON.stringify(rec.body)}::jsonb, ${rec.updatedAt}, ${deleted}, ${context.userId}, ${deviceId})
        on conflict (farm_id, store, id) do update set
          field_id = excluded.field_id,
          body = excluded.body,
          updated_at = excluded.updated_at,
          deleted_at = excluded.deleted_at,
          user_id = excluded.user_id,
          device_id = excluded.device_id
        where device_records.updated_at < excluded.updated_at`;
    }
    const rows = await sql<{ store: string; id: string; field_id: string; body: unknown; updated_at: string; deleted_at: string | null }>`
      select store, id, field_id, body, updated_at::text as updated_at, deleted_at::text as deleted_at
      from device_records
      where farm_id = ${farm.farmId}
      order by updated_at asc`;
    return {
      ok: true,
      records: rows.map((row) => ({
        store: row.store,
        id: row.id,
        fieldId: row.field_id ?? "",
        body: row.body,
        updatedAt: row.updated_at,
        deletedAt: row.deleted_at,
      })),
    };
  });

/** One pre-migration copy per id. A repeat insert does nothing. */
export const saveDeviceSnapshot = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: { id?: unknown; deviceId?: unknown; keys?: unknown; farmId?: string }) => input)
  .handler(async ({ context, data }): Promise<{ ok: true; id: string } | { ok: false; reason: string; id: string }> => {
    if (await viewer(context.userId, data.farmId)) return { ok: false, reason: "View only", id: "" };
    const farm = await activeFarmOf(context.userId, undefined, data.farmId);
    if (!farm) return { ok: false, reason: "View only", id: "" };
    const id = typeof data.id === "string" ? data.id.slice(0, 200) : "";
    if (!id) return { ok: false, reason: "Missing snapshot", id: "" };
    const deviceId = typeof data.deviceId === "string" ? data.deviceId.slice(0, 80) : "";
    const keys = data.keys && typeof data.keys === "object" ? data.keys : {};
    const bytes = JSON.stringify(keys).length;
    const sql = await getSql();
    const existing = await sql<{ farm_id: string }>`select farm_id from device_snapshots where id = ${id} limit 1`;
    if (existing[0]) return existing[0].farm_id === farm.farmId ? { ok: true, id } : { ok: true, id };
    await sql`insert into device_snapshots (farm_id, id, device_id, user_id, bytes, keys)
      values (${farm.farmId}, ${id}, ${deviceId}, ${context.userId}, ${bytes}, ${JSON.stringify(keys)}::jsonb)
      on conflict (id) do nothing`;
    return { ok: true, id };
  });

/** One lab file per call. A newer stamp replaces the bytes. */
export const putLabFile = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: { reportId?: unknown; fileName?: unknown; data?: unknown; updatedAt?: unknown; farmId?: string }) => input)
  .handler(async ({ context, data }): Promise<{ ok: true; reportId: string } | { ok: false; reason: string; reportId: string }> => {
    if (await viewer(context.userId, data.farmId)) return { ok: false, reason: "View only", reportId: "" };
    const farm = await activeFarmOf(context.userId, undefined, data.farmId);
    if (!farm) return { ok: false, reason: "View only", reportId: "" };
    const reportId = typeof data.reportId === "string" ? data.reportId.slice(0, 200) : "";
    const fileData = typeof data.data === "string" ? data.data : "";
    if (!reportId || !fileData) return { ok: false, reason: "Missing file", reportId };
    const fileName = typeof data.fileName === "string" ? data.fileName.slice(0, 200) : "";
    const updatedAt = typeof data.updatedAt === "string" && data.updatedAt ? data.updatedAt : new Date().toISOString();
    const sql = await getSql();
    const existing = await sql<{ farm_id: string }>`select farm_id from lab_files where report_id = ${reportId} limit 1`;
    if (existing[0] && existing[0].farm_id !== farm.farmId) return { ok: false, reason: "Missing file", reportId };
    await sql`insert into lab_files (farm_id, report_id, file_name, data, updated_at)
      values (${farm.farmId}, ${reportId}, ${fileName}, ${fileData}, ${updatedAt})
      on conflict (report_id) do update set
        file_name = excluded.file_name,
        data = excluded.data,
        updated_at = excluded.updated_at,
        deleted_at = null
      where lab_files.updated_at < excluded.updated_at and lab_files.farm_id = ${farm.farmId}`;
    return { ok: true, reportId };
  });

/** The original report bytes. They are not copied back into the device store. */
export const getLabFile = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: { reportId?: unknown; farmId?: string }) => input)
  .handler(async ({ context, data }): Promise<{ ok: true; reportId: string; fileName: string; data: string } | { ok: false; reason: string }> => {
    const reportId = typeof data.reportId === "string" ? data.reportId.slice(0, 200) : "";
    if (!reportId) return { ok: false, reason: "Missing file" };
    // G-0: active members only. A non-member gets the same answer as a missing file.
    if (!memberCanRead(await memberAccessOf(context.userId, undefined, data.farmId))) return { ok: false, reason: "Missing file" };
    const farm = await activeFarmOf(context.userId, undefined, data.farmId);
    if (!farm) return { ok: false, reason: "Missing file" };
    const sql = await getSql();
    const rows = await sql<{ report_id: string; file_name: string; data: string; deleted_at: string | null }>`
      select report_id, file_name, data, deleted_at::text as deleted_at
      from lab_files
      where report_id = ${reportId} and farm_id = ${farm.farmId}
      limit 1`;
    const row = rows[0];
    if (!row || row.deleted_at) return { ok: false, reason: "Missing file" };
    return { ok: true, reportId: row.report_id, fileName: row.file_name, data: row.data };
  });
