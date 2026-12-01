import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import test from "node:test";
import type { PGlite as PGliteType } from "@electric-sql/pglite";

const migrationsDir = new URL("../../../migrations/", import.meta.url);
const readRel = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const readMigration = (name: string) => readFileSync(new URL(name, migrationsDir), "utf8");
const sql0022 = readMigration("0022_farms.sql");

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

const UNTAGGED = [
  "user",
  "session",
  "account",
  "verification",
  "_migrations",
  "owner_audit",
  "vine_marks",
  "labor_revs",
  "field_backups",
  "weather_days",
  "weather_meta",
  "weather_archive",
  "write_events",
] as const;

const PG_TIMEOUT = { timeout: 60_000 };

function migrationFilesThrough(last: string): string[] {
  return readdirSync(migrationsDir)
    .filter((name) => /^\d{4}_.+\.sql$/.test(name) && name <= last)
    .sort();
}

async function applyFiles(pg: PGliteType, names: string[]): Promise<void> {
  for (const name of names) await pg.exec(readMigration(name));
}

async function fresh(through = "0021_owner_audit.sql"): Promise<PGliteType> {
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

async function farmIdCounts(pg: PGliteType, table: string): Promise<{ legacy: number; other: number; total: number }> {
  const row = await one<{ legacy: number; other: number; total: number }>(
    pg,
    `select
       count(*) filter (where farm_id = 'farm-legacy')::int as legacy,
       count(*) filter (where farm_id is distinct from 'farm-legacy')::int as other,
       count(*)::int as total
     from ${table}`,
  );
  return { legacy: Number(row.legacy), other: Number(row.other), total: Number(row.total) };
}

async function columnNames(pg: PGliteType, table: string): Promise<string[]> {
  const rows = (
    await pg.query<{ column_name: string }>(
      `select column_name from information_schema.columns
        where table_schema = 'public' and table_name = $1
        order by ordinal_position`,
      [table],
    )
  ).rows;
  return rows.map((row) => row.column_name);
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

async function seedLegacy(pg: PGliteType, opts?: { bookOwner?: string; farmName?: string }): Promise<void> {
  const farmName = opts?.farmName ?? "Goldnuts";
  await pg.query(`update settings set farm_name = $1 where id = 1`, [farmName]);
  await pg.exec(`
    insert into members (user_id, role, display_name, email, created_at) values
      ('admin-early', 'admin', 'Early Admin', 'early@example.com', '2024-01-01T00:00:00Z'),
      ('admin-late', 'admin', 'Late Admin', 'late@example.com', '2025-01-01T00:00:00Z'),
      ('editor-1', 'editor', 'Jake', 'jake@example.com', '2024-06-01T00:00:00Z'),
      ('removed-admin', 'admin', 'Gone', 'gone@example.com', '2023-01-01T00:00:00Z');
    update members set removed_at = '2026-01-01T00:00:00Z' where user_id = 'removed-admin';
  `);
  if (opts?.bookOwner) {
    await pg.query(`create table if not exists book_owner (user_id text primary key)`);
    await pg.query(`insert into book_owner (user_id) values ($1) on conflict (user_id) do nothing`, [opts.bookOwner]);
  }
  await pg.exec(`
    insert into fields (id, name, version, doc) values
      ('fld-st4', 'ST4 Edge', 3, '{"id":"fld-st4","name":"ST4 Edge"}'::jsonb);
    insert into applied_ops (op_id, field_id, actor_id, actor_name, op_type, base_version, status, summary)
      values ('op-1', 'fld-st4', 'editor-1', 'Jake', 'paint', 1, 'applied', 'painted');
    insert into invites (email, role) values ('invitee@example.com', 'editor');
    insert into share_links (token) values ('tok-1');
    insert into access_requests (user_id, display_name, email)
      values ('req-1', 'Req', 'req@example.com');
    insert into stock_records (id, kind, body, updated_at)
      values ('stk-1', 'movement', '{"qty":1}'::jsonb, '2026-11-01T00:00:00Z');
    insert into send_records (id, field_id, kind, body, updated_at)
      values ('snd-1', 'fld-st4', 'soil', '{}'::jsonb, '2026-11-01T00:00:00Z');
    insert into device_records (store, id, field_id, body, updated_at)
      values ('cabinet-order', 'order', '', '{"ids":[]}'::jsonb, '2026-11-01T00:00:00Z');
    insert into device_snapshots (id, device_id, bytes, keys)
      values ('snap-1', 'dev-1', 12, '[]'::jsonb);
    insert into lab_files (report_id, file_name, data)
      values ('lab-1', 'a.pdf', 'data:...');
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
    insert into write_events (kind) values ('paint');
  `);
}

test("G-1 1 backfill tags every existing farm-owned row to farm-legacy; owner comes from book_owner", PG_TIMEOUT, async () => {
  const pg = await fresh();
  try {
    await seedLegacy(pg, { bookOwner: "jordin-owner", farmName: "Goldnuts" });
    const beforeDoc = await one<{ name: string; version: number; doc: unknown }>(
      pg,
      `select name, version, doc from fields where id = 'fld-st4'`,
    );
    const beforeHours = await one<{ hours: number }>(pg, `select hours from labor_revs where entry_id = 'labrev-1'`);
    await pg.exec(sql0022);

    const farm = await one<{ id: string; name: string; owner_user_id: string | null; paid: boolean }>(
      pg,
      `select id, name, owner_user_id, paid from farms`,
    );
    assert.equal(farm.id, "farm-legacy");
    assert.equal(farm.name, "Goldnuts");
    assert.equal(farm.owner_user_id, "jordin-owner");
    assert.equal(farm.paid, true);
    assert.equal(await countOf(pg, "farms"), 1);

    for (const table of TAGGED) {
      const counts = await farmIdCounts(pg, table);
      assert.ok(counts.total > 0, `${table} should have seed rows`);
      assert.equal(counts.other, 0, `${table} has rows not on farm-legacy`);
      assert.equal(counts.legacy, counts.total, `${table} backfill`);
    }

    const afterDoc = await one<{ name: string; version: number; doc: unknown }>(
      pg,
      `select name, version, doc from fields where id = 'fld-st4'`,
    );
    assert.equal(afterDoc.name, "ST4 Edge");
    assert.equal(Number(afterDoc.version), 3);
    assert.deepEqual(afterDoc.doc, beforeDoc.doc);
    assert.equal(beforeDoc.name, afterDoc.name);
    const afterHours = await one<{ hours: number }>(pg, `select hours from labor_revs where entry_id = 'labrev-1'`);
    assert.equal(Number(afterHours.hours), 1.5);
    assert.equal(Number(beforeHours.hours), 1.5);
    const vine = await one<{ state: string }>(pg, `select state from vine_marks where field_id = 'fld-st4' and row_n = 1 and vine_n = 1 and deleted_at is null`);
    assert.equal(vine.state, "ok");
  } finally {
    await pg.close();
  }
});

test("G-1 2 re-running the migration is a no-op: counts, owner, name and paid stay the same", PG_TIMEOUT, async () => {
  const pg = await fresh();
  try {
    await seedLegacy(pg, { bookOwner: "jordin-owner", farmName: "Goldnuts" });
    await pg.exec(sql0022);
    const first = await one<{ id: string; name: string; owner_user_id: string | null; paid: boolean; created_at: string }>(
      pg,
      `select id, name, owner_user_id, paid, created_at::text as created_at from farms where id = 'farm-legacy'`,
    );
    const firstCounts: Record<string, number> = {};
    for (const table of TAGGED) firstCounts[table] = (await farmIdCounts(pg, table)).total;

    await pg.query(`update settings set farm_name = $1 where id = 1`, ["Changed later"]);
    await pg.exec(sql0022);

    const second = await one<{ id: string; name: string; owner_user_id: string | null; paid: boolean; created_at: string }>(
      pg,
      `select id, name, owner_user_id, paid, created_at::text as created_at from farms where id = 'farm-legacy'`,
    );
    assert.deepEqual(second, first);
    assert.equal(await countOf(pg, "farms"), 1);
    for (const table of TAGGED) {
      const counts = await farmIdCounts(pg, table);
      assert.equal(counts.total, firstCounts[table], `${table} count changed on re-run`);
      assert.equal(counts.other, 0, `${table} gained a non-legacy farm_id on re-run`);
    }
    const settingsName = await one<{ farm_name: string }>(pg, `select farm_name from settings where id = 1`);
    assert.equal(settingsName.farm_name, "Changed later");
  } finally {
    await pg.close();
  }
});

test("G-1 3 new rows that omit farm_id receive the farm-legacy default", PG_TIMEOUT, async () => {
  const pg = await fresh();
  try {
    await seedLegacy(pg, { bookOwner: "jordin-owner" });
    await pg.exec(sql0022);
    await pg.exec(`
      insert into fields (id, name, version, doc) values
        ('fld-new', 'New Field', 1, '{"id":"fld-new"}'::jsonb);
      insert into members (user_id, role, display_name, email)
        values ('new-user', 'viewer', 'New', 'new@example.com');
      insert into device_records (store, id, body, updated_at)
        values ('wx-module', 'thresholds', '{"t":1}'::jsonb, '2026-11-19T00:00:00Z');
      insert into applied_ops (op_id, field_id, actor_id, actor_name, op_type, base_version, status, summary)
        values ('op-new', 'fld-new', 'new-user', 'New', 'paint', 1, 'applied', 'painted');
      insert into stock_records (id, kind, body)
        values ('stk-new', 'lot', '{}'::jsonb);
      insert into invites (email, role) values ('new-invite@example.com', 'viewer');
    `);
    const rows = (
      await pg.query<{ src: string; farm_id: string }>(`
        select 'fields' as src, farm_id from fields where id = 'fld-new'
        union all select 'members', farm_id from members where user_id = 'new-user'
        union all select 'device_records', farm_id from device_records where store = 'wx-module' and id = 'thresholds'
        union all select 'applied_ops', farm_id from applied_ops where op_id = 'op-new'
        union all select 'stock_records', farm_id from stock_records where id = 'stk-new'
        union all select 'invites', farm_id from invites where email = 'new-invite@example.com'
      `)
    ).rows;
    assert.equal(rows.length, 6);
    for (const row of rows) assert.equal(row.farm_id, "farm-legacy", row.src);
  } finally {
    await pg.close();
  }
});

test("G-1 4 with no book_owner table, or an empty one, the earliest active admin/owner member becomes the owner", PG_TIMEOUT, async () => {
  const pg = await fresh();
  try {
    await seedLegacy(pg, { farmName: "Goldnuts" });
    const missing = await one<{ exists: boolean }>(
      pg,
      `select to_regclass('public.book_owner') is not null as exists`,
    );
    assert.equal(missing.exists, false);
    await pg.exec(sql0022);
    const farm = await one<{ owner_user_id: string | null; name: string; paid: boolean }>(
      pg,
      `select owner_user_id, name, paid from farms where id = 'farm-legacy'`,
    );
    assert.equal(farm.owner_user_id, "admin-early");
    assert.equal(farm.name, "Goldnuts");
    assert.equal(farm.paid, true);
  } finally {
    await pg.close();
  }
  const withEmpty = await fresh();
  try {
    await seedLegacy(withEmpty, { farmName: "Goldnuts" });
    await withEmpty.exec(`create table if not exists book_owner (user_id text primary key)`);
    assert.equal(await countOf(withEmpty, "book_owner"), 0);
    await withEmpty.exec(sql0022);
    const farm = await one<{ owner_user_id: string | null }>(
      withEmpty,
      `select owner_user_id from farms where id = 'farm-legacy'`,
    );
    assert.equal(farm.owner_user_id, "admin-early", "an empty book_owner falls back to the earliest active admin");
  } finally {
    await withEmpty.close();
  }
});

test("G-1 5 an empty book still gets farm-legacy, with a null owner and the name Farm", PG_TIMEOUT, async () => {
  const pg = await fresh();
  try {
    const members = await countOf(pg, "members");
    assert.equal(members, 0);
    const settings = await one<{ farm_name: string }>(pg, `select farm_name from settings where id = 1`);
    assert.equal(settings.farm_name, "");
    await pg.exec(sql0022);
    const farm = await one<{ id: string; name: string; owner_user_id: string | null; paid: boolean }>(
      pg,
      `select id, name, owner_user_id, paid from farms`,
    );
    assert.equal(farm.id, "farm-legacy");
    assert.equal(farm.name, "Farm");
    assert.equal(farm.owner_user_id, null);
    assert.equal(farm.paid, true);
    const settingsFarm = await farmIdCounts(pg, "settings");
    assert.equal(settingsFarm.total, 1);
    assert.equal(settingsFarm.legacy, 1);
  } finally {
    await pg.close();
  }
});

test("G-1 6 farm_id is only on the agreed tables; primary keys are unchanged", PG_TIMEOUT, async () => {
  const pg = await fresh();
  try {
    await seedLegacy(pg, { bookOwner: "jordin-owner" });
    await pg.exec(sql0022);

    for (const table of TAGGED) {
      const cols = await columnNames(pg, table);
      assert.ok(cols.includes("farm_id"), `${table} missing farm_id`);
    }
    const farmCols = await columnNames(pg, "farms");
    assert.deepEqual(
      ["id", "name", "owner_user_id", "paid", "created_at"].every((col) => farmCols.includes(col)),
      true,
    );
    const inviteCols = await columnNames(pg, "invites");
    assert.ok(inviteCols.includes("sent_at"));
    assert.ok(inviteCols.includes("send_error"));

    for (const table of UNTAGGED) {
      const cols = await columnNames(pg, table);
      assert.equal(cols.includes("farm_id"), false, `${table} should not have farm_id`);
    }
    const bookOwnerCols = await columnNames(pg, "book_owner");
    assert.equal(bookOwnerCols.includes("farm_id"), false);

    assert.deepEqual(await primaryKey(pg, "farms"), ["id"]);
    assert.deepEqual(await primaryKey(pg, "fields"), ["id"]);
    assert.deepEqual(await primaryKey(pg, "members"), ["user_id"]);
    assert.deepEqual(await primaryKey(pg, "settings"), ["id"]);
    assert.deepEqual(await primaryKey(pg, "invites"), ["email"]);
    assert.deepEqual(await primaryKey(pg, "applied_ops"), ["op_id"]);
    assert.deepEqual(await primaryKey(pg, "device_records"), ["store", "id"]);
    assert.deepEqual(await primaryKey(pg, "stock_records"), ["id"]);
    assert.deepEqual(await primaryKey(pg, "send_records"), ["id"]);
    assert.deepEqual(await primaryKey(pg, "lab_files"), ["report_id"]);
    assert.deepEqual(await primaryKey(pg, "stage_records"), ["id"]);
    assert.deepEqual(await primaryKey(pg, "season_snapshots"), ["id"]);
    assert.deepEqual(await primaryKey(pg, "access_requests"), ["user_id"]);
    assert.deepEqual(await primaryKey(pg, "share_links"), ["token"]);
    assert.deepEqual(await primaryKey(pg, "device_snapshots"), ["id"]);
  } finally {
    await pg.close();
  }
});

test("G-1 7 source lock: 0022 stays additive; later migrations may read farm_id", () => {
  const files = readdirSync(migrationsDir);
  assert.ok(files.includes("0022_farms.sql"));
  assert.equal(files.some((file) => /^002[4-9]|^00[3-9]\d/.test(file)), false);

  const bare = sql0022.replace(/--.*$/gm, "").replace(/\/\*[\s\S]*?\*\//g, "");
  assert.doesNotMatch(bare, /\bdelete\s+from\b/i);
  assert.doesNotMatch(bare, /\bupdate\s+[a-z_]/i);
  assert.doesNotMatch(bare, /\btruncate\b/i);
  assert.doesNotMatch(bare, /\bdrop\s+(table|column|constraint)\b/i);
  assert.match(sql0022, /create table if not exists farms/);
  assert.match(sql0022, /on conflict \(id\) do nothing/);
  assert.match(sql0022, /to_regclass\('public\.book_owner'\)/);
  assert.match(sql0022, /role in \('admin', 'owner'\)/);
  assert.match(sql0022, /sent_at/);
  assert.match(sql0022, /send_error/);
  for (const table of TAGGED) {
    assert.match(sql0022, new RegExp(`alter table ${table} add column if not exists farm_id text not null default 'farm-legacy'`));
  }

  const g0 = readRel("./g0.test.ts");
  assert.match(g0, /\^002\[4-9\]\|\^00\[3-9\]\\d/);
  assert.doesNotMatch(g0, /\^002\[2-9\]\|\^00\[3-9\]\\d/);
});
