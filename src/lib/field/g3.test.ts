import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { createHash } from "node:crypto";
import { needsFarmName, nameFarmCore, mirrorFarmName, myRoleFarmShape, activeFarmOf } from "./farm-access.ts";
import { shouldOpenNameSheet } from "./account-scope.ts";
import { cleanFarmName } from "./farm-name.ts";
// harness (sql0023, fresh, one, toSql, seedLegacy, seedUser) copied verbatim from g2.test.ts lines 13-170
import type { PGlite as PGliteType } from "@electric-sql/pglite";
import type { Sql } from "@/lib/db";
const migrationsDir = new URL("../../../migrations/", import.meta.url);
const readRel = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const readMigration = (name: string) => readFileSync(new URL(name, migrationsDir), "utf8");
const sql0023 = readMigration("0023_farm_keys.sql");
const STYLES = "b407f1fc525e5a5fdb6848778707acd2fa6c99be5b2bb4e4266124cfe5686a1c";

const TAGGED = [
  "fields",
  "members",
  "invites",
  "share_links",
  "access_requests",
  "settings",
  "stock_records",
  "send_records",
  "device_records",
  "device_snapshots",
  "lab_files",
  "stage_records",
  "season_snapshots",
  "applied_ops",
] as const;

const COMPOSITE = {
  members: ["farm_id", "user_id"],
  invites: ["farm_id", "email"],
  access_requests: ["farm_id", "user_id"],
  device_records: ["farm_id", "store", "id"],
  settings: ["farm_id"],
} as const;

const PG_TIMEOUT = { timeout: 60_000 };

function migrationFilesThrough(last: string): string[] {
  return readdirSync(migrationsDir)
    .filter((name) => /^\d{4}_.+\.sql$/.test(name) && name <= last)
    .sort();
}

async function applyFiles(pg: PGliteType, names: string[]): Promise<void> {
  for (const name of names) await pg.exec(readMigration(name));
}

async function fresh(through = "0022_farms.sql"): Promise<PGliteType> {
  const { PGlite } = await import("@electric-sql/pglite");
  const pg = new PGlite();
  await pg.waitReady;
  await pg.exec(`create table if not exists _migrations (
    name text primary key,
    applied_at timestamptz not null default now()
  )`);
  const files = migrationFilesThrough(through);
  assert.ok(files.includes("0002_fieldview.sql"), "missing 0002_fieldview.sql");
  assert.ok(files.includes("0019_stage_records.sql"), "missing 0019_stage_records.sql (Build tree)");
  assert.ok(files.includes("0020_snapshot_deleted_at.sql"), "missing 0020_snapshot_deleted_at.sql");
  assert.ok(files.includes("0021_owner_audit.sql"), "missing 0021_owner_audit.sql");
  assert.ok(files.includes("0022_farms.sql"), "missing 0022_farms.sql (G-1)");
  if (through >= "0023_farm_keys.sql") {
    assert.ok(files.includes("0023_farm_keys.sql"), "missing 0023_farm_keys.sql");
  }
  await applyFiles(pg, files);
  return pg;
}

async function one<T extends Record<string, unknown>>(pg: PGliteType, text: string, params: unknown[] = []): Promise<T> {
  const rows = (await pg.query<T>(text, params)).rows;
  assert.equal(rows.length, 1, text);
  return rows[0];
}

async function countOf(pg: PGliteType, table: string): Promise<number> {
  const row = await one<{ n: number }>(pg, `select count(*)::int as n from ${table}`);
  return Number(row.n);
}

async function primaryKey(pg: PGliteType, table: string): Promise<string[]> {
  const rows = (
    await pg.query<{ column_name: string }>(
      `select kcu.column_name
         from information_schema.table_constraints tc
         join information_schema.key_column_usage kcu
           on tc.constraint_name = kcu.constraint_name
          and tc.table_schema = kcu.table_schema
          and tc.table_name = kcu.table_name
        where tc.table_schema = 'public'
          and tc.table_name = $1
          and tc.constraint_type = 'PRIMARY KEY'
        order by kcu.ordinal_position`,
      [table],
    )
  ).rows;
  return rows.map((row) => row.column_name);
}

async function columnDefault(pg: PGliteType, table: string, column: string): Promise<string | null> {
  const row = (
    await pg.query<{ column_default: string | null }>(
      `select column_default from information_schema.columns
        where table_schema = 'public' and table_name = $1 and column_name = $2`,
      [table, column],
    )
  ).rows[0];
  return row?.column_default ?? null;
}

function toSql(pg: PGliteType): Sql {
  const sql = (async <T = Record<string, unknown>>(strings: TemplateStringsArray, ...values: unknown[]): Promise<T[]> => {
    let text = strings[0];
    for (let i = 0; i < values.length; i += 1) text += `$${i + 1}${strings[i + 1]}`;
    return (await pg.query<T>(text, values)).rows;
  }) as unknown as Sql;
  sql.query = async <T = Record<string, unknown>>(text: string, params: unknown[] = []) =>
    (await pg.query<T>(text, params)).rows;
  return sql;
}

async function seedLegacy(pg: PGliteType): Promise<void> {
  await pg.query(`update settings set farm_name = $1 where id = 1`, ["Goldnuts"]);
  await pg.exec(`
    insert into members (user_id, role, display_name, email, created_at) values
      ('jordin-owner', 'admin', 'Jordin', 'jordin@example.com', '2024-01-01T00:00:00Z'),
      ('jake-editor', 'editor', 'Jake P', 'jake@example.com', '2024-06-01T00:00:00Z'),
      ('removed-admin', 'admin', 'Gone', 'gone@example.com', '2023-01-01T00:00:00Z');
    update members set removed_at = '2026-01-01T00:00:00Z' where user_id = 'removed-admin';
    create table if not exists book_owner (user_id text primary key);
    insert into book_owner (user_id) values ('jordin-owner') on conflict (user_id) do nothing;
    update farms set owner_user_id = 'jordin-owner'
      where id = 'farm-legacy' and owner_user_id is null;
    insert into fields (id, name, version, doc) values
      ('fld-st4', 'ST4 Edge', 3, '{"id":"fld-st4","name":"ST4 Edge","version":3}'::jsonb);
    insert into applied_ops (op_id, field_id, actor_id, actor_name, op_type, base_version, status, summary)
      values ('op-1', 'fld-st4', 'jake-editor', 'Jake P', 'paint', 1, 'applied', 'painted');
    insert into invites (email, role) values ('invitee@example.com', 'editor');
    insert into share_links (token) values ('tok-1');
    insert into access_requests (user_id, display_name, email)
      values ('req-1', 'Req', 'req@example.com');
    insert into stock_records (id, kind, body, updated_at)
      values ('stk-1', 'movement', '{"qty":1}'::jsonb, '2026-11-01T00:00:00Z');
    insert into send_records (id, field_id, kind, body, updated_at)
      values ('snd-1', 'fld-st4', 'soil', '{}'::jsonb, '2026-11-01T00:00:00Z');
    insert into device_records (store, id, field_id, body, updated_at)
      values ('cabinet-order', 'order', '', '{"ids":["legacy"]}'::jsonb, '2026-11-01T00:00:00Z');
    insert into device_snapshots (id, device_id, bytes, keys)
      values ('snap-1', 'dev-1', 12, '[]'::jsonb);
    insert into lab_files (report_id, file_name, data)
      values ('lab-1', 'a.pdf', 'data:legacy');
    insert into stage_records (id, field_id, season, to_stage, advanced_at)
      values ('stg:fld-st4:1', 'fld-st4', 2026, 'Bloom', '2026-11-01T00:00:00Z');
    insert into season_snapshots (id, field_id, season, kind, taken_at, payload)
      values ('snp:fld-st4:1', 'fld-st4', 2026, 'stage', '2026-11-01T00:00:00Z', '{}'::jsonb);
    insert into vine_marks (field_id, row_n, vine_n, state, updated_at)
      values ('fld-st4', 1, 1, 'ok', '2026-11-01T00:00:00Z');
    insert into labor_revs (entry_id, field_id, hours, updated_at)
      values ('labrev-1', 'fld-st4', 1.5, '2026-11-01T00:00:00Z');
    insert into field_backups (field_id, day, states, labor)
      values ('fld-st4', '2026-11-01', '{}'::jsonb, '[]'::jsonb);
    insert into write_events (kind, field_id) values ('paint', 'fld-st4');
  `);
}

async function seedUser(pg: PGliteType, id: string, name: string, email: string): Promise<void> {
  await pg.query(
    `insert into "user" (id, name, email, "emailVerified", "createdAt", "updatedAt")
     values ($1, $2, $3, true, now(), now())
     on conflict (id) do nothing`,
    [id, name, email],
  );
}

test("G-3 1 login.tsx", () => {
  const src = readFileSync(new URL("../../routes/login.tsx", import.meta.url), "utf8");
  assert.ok(src.includes("Sign in with Google or X to open your farm."));
  assert.ok(!src.includes("to open the book."));
  assert.ok(src.includes("is-secondary"));
  assert.ok(src.includes("background:transparent") && src.includes("1.5px solid #e0b84c"));
  assert.ok(!src.includes('type="password"') && !src.includes('type="email"'));
});

test("G-3 2 styles.css lock + name-farm.css + no 0024", () => {
  const hash = createHash("sha256").update(readFileSync(new URL("../../styles.css", import.meta.url))).digest("hex");
  assert.equal(hash, "b407f1fc525e5a5fdb6848778707acd2fa6c99be5b2bb4e4266124cfe5686a1c");
  const css = readFileSync(new URL("../../components/field/name-farm.css", import.meta.url), "utf8");
  for (const v of ["#121a14", "28px 28px 0 0", "#3a443c", "#161e18", "#2c362e", "#3d3420", "#6a5c40", "#e0b84c", "52px", "48px"]) {
    assert.ok(css.includes(v), v);
  }
  const migrations = readdirSync(new URL("../../../migrations", import.meta.url)).filter((f) => f.endsWith(".sql"));
  assert.ok(!migrations.some((f) => f.startsWith("0024")));
});

test("G-3 3 needsFarmName", () => {
  assert.equal(needsFarmName({ role: "owner", farmId: "farm-new", name: "Farm", liveFieldCount: 0 }), true);
  assert.equal(needsFarmName({ role: "owner", farmId: "farm-new", name: " Farm ", liveFieldCount: 0 }), true);
  assert.equal(needsFarmName({ role: "owner", farmId: "farm-legacy", name: "Farm", liveFieldCount: 0 }), false);
  assert.equal(needsFarmName({ role: "editor", farmId: "farm-new", name: "Farm", liveFieldCount: 0 }), false);
  assert.equal(needsFarmName({ role: "viewer", farmId: "farm-new", name: "Farm", liveFieldCount: 0 }), false);
  assert.equal(needsFarmName({ role: "owner", farmId: "farm-new", name: "Farm", liveFieldCount: 1 }), false);
  assert.equal(needsFarmName({ role: "owner", farmId: "farm-new", name: "Test Farm B", liveFieldCount: 0 }), false);
});

test("G-3 4 nameFarmCore owner + View only + Not saved + 61 chars", async () => {
  const pg = await fresh("0022_farms.sql");
  try {
    await seedLegacy(pg);
    await pg.exec(sql0023);
    await seedUser(pg, "owner-1", "Owner", "o@example.com");
    await seedUser(pg, "editor-1", "Editor", "e@example.com");
    const sql = toSql(pg);
    const farm = await activeFarmOf("owner-1", sql);
    assert.ok(farm);
    await sql`insert into members (farm_id, user_id, role, display_name, email) values (${farm.farmId}, ${"editor-1"}, ${"editor"}, ${"Editor"}, ${"e@example.com"})`;
    const ok = await nameFarmCore(sql, "owner-1", { name: "Test Farm B" });
    assert.equal(ok.ok, true);
    if (ok.ok) {
      const row = await one<{ name: string; farm_name: string }>(pg, `select f.name, s.farm_name from farms f join settings s on s.farm_id = f.id where f.id = $1`, [farm.farmId]);
      assert.equal(row.name, "Test Farm B");
      assert.equal(row.farm_name, "Test Farm B");
    }
    const viewOnly = await nameFarmCore(sql, "editor-1", { name: "Nope" });
    assert.equal(viewOnly.ok, false);
    if (!viewOnly.ok) assert.equal(viewOnly.reason, "View only");
    const notSaved = await nameFarmCore(sql, "owner-1", { name: "   " });
    assert.equal(notSaved.ok, false);
    if (!notSaved.ok) assert.equal(notSaved.reason, "Not saved");
    assert.equal(cleanFarmName("x".repeat(61)).length, 60);
  } finally {
    await pg.close();
  }
});

test("G-3 5 mirrorFarmName", async () => {
  const pg = await fresh("0022_farms.sql");
  try {
    await seedLegacy(pg);
    await pg.exec(sql0023);
    await seedUser(pg, "owner-2", "Owner", "o2@example.com");
    const sql = toSql(pg);
    const farm = await activeFarmOf("owner-2", sql);
    assert.ok(farm);
    const stored = await one<{ farm_name: string }>(pg, `select farm_name from settings where farm_id = $1`, [farm.farmId]);
    await mirrorFarmName(sql, farm.farmId, "Mirrored Farm", stored.farm_name);
    const after = await one<{ name: string }>(pg, `select name from farms where id = $1`, [farm.farmId]);
    assert.equal(after.name, "Mirrored Farm");
  } finally {
    await pg.close();
  }
});

test("G-3 6 myRoleFarmShape", async () => {
  const pg = await fresh("0022_farms.sql");
  try {
    await seedLegacy(pg);
    await pg.exec(sql0023);
    await seedUser(pg, "new-1", "New", "n@example.com");
    const sql = toSql(pg);
    const farm = await activeFarmOf("new-1", sql);
    assert.ok(farm);
    const shape = await myRoleFarmShape(sql, farm);
    assert.equal(shape.needsName, true);
    await sql`insert into fields (id, name, version, deleted_at, user_id, device_id, doc, farm_id) values (${"fld-x"}, ${"X"}, ${1}, ${null}, ${"new-1"}, ${""}, ${"{}"}::jsonb, ${farm.farmId})`;
    const after = await myRoleFarmShape(sql, farm);
    assert.equal(after.needsName, false);
  } finally {
    await pg.close();
  }
});

test("G-3 7 shouldOpenNameSheet", () => {
  const base = { signedIn: true, roleFresh: true, farm: { id: "farm-new", needsName: true, role: "owner" }, skipped: [] as string[], otherSheetOpen: false, route: "/" };
  assert.equal(shouldOpenNameSheet(base), true);
  assert.equal(shouldOpenNameSheet({ ...base, skipped: ["farm-new"] }), false);
  assert.equal(shouldOpenNameSheet({ ...base, farm: { id: "farm-legacy", needsName: true, role: "owner" } }), false);
  assert.equal(shouldOpenNameSheet({ ...base, farm: { id: "farm-new", needsName: true, role: "editor" } }), false);
  assert.equal(shouldOpenNameSheet({ ...base, roleFresh: false }), false);
  assert.equal(shouldOpenNameSheet({ ...base, otherSheetOpen: true }), false);
  assert.equal(shouldOpenNameSheet({ ...base, route: "/master" }), false);
  assert.equal(shouldOpenNameSheet({ ...base, route: "/login" }), false);
});
