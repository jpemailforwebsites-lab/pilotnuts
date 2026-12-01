import { createServerFn } from "@tanstack/react-start";
import { authMiddleware } from "@/lib/auth/middleware";
import { getSql } from "@/lib/db";
import { applyOp, applyPaintNewest, isStructural, laborCategoryOrDateMissing, sameLaborEntry, summarizeOp, touchedCells, BATCH_MAX } from "./ops.ts";
import { appliedOpRepeat, opRowsForField } from "./paint-chunks.ts";
import { droppedIdSet, normalizeDoc, omitDropped } from "./doc.ts";
import { noteWrite, repairBlankLabor, restoreClearedVines } from "./proof.server.ts";
import { type BookRole, type BookSettings, type FieldDoc, type LaborEntry, type Op, DEFAULT_SETTINGS } from "./types.ts";
import { cleanFarmName, settingsFromRow } from "./farm-name.ts";
import { resolveOwner, type Member } from "./roles.ts";
import { activeFarmOf, fieldInFarm, needsFarmName, lockUser, unlockUser, nameFarmCore, mirrorFarmName, myRoleFarmShape, createEmptyFarm, listActiveFarms, joinInvitedFarms, removedFrom } from "./farm-access.ts";
import { memberAccessOf } from "./member-access.ts";
import { memberAccess, memberCanManage, memberCanRead, memberCanWrite } from "./member-gate.ts";
import { unionSends } from "./send-union.ts";
import { replayAppliedWithoutRow } from "./order-8.ts";
import { unpaidApplyPlanReason } from "./paid-gate.ts";

type FieldRow = {
  id: string;
  doc: FieldDoc | string;
  version: number;
  deleted_at: string | null;
};

function laborWrite(op: Op): op is Extract<Op, { type: "labor.upsert" | "labor.add" | "labor.update" }> {
  return op.type === "labor.upsert" || op.type === "labor.add" || op.type === "labor.update";
}

function laborMissing(op: Op): boolean {
  if (laborWrite(op)) return laborCategoryOrDateMissing(op.entry);
  if (op.type === "labor.bulkAdd") return op.entries.some((entry) => laborCategoryOrDateMissing(entry));
  return false;
}

async function persistLabor(sql: Awaited<ReturnType<typeof getSql>>, fieldId: string, entry: LaborEntry, at: string, userId: string, deviceId: string) {
  const valve = entry.category === "irrigation" ? (entry.valveId ?? "") : "";
  const projectId = entry.projectId ?? "";
  const projectName = entry.projectName ?? "";
  await sql`insert into labor_revs (entry_id, field_id, hours, updated_at, user_id, device_id, category, work_date, varietal_id, valve_id, project_id, project_name, deleted_at)
    values (${entry.id}, ${fieldId}, ${entry.hours}, ${at}, ${userId}, ${deviceId}, ${entry.category ?? ""}, ${entry.date}, ${entry.varietalId ?? ""}, ${valve}, ${projectId}, ${projectName}, null)
    on conflict (entry_id) do update set
      hours = excluded.hours,
      updated_at = excluded.updated_at,
      field_id = excluded.field_id,
      user_id = excluded.user_id,
      device_id = excluded.device_id,
      category = excluded.category,
      work_date = excluded.work_date,
      varietal_id = excluded.varietal_id,
      valve_id = excluded.valve_id,
      project_id = excluded.project_id,
      project_name = excluded.project_name,
      deleted_at = null
    where labor_revs.updated_at <= excluded.updated_at`;
}

function asDoc(value: FieldDoc | string): FieldDoc {
  const doc = typeof value === "string" ? (JSON.parse(value) as FieldDoc) : value;
  return normalizeDoc(doc);
}

function asStringList(value: unknown): string[] {
  if (Array.isArray(value)) return value.map(String);
  if (typeof value === "string") {
    try {
      const parsed = JSON.parse(value) as unknown;
      return Array.isArray(parsed) ? parsed.map(String) : [];
    } catch {
      return [];
    }
  }
  return [];
}

async function readSettings(farmId: string): Promise<BookSettings> {
  const sql = await getSql();
  const rows = await sql<{
    timezone: string;
    area_unit: string;
    volume_unit: string;
    temp_unit: string;
    length_unit: string;
    water_season_start: string;
    labor_season_start: string;
    headland_ft: number;
    farm_name: string;
  }>`select timezone, area_unit, volume_unit, temp_unit, length_unit, water_season_start, labor_season_start, headland_ft, farm_name from settings where farm_id = ${farmId}`;
  return settingsFromRow(rows[0]);
}

async function readFields(farmId: string): Promise<FieldDoc[]> {
  const sql = await getSql();
  const rows = await sql<FieldRow>`select id, doc, version, deleted_at::text as deleted_at from fields where farm_id = ${farmId} and coalesce(is_sample, false) = false order by name asc`;
  const docs: FieldDoc[] = [];
  for (const row of rows) {
    const doc = asDoc(row.doc);
    doc.id = row.id;
    doc.version = Number(row.version);
    doc.deletedAt = row.deleted_at;
    docs.push(doc);
  }
  return docs;
}

async function ensureDailyBackups(farmId: string): Promise<void> {
  const sql = await getSql();
  const rows = await sql<{ id: string; doc: FieldDoc | string }>`select id, doc from fields where farm_id = ${farmId} and deleted_at is null`;
  const today = new Date().toISOString().slice(0, 10);
  for (const row of rows) {
    const doc = asDoc(row.doc);
    await sql`insert into field_backups (field_id, day, states, labor)
      values (${row.id}, ${today}, ${JSON.stringify(doc.states)}::jsonb, ${JSON.stringify(doc.labor ?? [])}::jsonb)
      on conflict (field_id, day) do nothing`;
  }
  await sql`delete from field_backups where day < (current_date - interval '30 days')
    and field_id in (select id from fields where farm_id = ${farmId})`;
}

function revMillis(value: unknown): number {
  if (value instanceof Date) return value.getTime();
  const ms = Date.parse(String(value ?? ""));
  return Number.isFinite(ms) ? ms : Number.NaN;
}

async function actorName(userId: string): Promise<string> {
  const sql = await getSql();
  try {
    const rows = await sql<{ name: string }>`select name from "user" where id = ${userId} limit 1`;
    return rows[0]?.name || "Editor";
  } catch {
    return "Editor";
  }
}

async function userEmail(userId: string): Promise<string> {
  const sql = await getSql();
  try {
    const rows = await sql<{ email: string }>`select email from "user" where id = ${userId} limit 1`;
    return (rows[0]?.email ?? "").trim().toLowerCase();
  } catch {
    return "";
  }
}

function isRole(value: string): value is "editor" | "viewer" {
  return value === "editor" || value === "viewer";
}

function cleanEmail(value: string): string | null {
  const email = value.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 200) return null;
  return email;
}

async function ensureMember(userId: string, preferredFarmId?: string | null): Promise<"owner" | "editor" | "viewer"> {
  const farm = await activeFarmOf(userId, undefined, preferredFarmId);
  if (!farm || farm.access === "none") return "viewer";
  return farm.role;
}

export type Person = { user_id: string; role: BookRole; display_name: string; email: string };
export type Invite = { email: string; role: BookRole; created_at: string };
export type AccessRequestRow = { user_id: string; display_name: string; email: string; created_at: string };
export type PersonActivity = { at: string; summary: string };

export const listBook = createServerFn({ method: "GET" })
  .validator((input: { farmId?: string } | undefined) => ({ farmId: input?.farmId ?? "" }))
  .handler(async ({ data }) => {
  const { getSessionUser } = await import("@/lib/auth/verify.server");
  const user = await getSessionUser().catch(() => null);
  if (!user) return { settings: { ...DEFAULT_SETTINGS }, fields: [] as FieldDoc[], access: "none" as const };
  const farm = await activeFarmOf(user.id, undefined, data.farmId);
  if (!farm) return { settings: { ...DEFAULT_SETTINGS }, fields: [] as FieldDoc[], access: "none" as const };
  await ensureDailyBackups(farm.farmId).catch(() => undefined);
  const [settings, fields] = await Promise.all([readSettings(farm.farmId), readFields(farm.farmId)]);
  return { settings, fields, access: "member" as const };
});

export const myRole = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .validator((input: { farmId?: string } | undefined) => ({ farmId: input?.farmId ?? "" }))
  .handler(async ({ context, data }) => {
    try {
      try {
        await joinInvitedFarms(context.userId);
      } catch {
        // Invites wait for the next sign-in check.
      }
      const farm = await activeFarmOf(context.userId, undefined, data.farmId);
      if (!farm) {
        return {
          role: "viewer" as const,
          removed: false,
          removedFrom: null,
          members: [] as Person[],
          invites: [] as Invite[],
          ownerId: null as string | null,
          requestStatus: "none" as const,
          requests: [] as AccessRequestRow[],
          lastActive: {} as Record<string, PersonActivity>,
          farm: null,
        };
      }
      const sql = await getSql();
      const removed = false;
      const removedFromValue = data.farmId ? await removedFrom(context.userId, data.farmId, sql) : null;
      const people = await sql<{ user_id: string; role: string; display_name: string; email: string }>`
        select user_id, role, display_name, email from members
        where removed_at is null and farm_id = ${farm.farmId}
        order by created_at asc`;
      const members = people.map((person) => ({
        user_id: person.user_id,
        role: memberAccess({ role: person.role, removed_at: null }, { userId: person.user_id, ownerUserId: farm.ownerUserId }),
        display_name: person.display_name,
        email: person.email,
      }));
      const manage = memberCanManage(farm.access);
      const invites = manage
        ? await sql<Invite>`select email, role, created_at::text as created_at from invites where farm_id = ${farm.farmId} order by created_at asc`
        : [];
      let requestStatus: "none" | "pending" | "approved" | "declined" = "none";
      try {
        const asked = await sql<{ status: string }>`select status from access_requests where farm_id = ${farm.farmId} and user_id = ${context.userId}`;
        const status = asked[0]?.status;
        if (status === "pending" || status === "approved" || status === "declined") requestStatus = status;
      } catch {
        requestStatus = "none";
      }
      let requests: AccessRequestRow[] = [];
      if (manage) {
        try {
          requests = await sql<AccessRequestRow>`select user_id, display_name, email, created_at::text as created_at from access_requests where farm_id = ${farm.farmId} and status = 'pending' order by created_at asc`;
        } catch {
          requests = [];
        }
      }
      const lastActive: Record<string, PersonActivity> = {};
      if (manage) {
        try {
          const active = await sql<{ actor_id: string; at: string; summary: string }>`
            select distinct on (actor_id) actor_id, created_at::text as at, summary
            from applied_ops
            where farm_id = ${farm.farmId}
            order by actor_id, created_at desc`;
          for (const row of active) lastActive[row.actor_id] = { at: row.at, summary: row.summary };
        } catch {
          /* hide the lines */
        }
      }
      const farmShape = await myRoleFarmShape(sql, farm);
const farms = await listActiveFarms(sql, context.userId);
return { role: farm.role as BookRole, removed, removedFrom: removedFromValue, members, invites, ownerId: farm.ownerUserId, requestStatus, requests, lastActive, farm: farmShape, farms: farms.map((f) => ({ id: f.farmId, name: f.name, role: f.role, paid: f.paid })) };
    } catch {
      return {
        role: "viewer" as const,
        removed: false,
        removedFrom: null,
        members: [] as Person[],
        invites: [] as Invite[],
        ownerId: null as string | null,
        requestStatus: "none" as const,
        requests: [] as AccessRequestRow[],
        lastActive: {} as Record<string, PersonActivity>,
        farm: null,
      };
    }
  });

export const saveSettings = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: BookSettings & { farmId?: string }) => input)
  .handler(async ({ context, data }) => {
    const farm = await activeFarmOf(context.userId, undefined, data.farmId);
    const role = farm?.role ?? "viewer";
    if (!farm) return { ok: false as const, reason: "View only" };
    if (role === "viewer") return { ok: false as const, reason: "View only" };
    const sql = await getSql();
    const stored = await readSettings(farm.farmId);
    const cleaned = typeof data.farmName === "string" ? cleanFarmName(data.farmName) : null;
    await sql`update settings set
      timezone = ${data.timezone},
      area_unit = ${data.areaUnit},
      volume_unit = ${data.volumeUnit},
      temp_unit = ${data.tempUnit},
      length_unit = ${data.lengthUnit},
      water_season_start = ${data.waterSeasonStart},
      labor_season_start = ${data.laborSeasonStart},
      headland_ft = ${data.headlandFt},
      farm_name = ${cleanFarmName(data.farmName)}
      where farm_id = ${farm.farmId}`;
    if (cleaned && cleaned !== stored.farmName) {
      await sql`update farms set name = ${cleaned} where id = ${farm.farmId}`;
    }
    return { ok: true as const, settings: await readSettings(farm.farmId) };
  });

export const nameFarm = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((d: { name: string; farmId?: string }) => d)
  .handler(async ({ data, context }) => {
    const userId = context.userId;
    if (!userId) return { ok: false as const, reason: "View only" };
    const sql = await getSql();
    return nameFarmCore(sql, userId, { name: data.name }, data.farmId || undefined);
  });

export const createFarm = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => {
    const sql = await getSql();
    await lockUser(sql, context.userId);
    try {
      return await createEmptyFarm(sql, context.userId);
    } finally {
      await unlockUser(sql, context.userId);
    }
  });

export const setMemberRole = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: { userId: string; role: BookRole; farmId?: string }) => input)
  .handler(async ({ context, data }) => {
    const farm = await activeFarmOf(context.userId, undefined, data.farmId);
    if (!farm || !memberCanManage(farm.access)) return { ok: false as const, reason: "Only the owner can manage people." };
    if (!farm.paid) return { ok: false as const, reason: "Invites open once your farm is upgraded." };
    if (!isRole(data.role)) return { ok: false as const, reason: "Unknown role." };
    if (data.userId === farm.ownerUserId) return { ok: false as const, reason: "The book needs one admin." };
    const sql = await getSql();
    const updated = await sql`update members set role = ${data.role} where farm_id = ${farm.farmId} and user_id = ${data.userId} returning user_id`;
    if (updated.length === 0) return { ok: false as const, reason: "That person is not on the book." };
    return { ok: true as const };
  });

export const inviteMember = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: { email: string; role: BookRole; farmId?: string }) => input)
  .handler(async ({ context, data }) => {
    const farm = await activeFarmOf(context.userId, undefined, data.farmId);
    if (!farm || !memberCanManage(farm.access)) return { ok: false as const, reason: "Only the owner can manage people." };
    if (!farm.paid) return { ok: false as const, reason: "Invites open once your farm is upgraded." };
    const email = cleanEmail(data.email);
    if (!email) return { ok: false as const, reason: "Enter a full email address." };
    if (!isRole(data.role)) return { ok: false as const, reason: "Unknown role." };
    const sql = await getSql();
    const existing = await sql<{ user_id: string }>`select user_id from members where farm_id = ${farm.farmId} and lower(email) = ${email} limit 1`;
    if (existing[0]) {
      if (existing[0].user_id === farm.ownerUserId) return { ok: false as const, reason: "The book needs one admin." };
      await sql`update members set role = ${data.role}, removed_at = null where farm_id = ${farm.farmId} and user_id = ${existing[0].user_id}`;
      await sql`delete from invites where farm_id = ${farm.farmId} and lower(email) = ${email}`;
      return { ok: true as const };
    }
    await sql`insert into invites (farm_id, email, role) values (${farm.farmId}, ${email}, ${data.role})
      on conflict (farm_id, email) do update set role = excluded.role`;
    return { ok: true as const };
  });

export const removeAccess = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: { userId?: string; email?: string; farmId?: string }) => input)
  .handler(async ({ context, data }) => {
    const farm = await activeFarmOf(context.userId, undefined, data.farmId);
    if (!farm || !memberCanManage(farm.access)) return { ok: false as const, reason: "Only the owner can manage people." };
    if (!farm.paid) return { ok: false as const, reason: "Invites open once your farm is upgraded." };
    const sql = await getSql();
    if (data.email) {
      const email = cleanEmail(data.email);
      if (!email) return { ok: false as const, reason: "Enter a full email address." };
      await sql`delete from invites where farm_id = ${farm.farmId} and lower(email) = ${email}`;
    }
    if (data.userId) {
      if (data.userId === farm.ownerUserId) return { ok: false as const, reason: "The book needs one admin." };
      await sql`update members set role = 'viewer', removed_at = now() where farm_id = ${farm.farmId} and user_id = ${data.userId}`;
    }
    return { ok: true as const };
  });

export const requestEditor = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: { farmId?: string } | undefined) => ({ farmId: input?.farmId ?? "" }))
  .handler(async ({ context, data }) => {
    const farm = await activeFarmOf(context.userId, undefined, data.farmId);
    const role = farm?.role ?? "viewer";
    if (!farm) return { ok: false as const, reason: "Only the owner can manage people." };
    if (!farm.paid) return { ok: false as const, reason: "Invites open once your farm is upgraded." };
    if (role !== "viewer") return { ok: false as const, reason: "Only a viewer can ask." };
    const sql = await getSql();
    const name = await actorName(context.userId);
    const email = await userEmail(context.userId);
    await sql`insert into access_requests (farm_id, user_id, display_name, email, status, created_at)
      values (${farm.farmId}, ${context.userId}, ${name}, ${email}, 'pending', now())
      on conflict (farm_id, user_id) do update set
        display_name = excluded.display_name,
        email = case when excluded.email <> '' then excluded.email else access_requests.email end,
        status = 'pending',
        created_at = now(),
        decided_by = null,
        decided_at = null`;
    return { ok: true as const };
  });

export const decideRequest = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: { userId: string; approve: boolean; farmId?: string }) => input)
  .handler(async ({ context, data }) => {
    const farm = await activeFarmOf(context.userId, undefined, data.farmId);
    if (!farm || !memberCanManage(farm.access)) return { ok: false as const, reason: "Only the owner can manage people." };
    if (!farm.paid) return { ok: false as const, reason: "Invites open once your farm is upgraded." };
    const sql = await getSql();
    if (data.approve) {
      if (data.userId === farm.ownerUserId) return { ok: false as const, reason: "The book needs one admin." };
      const updated = await sql`update members set role = 'editor' where farm_id = ${farm.farmId} and user_id = ${data.userId} returning user_id`;
      if (updated.length === 0) return { ok: false as const, reason: "That person is not on the book." };
      await sql`update access_requests set status = 'approved', decided_by = ${context.userId}, decided_at = now() where farm_id = ${farm.farmId} and user_id = ${data.userId}`;
    } else {
      const updated = await sql`update access_requests set status = 'declined', decided_by = ${context.userId}, decided_at = now() where farm_id = ${farm.farmId} and user_id = ${data.userId} returning user_id`;
      if (updated.length === 0) return { ok: false as const, reason: "No request." };
    }
    return { ok: true as const };
  });

export const personRecent = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: { userId: string; farmId?: string }) => input)
  .handler(async ({ context, data }) => {
    try {
      const farm = await activeFarmOf(context.userId, undefined, data.farmId);
      if (!farm || !memberCanManage(farm.access)) return { ok: false as const, reason: "Only the owner can manage people.", rows: [] as { summary: string; created_at: string }[] };
      const sql = await getSql();
      const rows = await sql<{ summary: string; created_at: string }>`
        select summary, created_at::text as created_at
        from applied_ops
        where actor_id = ${data.userId} and farm_id = ${farm.farmId}
        order by created_at desc
        limit 3`;
      return { ok: true as const, rows };
    } catch {
      return { ok: false as const, reason: "Hidden", rows: [] as { summary: string; created_at: string }[] };
    }
  });

export type SyncResult =
  | {
      ok: true;
      paused: boolean;
      stale?: boolean;
      reason?: string;
      applied: string[];
      rejected: { id: string; reason: string }[];
      fields: FieldDoc[];
    }
  | { ok: false; reason: string };

export const syncBatch = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: { ops: Op[]; queueTouched: string[]; queueStructural: boolean; farmId?: string }) => input)
  .handler(async ({ context, data }): Promise<SyncResult> => {
    const farm = await activeFarmOf(context.userId, undefined, data.farmId);
    const role = farm?.role ?? "viewer";
    if (!farm) return { ok: false, reason: "View only" };
    if (role === "viewer") return { ok: false, reason: "View only" };
    if (!Array.isArray(data.ops) || data.ops.length > BATCH_MAX) {
      return { ok: false, reason: "Send at most 50 edits at a time." };
    }
    const sql = await getSql();
    await repairBlankLabor(sql, farm.farmId).catch(() => undefined);
    await restoreClearedVines(sql, farm.farmId).catch(() => undefined);
    const name = await actorName(context.userId);
    for (const op of data.ops) {
      if (!op || typeof op.id !== "string" || typeof op.fieldId !== "string" || typeof op.type !== "string") {
        return { ok: false, reason: "An edit was incomplete." };
      }
    }
    if (data.ops.some((op) => laborMissing(op))) {
      throw new Response(JSON.stringify({ error: "Category and date required" }), {
        status: 400,
        headers: {
          "content-type": "application/json; charset=utf-8",
          "cache-control": "no-store",
        },
      });
    }
    const applied: string[] = [];
    const rejected: { id: string; reason: string }[] = [];
    let conflict = false;
    const conflictReason = "A newer edit is already saved.";
    for (const original of data.ops) {
      let op = original;
      const unpaid = unpaidApplyPlanReason(farm.paid, op.type);
      if (unpaid) {
        rejected.push({ id: op.id, reason: unpaid });
        continue;
      }
      const clientId = "clientId" in op && typeof op.clientId === "string" ? op.clientId : "";
      const located = await sql<{ farm_id: string }>`select farm_id from fields where id = ${op.fieldId} limit 1`;
      if (located[0] && located[0].farm_id !== farm.farmId) {
        rejected.push({ id: op.id, reason: "That field is not on this phone." });
        continue;
      }
      const raw = await sql<{ op_id: string; status: string; reason: string | null; field_id: string }>`
        select op_id, status, reason, field_id from applied_ops
        where farm_id = ${farm.farmId} and (op_id = ${op.id} or (${clientId} <> '' and op_id = ${clientId}))`;
      const existing = opRowsForField(raw, op.fieldId);
      const exact = existing.find((row) => row.op_id === op.id);
      const prior = exact ?? existing[0];
      if (appliedOpRepeat(existing, op.id, clientId, laborWrite(op))) {
        const row = await sql<{ id: string }>`select id from fields where id = ${op.fieldId} and farm_id = ${farm.farmId}`;
        if (!replayAppliedWithoutRow(op, !!row[0])) {
          applied.push(op.id);
          continue;
        }
      }
      if (op.type === "paint" && op.proofKind === "clear") {
        await sql`insert into applied_ops
          (farm_id, op_id, field_id, actor_id, actor_name, op_type, base_version, touched, structural, status, summary)
          values (${farm.farmId}, ${op.id}, ${op.fieldId}, ${context.userId}, ${name}, ${op.type}, ${op.baseVersion}, ${JSON.stringify([])}::jsonb, false, 'applied', ${summarizeOp(op)})
          on conflict (op_id) do nothing`;
        applied.push(op.id);
        continue;
      }
      if (exact?.status === "rejected" || (!exact && prior?.status === "rejected")) {
        const rejectedRow = exact?.status === "rejected" ? exact : prior;
        if (rejectedRow?.reason === "That field is not on this phone.") {
          await sql`delete from applied_ops where farm_id = ${farm.farmId} and op_id = ${op.id}`;
        } else if (exact?.status === "rejected" || !laborWrite(op)) {
          rejected.push({ id: op.id, reason: rejectedRow?.reason || "Rejected" });
          continue;
        }
      }
      const rows = await sql<FieldRow>`select id, doc, version, deleted_at::text as deleted_at from fields where id = ${op.fieldId} and farm_id = ${farm.farmId}`;
      let doc = rows[0] ? asDoc(rows[0].doc) : null;
      if (doc && rows[0]) {
        doc.id = rows[0].id;
        doc.version = Number(rows[0].version);
        doc.deletedAt = rows[0].deleted_at;
      }
      if (laborWrite(op) && doc) {
        const laborOp = op;
        const prev = doc.labor.find((item) => item.id === laborOp.entry.id);
        if (prev && sameLaborEntry(prev, laborOp.entry)) {
          await sql`insert into applied_ops
            (farm_id, op_id, field_id, actor_id, actor_name, op_type, base_version, touched, structural, status, summary)
            values (${farm.farmId}, ${op.id}, ${op.fieldId}, ${context.userId}, ${name}, ${op.type}, ${op.baseVersion}, ${JSON.stringify([])}::jsonb, false, 'applied', ${summarizeOp(op)})
            on conflict (op_id) do nothing`;
          applied.push(op.id);
          continue;
        }
      }
      const at = "at" in op && typeof op.at === "string" && !Number.isNaN(Date.parse(op.at)) ? op.at : new Date().toISOString();
      if (laborWrite(op)) {
        op = {
          ...op,
          entry: { ...op.entry, userId: context.userId, savedBy: name, updatedAt: at, deviceId: op.deviceId || op.entry.deviceId || "", deviceLabel: op.deviceLabel || op.entry.deviceLabel || "" },
        };
      }
      if (op.type === "labor.bulkAdd") {
        op = {
          ...op,
          entries: op.entries.map((entry) => ({
            ...entry,
            userId: context.userId,
            savedBy: name,
            updatedAt: entry.updatedAt || at,
            deviceId: op.deviceId || entry.deviceId || "",
            deviceLabel: op.deviceLabel || entry.deviceLabel || "",
          })),
        };
      }
      if (op.type === "paint") op = { ...op, savedBy: name };
      if (op.type === "paint" && doc) {
        const revRows = await sql<{ row_n: number; vine_n: number; updated_at: unknown }>`
          select row_n, vine_n, updated_at from vine_marks
          where field_id = ${op.fieldId} and deleted_at is null
          order by updated_at asc`;
        const revs = new Map<string, string>();
        for (const row of revRows) {
          const ms = revMillis(row.updated_at);
          if (Number.isFinite(ms)) revs.set(`${row.row_n}:${row.vine_n}`, new Date(ms).toISOString());
        }
        const merged = applyPaintNewest(doc, { ...op, at }, revs);
        if (merged.skipped.length) {
          conflict = true;
          await sql`insert into applied_ops
            (farm_id, op_id, field_id, actor_id, actor_name, op_type, base_version, touched, structural, status, reason, summary)
            values (${farm.farmId}, ${op.id}, ${op.fieldId}, ${context.userId}, ${name}, ${op.type}, ${op.baseVersion}, ${JSON.stringify(merged.skipped)}::jsonb, false, 'rejected', ${conflictReason}, ${summarizeOp(op)})
            on conflict (op_id) do nothing`;
          rejected.push({ id: op.id, reason: conflictReason });
          await noteWrite(sql, { op, doc, userId: context.userId, result: "409_conflict" });
          continue;
        }
        op = { ...op, at, cells: merged.kept };
      }
      if (laborWrite(op)) {
        const prior = await sql<{ updated_at: unknown }>`select updated_at from labor_revs where entry_id = ${op.entry.id}`;
        const prevMs = prior[0] ? revMillis(prior[0].updated_at) : Number.NaN;
        if (Number.isFinite(prevMs) && prevMs > Date.parse(at)) {
          conflict = true;
          await sql`insert into applied_ops
            (farm_id, op_id, field_id, actor_id, actor_name, op_type, base_version, touched, structural, status, reason, summary)
            values (${farm.farmId}, ${op.id}, ${op.fieldId}, ${context.userId}, ${name}, ${op.type}, ${op.baseVersion}, ${JSON.stringify([])}::jsonb, false, 'rejected', ${conflictReason}, ${summarizeOp(op)})
            on conflict (op_id) do nothing`;
          rejected.push({ id: op.id, reason: conflictReason });
          await noteWrite(sql, { op, doc, userId: context.userId, result: "409_conflict" });
          continue;
        }
      }
      if (op.type === "field.replace" && doc && op.baseVersion === 0 && doc.version > 0) {
        const incoming = normalizeDoc(op.doc);
        const prior = normalizeDoc(doc);
        const dropped = new Set<string>([...droppedIdSet(prior), ...droppedIdSet(incoming)]);
        const fertilizers = omitDropped(unionSends(prior.fertilizers, incoming.fertilizers), dropped);
        const sprays = omitDropped(unionSends(prior.sprays, incoming.sprays), dropped);
        const droppedSends = unionSends(prior.droppedSends, incoming.droppedSends);
        const sameIds = (left: { id: string }[], right: { id: string }[]) =>
          left.length === right.length && left.every((row, index) => row.id === right[index]?.id);
        const changed = !sameIds(fertilizers, prior.fertilizers) || !sameIds(sprays, prior.sprays) || droppedSends.length !== (prior.droppedSends?.length ?? 0);
        if (changed) {
          const version = prior.version + 1;
          const next = { ...prior, fertilizers, sprays };
          if (droppedSends.length) next.droppedSends = droppedSends;
          else delete next.droppedSends;
          next.version = version;
          next.updatedAt = new Date().toISOString();
          next.updatedBy = name;
          const deviceId = typeof op.deviceId === "string" ? op.deviceId.slice(0, 80) : "";
          await sql`update fields set name = ${next.name}, version = ${version},
            deleted_at = ${next.deletedAt}, user_id = ${context.userId}, device_id = ${deviceId}, doc = ${JSON.stringify(next)}::jsonb, updated_at = now()
            where id = ${op.fieldId} and farm_id = ${farm.farmId}`;
          await sql`insert into applied_ops
            (farm_id, op_id, field_id, actor_id, actor_name, op_type, base_version, version_after, touched, structural, status, summary)
            values (${farm.farmId}, ${op.id}, ${op.fieldId}, ${context.userId}, ${name}, ${op.type}, ${op.baseVersion}, ${version}, ${JSON.stringify([])}::jsonb, true, 'applied', ${summarizeOp(op)})
            on conflict (op_id) do nothing`;
        }
        applied.push(op.id);
        continue;
      }
      const result = applyOp(doc, op);
      if (!result.ok) {
        if (result.reason !== "That field is not on this phone.") {
          await sql`insert into applied_ops
            (farm_id, op_id, field_id, actor_id, actor_name, op_type, base_version, touched, structural, status, reason, summary)
            values (${farm.farmId}, ${op.id}, ${op.fieldId}, ${context.userId}, ${name}, ${op.type}, ${op.baseVersion}, ${JSON.stringify([])}::jsonb, false, 'rejected', ${result.reason}, ${summarizeOp(op)})
            on conflict (op_id) do nothing`;
        }
        rejected.push({ id: op.id, reason: result.reason });
        continue;
      }
      const version = (doc?.version ?? 0) + 1;
      result.doc.version = version;
      result.doc.updatedAt = new Date().toISOString();
      result.doc.updatedBy = name;
      const touched = touchedCells(doc, op);
      const structural = isStructural(op);
      const deviceId = typeof op.deviceId === "string" ? op.deviceId.slice(0, 80) : "";
      if (rows[0]) {
        await sql`update fields set name = ${result.doc.name}, version = ${version},
          deleted_at = ${result.doc.deletedAt}, user_id = ${context.userId}, device_id = ${deviceId}, doc = ${JSON.stringify(result.doc)}::jsonb, updated_at = now()
          where id = ${op.fieldId} and farm_id = ${farm.farmId}`;
      } else if (op.type !== "field.purge") {
        await sql`insert into fields (farm_id, id, name, version, deleted_at, user_id, device_id, doc)
          values (${farm.farmId}, ${result.doc.id}, ${result.doc.name}, ${version}, ${result.doc.deletedAt}, ${context.userId}, ${deviceId}, ${JSON.stringify(result.doc)}::jsonb)`;
      }
      if (op.type === "paint") {
        const marks = JSON.stringify(op.cells.map((cell) => ({ row_n: cell.r, vine_n: cell.v, state: cell.state })));
        await sql`update vine_marks set deleted_at = ${at}::timestamptz
          where field_id = ${op.fieldId}
            and deleted_at is null
            and (row_n, vine_n) in (
              select x.row_n, x.vine_n
              from jsonb_to_recordset(${marks}::jsonb) as x(row_n int, vine_n int, state text)
            )`;
        await sql`insert into vine_marks (field_id, row_n, vine_n, state, updated_at, user_id, device_id, deleted_at)
          select ${op.fieldId}, x.row_n, x.vine_n, x.state, ${at}::timestamptz, ${context.userId}, ${deviceId}, null
          from jsonb_to_recordset(${marks}::jsonb) as x(row_n int, vine_n int, state text)`;
      }
      if (laborWrite(op)) {
        await persistLabor(sql, op.fieldId, op.entry, at, context.userId, deviceId);
      }
      if (op.type === "labor.bulkAdd") {
        for (const entry of op.entries) {
          await persistLabor(sql, op.fieldId, entry, at, context.userId, deviceId);
        }
      }
      if (op.type === "labor.delete") {
        await sql`update labor_revs set deleted_at = ${at}::timestamptz, updated_at = ${at}::timestamptz, user_id = ${context.userId}, device_id = ${deviceId}
          where entry_id = ${op.entryId} and (deleted_at is null or deleted_at < ${at}::timestamptz)`;
      }
      await sql`insert into applied_ops
        (farm_id, op_id, field_id, actor_id, actor_name, op_type, base_version, version_after, touched, structural, status, summary)
        values (${farm.farmId}, ${op.id}, ${op.fieldId}, ${context.userId}, ${name}, ${op.type}, ${op.baseVersion}, ${version}, ${JSON.stringify(touched)}::jsonb, ${structural}, 'applied', ${summarizeOp(op)})
        on conflict (op_id) do nothing`;
      if (clientId && clientId !== op.id && (op.type === "paint" || laborWrite(op) || op.type === "labor.bulkAdd")) {
        await sql`insert into applied_ops
          (farm_id, op_id, field_id, actor_id, actor_name, op_type, base_version, touched, structural, status, summary)
          values (${farm.farmId}, ${clientId}, ${op.fieldId}, ${context.userId}, ${name}, ${op.type}, ${op.baseVersion}, ${JSON.stringify([])}::jsonb, false, 'applied', ${summarizeOp(op)})
          on conflict (op_id) do nothing`;
      }
      applied.push(op.id);
      await noteWrite(sql, { op, doc, userId: context.userId, result: "ok" });
    }
    await ensureDailyBackups(farm.farmId).catch(() => undefined);
    await repairBlankLabor(sql, farm.farmId).catch(() => undefined);
    await restoreClearedVines(sql, farm.farmId).catch(() => undefined);
    return { ok: true, paused: false, stale: conflict, applied, rejected, fields: await readFields(farm.farmId) };
  });

export const fieldHistory = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .validator((input: { fieldId?: string; farmId?: string } | string) => {
    if (typeof input === "string") return { fieldId: input.slice(0, 80), farmId: "" };
    return { fieldId: (input?.fieldId ?? "").slice(0, 80), farmId: input?.farmId ?? "" };
  })
  .handler(async ({ context, data }) => {
    const fieldId = data.fieldId;
    if (!fieldId) return [];
    // G-0: signed in (middleware) and an active member. G-2: that member's farm only.
    if (!memberCanRead(await memberAccessOf(context.userId, undefined, data.farmId))) return [];
    const farm = await activeFarmOf(context.userId, undefined, data.farmId);
    if (!farm || !(await fieldInFarm(fieldId, farm.farmId))) return [];
    try {
      const sql = await getSql();
      const rows = await sql<{
        op_id: string;
        actor_name: string;
        summary: string;
        status: string;
        reason: string | null;
        created_at: string;
      }>`select op_id, actor_name, summary, status, reason, created_at::text as created_at
        from applied_ops where field_id = ${fieldId} and farm_id = ${farm.farmId}
        order by created_at desc limit 200`;
      return rows;
    } catch {
      return [];
    }
  });
