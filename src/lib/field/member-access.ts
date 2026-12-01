import { getSql } from "@/lib/db";
import { memberAccess, type MemberAccess } from "./member-gate.ts";
import { activeFarmOf, farmStanding } from "./farm-access.ts";

/**
 * G-2: the caller's standing on a farm. With no farmId, uses the server-side
 * active farm (first owned, else first membership, else a new empty farm).
 * Reads only when a farm is named; resolving the active farm may create one.
 */
export async function memberAccessOf(userId: string, farmId?: string, preferredFarmId?: string | null): Promise<MemberAccess> {
  if (!userId) return "none";
  if (farmId) {
    const standing = await farmStanding(userId, farmId);
    return standing?.access ?? "none";
  }
  const farm = await activeFarmOf(userId, undefined, preferredFarmId);
  return farm?.access ?? "none";
}

/** Lookup without creating a farm. No row or a removed row is "none". */
export async function memberAccessOn(userId: string, farmId: string): Promise<MemberAccess> {
  if (!userId || !farmId) return "none";
  const sql = await getSql();
  const rows = await sql<{ role: string; removed_at: string | null; owner_user_id: string | null }>`
    select m.role, m.removed_at::text as removed_at, f.owner_user_id
      from members m
      join farms f on f.id = m.farm_id
     where m.user_id = ${userId} and m.farm_id = ${farmId}
     limit 1`;
  const row = rows[0];
  if (!row) return "none";
  return memberAccess(
    { role: row.role, removed_at: row.removed_at },
    { userId, ownerUserId: row.owner_user_id },
  );
}
