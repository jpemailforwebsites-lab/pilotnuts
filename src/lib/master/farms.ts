import type { Sql } from "../db.ts";
import type { MasterFarm, PaidFlip } from "./handler.ts";

export async function loadMasterFarms(sql: Sql): Promise<MasterFarm[]> {
  const rows = await sql.query<{ id: string; name: string; paid: boolean; owner_name: string; fields: number; people: number }>(
    "select f.id, f.name, f.paid, coalesce(u.name, '') as owner_name, (select count(*)::int from fields x where x.farm_id = f.id and x.deleted_at is null and coalesce(x.is_sample, false) = false) as fields, (select count(*)::int from members m where m.farm_id = f.id and m.removed_at is null) as people from farms f left join \"user\" u on u.id = f.owner_user_id order by f.created_at asc, f.id asc",
  );
  return rows.map((row) => ({
    id: row.id,
    name: row.name.trim() || "Farm",
    paid: !!row.paid,
    ownerName: row.owner_name,
    fields: Number(row.fields),
    people: Number(row.people),
  }));
}

export async function flipFarmPaid(sql: Sql, farmId: string, paid: boolean, userId: string): Promise<PaidFlip> {
  const flipped = await sql.query<{ id: string }>(
    "with flipped as (update farms set paid = $1 where id = $2 and paid is distinct from $1 returning id, name) insert into owner_audit (user_id, action, path, detail) select $3, 'paid', '/master', jsonb_build_object('farmId', id, 'name', name, 'paid', $1::boolean) from flipped returning id",
    [paid, farmId, userId],
  );
  if (flipped.length > 0) return { ok: true, farmId, paid, changed: true };
  const rows = await sql.query<{ paid: boolean }>("select paid from farms where id = $1", [farmId]);
  if (rows.length === 0) return { ok: false, reason: "No such farm." };
  return { ok: true, farmId, paid: !!rows[0].paid, changed: false };
}
