import type { Sql } from "../db.ts";
import { cleanFarmName } from "./farm-name.ts";
import { memberAccess, memberCanManage, memberCanRead, memberCanWrite, type MemberAccess } from "./member-gate.ts";

async function loadSql(): Promise<Sql> {
  // Dynamic so node --test (which always passes sql) never evaluates db.ts.
  // import.meta.glob in that module is Vite-only and rejects under node:test.
  const { getSql } = await import("../db.ts");
  return getSql();
}

export const LEGACY_FARM_ID = "farm-legacy";

export function needsFarmName(args: {
  role: string | null | undefined;
  farmId: string | null | undefined;
  name: string | null | undefined;
  liveFieldCount: number;
}): boolean {
  if (args.role !== "owner") return false;
  if (!args.farmId || args.farmId === LEGACY_FARM_ID) return false;
  if ((args.name ?? "").trim() !== "Farm") return false;
  if (args.liveFieldCount > 0) return false;
  return true;
}

export type ActiveFarm = {
  farmId: string;
  access: MemberAccess;
  role: "owner" | "editor" | "viewer";
  ownerUserId: string | null;
  paid: boolean;
  name: string;
};

function asRole(access: MemberAccess): "owner" | "editor" | "viewer" | null {
  if (access === "owner" || access === "editor" || access === "viewer") return access;
  return null;
}

export async function lockUser(sql: Sql, userId: string): Promise<void> {
  // Session-level advisory lock so two parallel listBook/myRole calls
  // cannot create two empty farms for the same person. Unlock in finally.
  try {
    await sql`select pg_advisory_lock(('x' || substr(md5(${userId}), 1, 16))::bit(64)::bigint)`;
  } catch {
    await sql.query("select pg_advisory_lock(('x' || substr(md5($1), 1, 16))::bit(64)::bigint)", [userId]);
  }
}

export async function unlockUser(sql: Sql, userId: string): Promise<void> {
  try {
    await sql`select pg_advisory_unlock(('x' || substr(md5(${userId}), 1, 16))::bit(64)::bigint)`;
  } catch {
    try {
      await sql.query("select pg_advisory_unlock(('x' || substr(md5($1), 1, 16))::bit(64)::bigint)", [userId]);
    } catch {
      /* best effort */
    }
  }
}

async function actorName(sql: Sql, userId: string): Promise<string> {
  try {
    const rows = await sql<{ name: string }>`select name from "user" where id = ${userId} limit 1`;
    return rows[0]?.name || "Editor";
  } catch {
    return "Editor";
  }
}

async function userEmail(sql: Sql, userId: string): Promise<string> {
  try {
    const rows = await sql<{ email: string }>`select email from "user" where id = ${userId} limit 1`;
    return (rows[0]?.email ?? "").trim().toLowerCase();
  } catch {
    return "";
  }
}

type FarmRow = {
  farm_id: string;
  role: string;
  removed_at: string | null;
  owner_user_id: string | null;
  paid: boolean;
  name: string;
  farm_created: string;
  member_created: string;
};

function standingFrom(row: FarmRow, userId: string): ActiveFarm | null {
  const access = memberAccess(
    { role: row.role, removed_at: row.removed_at },
    { userId, ownerUserId: row.owner_user_id },
  );
  const role = asRole(access);
  if (!role) return null;
  return {
    farmId: row.farm_id,
    access,
    role,
    ownerUserId: row.owner_user_id,
    paid: !!row.paid,
    name: row.name,
  };
}

async function listActive(sql: Sql, userId: string): Promise<FarmRow[]> {
  return sql<FarmRow>`
    select m.farm_id,
           m.role,
           m.removed_at::text as removed_at,
           f.owner_user_id,
           f.paid,
           f.name,
           f.created_at::text as farm_created,
           m.created_at::text as member_created
      from members m
      join farms f on f.id = m.farm_id
     where m.user_id = ${userId}
       and m.removed_at is null
     order by f.created_at asc, m.farm_id asc`;
}

/** First owned farm (by created_at, then id), else the earliest active membership. */
export function pickActiveFarm(rows: FarmRow[], userId: string): ActiveFarm | null {
  const active = rows
    .map((row) => ({ row, standing: standingFrom(row, userId) }))
    .filter((item) => item.standing);
  const owned = active
    .filter((item) => item.row.owner_user_id === userId)
    .sort((a, b) => {
      const byDate = a.row.farm_created.localeCompare(b.row.farm_created);
      return byDate !== 0 ? byDate : a.row.farm_id.localeCompare(b.row.farm_id);
    });
  if (owned[0]?.standing) return owned[0].standing;
  const member = [...active].sort((a, b) => {
    const byDate = a.row.member_created.localeCompare(b.row.member_created);
    return byDate !== 0 ? byDate : a.row.farm_id.localeCompare(b.row.farm_id);
  });
  return member[0]?.standing ?? null;
}

export function resolvePreferredFarm(
  rows: FarmRow[],
  userId: string,
  preferredFarmId?: string | null,
): ActiveFarm | null {
  const pref = (preferredFarmId ?? "").trim();
  if (pref) {
    const hit = rows.find((r) => r.farm_id === pref);
    if (hit) {
      const standing = standingFrom(hit, userId);
      if (standing) return standing;
    }
  }
  return pickActiveFarm(rows, userId);
}

async function consumeInvites(sql: Sql, userId: string): Promise<number> {
  const email = await userEmail(sql, userId);
  if (!email) return 0;
  const name = await actorName(sql, userId);
  const invited = await sql<{ farm_id: string; role: string; paid: boolean }>`
    select i.farm_id, i.role, f.paid
      from invites i
      join farms f on f.id = i.farm_id
     where lower(i.email) = ${email}`;
  let joined = 0;
  for (const row of invited) {
    if (!row.paid) continue;
    const role = row.role === "editor" || row.role === "admin" ? "editor" : "viewer";
    await sql`insert into members (farm_id, user_id, role, display_name, email)
      values (${row.farm_id}, ${userId}, ${role}, ${name}, ${email})
      on conflict (farm_id, user_id) do update set
        role = case
          when members.removed_at is not null then excluded.role
          when members.role in ('owner', 'admin', 'editor') then members.role
          else excluded.role
        end,
        display_name = excluded.display_name,
        email = case when excluded.email <> '' then excluded.email else members.email end,
        removed_at = null`;
    await sql`delete from invites where farm_id = ${row.farm_id} and lower(email) = ${email}`;
    joined += 1;
  }
  return joined;
}

/**
 * G-5b. Joins every paid farm this person's email has a pending invite to. Runs on the sign-in check (myRole), also for people who already have a farm. Never changes the active farm. Invites to unpaid farms stay pending.
 */
export async function joinInvitedFarms(userId: string, sql?: Sql): Promise<number> {
  if (!userId) return 0;
  const db = sql ?? (await loadSql());
  await lockUser(db, userId);
  try {
    return await consumeInvites(db, userId);
  } finally {
    await unlockUser(db, userId);
  }
}

export async function createEmptyFarm(sql: Sql, userId: string): Promise<ActiveFarm> {
  const farmId = `farm-${crypto.randomUUID()}`;
  const name = await actorName(sql, userId);
  const email = await userEmail(sql, userId);
  await sql`insert into farms (id, name, owner_user_id, paid)
    values (${farmId}, ${"Farm"}, ${userId}, ${false})`;
  await sql`insert into members (farm_id, user_id, role, display_name, email)
    values (${farmId}, ${userId}, ${"owner"}, ${name}, ${email})`;
  await sql`insert into settings (id, farm_id, timezone, area_unit, volume_unit, temp_unit, length_unit,
      water_season_start, labor_season_start, headland_ft, farm_name)
    values (
      ${1}, ${farmId}, ${"America/Phoenix"}, ${"acres"}, ${"gal"}, ${"F"}, ${"ft"},
      ${"01-01"}, ${"01-01"}, ${12}, ${"Farm"}
    )`;
  return {
    farmId,
    access: "owner",
    role: "owner",
    ownerUserId: userId,
    paid: false,
    name: "Farm",
  };
}

/**
 * The caller's server-side active farm.
 * First owned farm, else first active membership, else consume a pending
 * invite to a paid farm, else create a new empty unpaid farm (Owner, name Farm).
 * No client farm id is trusted in G-2. G-4 adds fv.activeFarm::<uid>.
 */
export async function activeFarmOf(userId: string, sql?: Sql, preferredFarmId?: string | null): Promise<ActiveFarm | null> {
  if (!userId) return null;
  const db = sql ?? (await loadSql());
  await lockUser(db, userId);
  try {
    const rows = await listActive(db, userId);
    const preferred = resolvePreferredFarm(rows, userId, preferredFarmId);
    if (preferred) return preferred;
    await consumeInvites(db, userId);
    const after = resolvePreferredFarm(await listActive(db, userId), userId, preferredFarmId);
    if (after) return after;
    return await createEmptyFarm(db, userId);
  } finally {
    await unlockUser(db, userId);
  }
}

/** Membership on one named farm. Does not create a farm. */
export async function farmStanding(userId: string, farmId: string, sql?: Sql): Promise<ActiveFarm | null> {
  if (!userId || !farmId) return null;
  const db = sql ?? (await loadSql());
  const rows = await db<FarmRow>`
    select m.farm_id,
           m.role,
           m.removed_at::text as removed_at,
           f.owner_user_id,
           f.paid,
           f.name,
           f.created_at::text as farm_created,
           m.created_at::text as member_created
      from members m
      join farms f on f.id = m.farm_id
     where m.user_id = ${userId} and m.farm_id = ${farmId}
     limit 1`;
  const row = rows[0];
  return row ? standingFrom(row, userId) : null;
}
export async function removedFrom(userId: string, farmId: string, sql?: Sql): Promise<{ id: string; name: string } | null> {
  if (!userId || !farmId) return null;
  const db = sql ?? (await loadSql());
  const rows = await db.query<{ id: string; name: string; removed_at: string | null }>(
    "select f.id, f.name, m.removed_at::text as removed_at from members m join farms f on f.id = m.farm_id where m.user_id = $1 and m.farm_id = $2 limit 1",
    [userId, farmId]
  );
  const row = rows[0];
  if (!row || !row.removed_at) return null;
  return { id: row.id, name: row.name };
}

export async function fieldInFarm(fieldId: string, farmId: string, sql?: Sql): Promise<boolean> {
  if (!fieldId || !farmId) return false;
  const db = sql ?? (await loadSql());
  const rows = await db<{ id: string }>`
    select id from fields where id = ${fieldId} and farm_id = ${farmId} limit 1`;
  return !!rows[0];
}

export { memberCanManage, memberCanRead, memberCanWrite };

export type NameFarmResult =
  | { ok: true; name: string; settings: { farmName: string } }
  | { ok: false; reason: "View only" | "Not saved" };

export async function nameFarmCore(
  sql: Sql,
  userId: string,
  data: { name: string },
  preferredFarmId?: string | null,
): Promise<NameFarmResult> {
  const farm = await activeFarmOf(userId, sql, preferredFarmId);
  if (!farm || farm.role !== "owner") return { ok: false, reason: "View only" };
  const name = cleanFarmName(data.name);
  if (!name) return { ok: false, reason: "Not saved" };
  await lockUser(sql, userId);
  try {
    await sql`update farms set name = ${name} where id = ${farm.farmId} and owner_user_id = ${userId}`;
    await sql`update settings set farm_name = ${name} where farm_id = ${farm.farmId}`;
  } finally {
    await unlockUser(sql, userId);
  }
  const settings = await sql<{ farm_name: string }>`select farm_name from settings where farm_id = ${farm.farmId}`;
  return { ok: true, name, settings: { farmName: settings[0]?.farm_name ?? name } };
}

export async function mirrorFarmName(
  sql: Sql,
  farmId: string,
  farmName: string | undefined,
  storedFarmName: string,
): Promise<void> {
  if (typeof farmName !== "string") return;
  const cleaned = cleanFarmName(farmName);
  if (!cleaned || cleaned === storedFarmName) return;
  await sql`update farms set name = ${cleaned} where id = ${farmId}`;
}

export async function myRoleFarmShape(
  sql: Sql,
  farm: { farmId: string; role: string; name: string; paid: boolean },
): Promise<{ id: string; name: string; paid: boolean; needsName: boolean }> {
  const rows = await sql<{ n: number }>`select count(*)::int as n from fields where farm_id = ${farm.farmId} and deleted_at is null and coalesce(is_sample, false) = false`;
  const n = Number(rows[0]?.n ?? 0);
  return {
    id: farm.farmId,
    name: farm.name,
    paid: farm.paid,
    needsName: needsFarmName({ role: farm.role, farmId: farm.farmId, name: farm.name, liveFieldCount: n }),
  };
}

export async function listActiveFarms(sql: Sql, userId: string): Promise<ActiveFarm[]> {
  const rows = await listActive(sql, userId);
  return rows.map((row) => standingFrom(row, userId)).filter((s): s is ActiveFarm => s != null);
}
