import { createServerFn } from "@tanstack/react-start";
import { notFound } from "@tanstack/react-router";
import { getSql } from "@/lib/db";
import { handleMasterAccess, handleMasterFarms, handleMasterRequest, handleSetFarmPaid, type OwnerAuditRow } from "./handler.ts";
import { flipFarmPaid, loadMasterFarms } from "./farms.ts";
import type { TotalsInput } from "./totals.ts";

/** Signed-out (or auth off / failing) is nulls, never a throw: /master must 404, not 401. */
async function sessionUser(): Promise<{ id: string | null; email: string | null }> {
  const { getSessionUser } = await import("@/lib/auth/verify.server");
  const user = await getSessionUser().catch(() => null);
  return { id: user?.id ?? null, email: user?.email ?? null };
}

type Sql = Awaited<ReturnType<typeof getSql>>;

/** SELECT only. Columns follow the live migrations, not the GitHub guesses. */
async function loadMasterInput(sql: Sql): Promise<TotalsInput> {
  const [users] = await sql<{ n: number }>`select count(*)::int as n from "user"`;
  const fields = await sql<{ id: string; doc: unknown; deleted: boolean; sample: boolean }>`
    select id, doc, (deleted_at is not null) as deleted, coalesce(is_sample, false) as sample from fields`;
  const sends = await sql<{ id: string; field_id: string; deleted: boolean; body: unknown }>`
    select id, field_id, (deleted_at is not null) as deleted, body from send_records`;
  const stock = await sql<{ id: string; kind: string; deleted: boolean; body: unknown }>`
    select id, kind, (deleted_at is not null) as deleted, body from stock_records`;
  const device = await sql<{ store: string; id: string; field_id: string; deleted: boolean; body: unknown }>`
    select store, id, field_id, (deleted_at is not null) as deleted, body from device_records where store = 'lab-report'`;
  const stages = await sql<{ id: string; field_id: string; deleted: boolean; season: number | null }>`
    select id, field_id, (deleted_at is not null) as deleted, season from stage_records`;
  const writes = await sql<{ user_id: string | null; at: string }>`
    select actor_id as user_id, created_at::text as at from applied_ops
    union all
    select null::text as user_id, "at"::text as at from write_events`;
  const obj = (value: unknown): Record<string, unknown> => {
    const parsed = typeof value === "string" ? (JSON.parse(value) as unknown) : value;
    return parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : {};
  };
  return {
    accounts: Number(users?.n ?? 0),
    fields: fields.map((row) => {
      const doc = obj(row.doc);
      return { id: row.id, lat: typeof doc.lat === "number" ? doc.lat : null, deleted: row.deleted, sample: row.sample, doc: doc as TotalsInput["fields"][number]["doc"] };
    }),
    sends: sends.map((row) => {
      const entry = obj(obj(row.body).entry);
      return {
        id: row.id,
        fieldId: row.field_id,
        deleted: row.deleted,
        entry: { date: typeof entry.date === "string" ? entry.date : null, planSeason: typeof entry.planSeason === "number" ? entry.planSeason : null },
      };
    }),
    stages: stages.map((row) => ({ id: row.id, fieldId: row.field_id, deleted: row.deleted, season: typeof row.season === "number" ? row.season : null })),
    stock: stock.map((row) => {
      const body = obj(row.body);
      return { id: row.id, kind: row.kind, deleted: row.deleted, date: typeof body.date === "string" ? body.date : null };
    }),
    device: device.map((row) => ({ store: row.store, id: row.id, fieldId: row.field_id, deleted: row.deleted, body: obj(row.body) })),
    writes: writes.map((row) => ({ userId: row.user_id, at: row.at })),
  };
}

async function insertOwnerAudit(sql: Sql, row: OwnerAuditRow): Promise<void> {
  await sql`insert into owner_audit (user_id, action, path, detail)
    values (${row.userId}, ${row.action}, ${row.path}, ${JSON.stringify(row.detail)}::jsonb)`;
}

export const getMasterTotals = createServerFn({ method: "GET" }).handler(async () => {
  const sql = await getSql();
  const session = await sessionUser();
  const result = await handleMasterRequest({
    userId: session.id,
    userEmail: session.email,
    now: new Date().toISOString(),
    loadInput: () => loadMasterInput(sql),
    insertAudit: (row) => insertOwnerAudit(sql, row),
  });
  if (result.status === 404) throw notFound();
  return result.totals;
});

/** Owner-only farm list for /master. SELECT only; the page view is audited by getMasterTotals. */
export const getMasterFarms = createServerFn({ method: "GET" }).handler(async () => {
  const sql = await getSql();
  const session = await sessionUser();
  const result = await handleMasterFarms({
    userId: session.id,
    userEmail: session.email,
    loadFarms: () => loadMasterFarms(sql),
  });
  if (result.status === 404) throw notFound();
  return result.farms;
});

/** Owner-only Paid switch. One owner_audit row per real flip, in the same statement. */
export const setFarmPaid = createServerFn({ method: "POST" })
  .validator((input: { farmId: string; paid: boolean }) => input)
  .handler(async ({ data }) => {
    const sql = await getSql();
    const session = await sessionUser();
    const result = await handleSetFarmPaid({
      userId: session.id,
      userEmail: session.email,
      farmId: data.farmId,
      paid: data.paid,
      flip: (farmId, paid, userId) => flipFarmPaid(sql, farmId, paid, userId),
    });
    if (result.status === 404) throw notFound();
    return result.result;
  });

/** Field-app entry flag. False for signed-out and non-owners. Writes nothing. */
export const masterAccess = createServerFn({ method: "GET" }).handler(async () => {
  const session = await sessionUser();
  return handleMasterAccess({ userEmail: session.email });
});
