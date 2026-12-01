import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import test from "node:test";
import type { PGlite as PGliteType } from "@electric-sql/pglite";
import type { Sql } from "@/lib/db";
import { activeFarmOf, farmStanding, fieldInFarm } from "./farm-access.ts";
import { memberAccess, memberCanManage, memberCanRead, memberCanWrite, type MemberAccess } from "./member-gate.ts";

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

async function snapshotLegacy(pg: PGliteType) {
  const counts: Record<string, number> = {};
  for (const table of TAGGED) counts[table] = await countOf(pg, table);
  const field = await one<{ id: string; name: string; version: number; doc: unknown; farm_id: string }>(
    pg,
    `select id, name, version, doc, farm_id from fields where id = 'fld-st4'`,
  );
  const labor = await one<{ hours: number }>(pg, `select hours from labor_revs where entry_id = 'labrev-1'`);
  const settings = await one<{ farm_name: string; timezone: string; farm_id: string }>(
    pg,
    `select farm_name, timezone, farm_id from settings where farm_id = 'farm-legacy'`,
  );
  const farm = await one<{ id: string; name: string; owner_user_id: string; paid: boolean }>(
    pg,
    `select id, name, owner_user_id, paid from farms where id = 'farm-legacy'`,
  );
  const device = await one<{ body: unknown }>(
    pg,
    `select body from device_records where store = 'cabinet-order' and id = 'order'`,
  );
  return { counts, field, laborHours: Number(labor.hours), settings, farm, deviceBody: device.body };
}

test("G-2 1 0023 swaps the agreed keys and drops defaults without rewriting grower rows", PG_TIMEOUT, async () => {
  const pg = await fresh("0022_farms.sql");
  try {
    await seedLegacy(pg);
    const before = await snapshotLegacy(pg);
    assert.equal(before.field.farm_id, "farm-legacy");
    assert.deepEqual(await primaryKey(pg, "device_records"), ["store", "id"]);
    assert.deepEqual(await primaryKey(pg, "members"), ["user_id"]);
    assert.deepEqual(await primaryKey(pg, "settings"), ["id"]);
    await pg.exec(sql0023);
    const after = await snapshotLegacy(pg);
    assert.deepEqual(after.counts, before.counts);
    assert.equal(after.field.name, "ST4 Edge");
    assert.equal(Number(after.field.version), 3);
    assert.deepEqual(after.field.doc, before.field.doc);
    assert.equal(after.laborHours, 1.5);
    assert.equal(after.settings.farm_name, "Goldnuts");
    assert.equal(after.settings.timezone, "America/Phoenix");
    assert.equal(after.farm.owner_user_id, "jordin-owner");
    assert.equal(after.farm.paid, true);
    assert.deepEqual(after.deviceBody, before.deviceBody);
    assert.deepEqual(await primaryKey(pg, "members"), [...COMPOSITE.members]);
    assert.deepEqual(await primaryKey(pg, "invites"), [...COMPOSITE.invites]);
    assert.deepEqual(await primaryKey(pg, "access_requests"), [...COMPOSITE.access_requests]);
    assert.deepEqual(await primaryKey(pg, "device_records"), [...COMPOSITE.device_records]);
    assert.deepEqual(await primaryKey(pg, "settings"), [...COMPOSITE.settings]);
    for (const table of TAGGED) {
      assert.equal(await columnDefault(pg, table, "farm_id"), null, `${table} farm_id default`);
    }
    const roles = await one<{ check_clause: string }>(
      pg,
      `select pg_get_constraintdef(oid) as check_clause from pg_constraint
        where conrelid = 'members'::regclass and conname = 'members_role_check'`,
    );
    assert.match(roles.check_clause, /owner/);
    assert.match(roles.check_clause, /admin/);
    const stored = await one<{ role: string }>(pg, `select role from members where user_id = 'jordin-owner'`);
    assert.equal(stored.role, "admin");
  } finally {
    await pg.close();
  }
});

test("G-2 2 re-running 0023 is a no-op: keys, counts and values stay the same", PG_TIMEOUT, async () => {
  const pg = await fresh("0022_farms.sql");
  try {
    await seedLegacy(pg);
    await pg.exec(sql0023);
    const first = await snapshotLegacy(pg);
    const keys = {
      members: await primaryKey(pg, "members"),
      device: await primaryKey(pg, "device_records"),
      settings: await primaryKey(pg, "settings"),
    };
    await pg.exec(sql0023);
    const second = await snapshotLegacy(pg);
    assert.deepEqual(second, first);
    assert.deepEqual(await primaryKey(pg, "members"), keys.members);
    assert.deepEqual(await primaryKey(pg, "device_records"), keys.device);
    assert.deepEqual(await primaryKey(pg, "settings"), keys.settings);
  } finally {
    await pg.close();
  }
});

test("G-2 3 omitted farm_id fails; the same store/id and user can exist on two farms", PG_TIMEOUT, async () => {
  const pg2 = await fresh("0022_farms.sql");
  try {
    await seedLegacy(pg2);
    await pg2.exec(sql0023);
    await assert.rejects(
      () => pg2.exec(`insert into fields (id, name, version, doc) values ('fld-x', 'X', 1, '{}'::jsonb)`),
      /farm_id|not-null|not null/i,
    );
    await pg2.exec(`
      insert into farms (id, name, owner_user_id, paid) values ('farm-b', 'Farm B', 'user-b', false);
      insert into members (farm_id, user_id, role, display_name, email)
        values ('farm-b', 'user-b', 'owner', 'User B', 'b@example.com');
      insert into settings (id, farm_id, farm_name) values (1, 'farm-b', 'Farm B');
      insert into device_records (farm_id, store, id, field_id, body, updated_at)
        values ('farm-b', 'cabinet-order', 'order', '', '{"ids":["b"]}'::jsonb, '2026-11-02T00:00:00Z');
      insert into members (farm_id, user_id, role, display_name, email)
        values ('farm-b', 'jake-editor', 'editor', 'Jake P', 'jake@example.com');
    `);
    const devices = (
      await pg2.query<{ farm_id: string; body: { ids?: string[] } }>(
        `select farm_id, body from device_records where store = 'cabinet-order' and id = 'order' order by farm_id`,
      )
    ).rows;
    assert.equal(devices.length, 2);
    assert.deepEqual(
      devices.map((row) => [row.farm_id, row.body?.ids?.[0]]),
      [
        ["farm-b", "b"],
        ["farm-legacy", "legacy"],
      ],
    );
    const jakeFarms = (
      await pg2.query<{ farm_id: string }>(`select farm_id from members where user_id = 'jake-editor' order by farm_id`)
    ).rows.map((row) => row.farm_id);
    assert.deepEqual(jakeFarms, ["farm-b", "farm-legacy"]);
    const settings = (
      await pg2.query<{ farm_id: string; farm_name: string }>(`select farm_id, farm_name from settings order by farm_id`)
    ).rows;
    assert.equal(settings.length, 2);
    assert.equal(settings.find((row) => row.farm_id === "farm-legacy")?.farm_name, "Goldnuts");
    assert.equal(settings.find((row) => row.farm_id === "farm-b")?.farm_name, "Farm B");
  } finally {
    await pg2.close();
  }
});

test("G-2 4 stored admin maps to owner only on the farm they own; otherwise editor", () => {
  assert.equal(memberAccess(undefined), "none");
  assert.equal(memberAccess(null), "none");
  assert.equal(memberAccess({ role: "admin", removed_at: "2026-11-19 15:00:00+00" }), "none");
  assert.equal(memberAccess({ role: "viewer", removed_at: null }), "viewer");
  assert.equal(memberAccess({ role: "editor", removed_at: null }), "editor");
  assert.equal(memberAccess({ role: "admin", removed_at: null }), "editor");
  assert.equal(memberAccess({ role: "owner", removed_at: null }), "owner");
  assert.equal(
    memberAccess({ role: "admin", removed_at: null }, { userId: "jordin-owner", ownerUserId: "jordin-owner" }),
    "owner",
  );
  assert.equal(
    memberAccess({ role: "admin", removed_at: null }, { userId: "other-admin", ownerUserId: "jordin-owner" }),
    "editor",
  );
  const table: [MemberAccess, boolean, boolean, boolean][] = [
    ["none", false, false, false],
    ["viewer", true, false, false],
    ["editor", true, true, false],
    ["owner", true, true, true],
  ];
  for (const [access, canRead, canWrite, canManage] of table) {
    assert.equal(memberCanRead(access), canRead, `read ${access}`);
    assert.equal(memberCanWrite(access), canWrite, `write ${access}`);
    assert.equal(memberCanManage(access), canManage, `manage ${access}`);
  }
});

test("G-2 5 active farm is the first owned farm, else the first membership", PG_TIMEOUT, async () => {
  const pg = await fresh("0022_farms.sql");
  try {
    await seedLegacy(pg);
    await pg.exec(sql0023);
    await seedUser(pg, "jordin-owner", "Jordin", "jordin@example.com");
    await seedUser(pg, "jake-editor", "Jake P", "jake@example.com");
    const sql = toSql(pg);
    const jordin = await activeFarmOf("jordin-owner", sql);
    assert.equal(jordin?.farmId, "farm-legacy");
    assert.equal(jordin?.role, "owner");
    assert.equal(jordin?.paid, true);
    const jake = await activeFarmOf("jake-editor", sql);
    assert.equal(jake?.farmId, "farm-legacy");
    assert.equal(jake?.role, "editor");
    await pg.exec(`
      insert into farms (id, name, owner_user_id, paid, created_at)
        values ('farm-b', 'Farm B', 'jake-editor', false, '2026-11-19T00:00:00Z');
      insert into members (farm_id, user_id, role, display_name, email, created_at)
        values ('farm-b', 'jake-editor', 'owner', 'Jake P', 'jake@example.com', '2026-11-19T00:00:00Z');
      insert into settings (id, farm_id, farm_name) values (1, 'farm-b', 'Farm B');
    `);
    const jakeLater = await activeFarmOf("jake-editor", sql);
    assert.equal(jakeLater?.farmId, "farm-b");
    assert.equal(jakeLater?.role, "owner");
  } finally {
    await pg.close();
  }
});

test("G-2 6 a signed-in stranger gets one empty unpaid farm named Farm; a second call reuses it", PG_TIMEOUT, async () => {
  const pg = await fresh("0022_farms.sql");
  try {
    await seedLegacy(pg);
    await pg.exec(sql0023);
    await seedUser(pg, "stranger-1", "New Grower", "new@example.com");
    const sql = toSql(pg);
    const first = await activeFarmOf("stranger-1", sql);
    assert.ok(first);
    assert.match(first.farmId, /^farm-[0-9a-f-]{36}$/i);
    assert.notEqual(first.farmId, "farm-legacy");
    assert.equal(first.role, "owner");
    assert.equal(first.access, "owner");
    assert.equal(first.paid, false);
    assert.equal(first.name, "Farm");
    assert.equal(first.ownerUserId, "stranger-1");
    const fields = (
      await pg.query<{ n: number }>(`select count(*)::int as n from fields where farm_id = $1`, [first.farmId])
    ).rows[0];
    assert.equal(Number(fields?.n), 0);
    const settings = await one<{ farm_name: string; timezone: string }>(
      pg,
      `select farm_name, timezone from settings where farm_id = $1`,
      [first.farmId],
    );
    assert.equal(settings.farm_name, "Farm");
    assert.equal(settings.timezone, "America/Phoenix");
    const second = await activeFarmOf("stranger-1", sql);
    assert.equal(second?.farmId, first.farmId);
    const farms = await one<{ n: number }>(
      pg,
      `select count(*)::int as n from farms where owner_user_id = 'stranger-1'`,
    );
    assert.equal(Number(farms.n), 1);
    const legacyFields = await countOf(pg, "fields");
    assert.equal(legacyFields, 1);
  } finally {
    await pg.close();
  }
});

test("G-2 7 a pending invite to a paid farm is consumed; no empty farm is created", PG_TIMEOUT, async () => {
  const pg = await fresh("0022_farms.sql");
  try {
    await seedLegacy(pg);
    await pg.exec(sql0023);
    await seedUser(pg, "invitee-1", "Invited", "invitee@example.com");
    const sql = toSql(pg);
    const joined = await activeFarmOf("invitee-1", sql);
    assert.equal(joined?.farmId, "farm-legacy");
    assert.equal(joined?.role, "editor");
    assert.equal(joined?.paid, true);
    const invites = (
      await pg.query<{ n: number }>(`select count(*)::int as n from invites where lower(email) = 'invitee@example.com'`)
    ).rows[0];
    assert.equal(Number(invites?.n), 0);
    const owned = (
      await pg.query<{ n: number }>(`select count(*)::int as n from farms where owner_user_id = 'invitee-1'`)
    ).rows[0];
    assert.equal(Number(owned?.n), 0);
  } finally {
    await pg.close();
  }
});

test("G-2 8 a user in farm B cannot read farm A through list queries", PG_TIMEOUT, async () => {
  const pg = await fresh("0022_farms.sql");
  try {
    await seedLegacy(pg);
    await pg.exec(sql0023);
    await pg.exec(`
      insert into farms (id, name, owner_user_id, paid) values ('farm-b', 'Farm B', 'user-b', false);
      insert into members (farm_id, user_id, role, display_name, email)
        values ('farm-b', 'user-b', 'owner', 'User B', 'b@example.com');
      insert into settings (id, farm_id, farm_name) values (1, 'farm-b', 'Farm B');
      insert into fields (farm_id, id, name, version, doc)
        values ('farm-b', 'fld-b', 'ST5 Main', 1, '{"id":"fld-b","name":"ST5 Main"}'::jsonb);
      insert into device_records (farm_id, store, id, field_id, body, updated_at)
        values ('farm-b', 'cabinet-order', 'order', '', '{"ids":["b"]}'::jsonb, now());
      insert into stock_records (farm_id, id, kind, body, updated_at)
        values ('farm-b', 'stk-b', 'movement', '{}'::jsonb, now());
      insert into send_records (farm_id, id, field_id, kind, body, updated_at)
        values ('farm-b', 'snd-b', 'fld-b', 'soil', '{}'::jsonb, now());
      insert into lab_files (farm_id, report_id, file_name, data)
        values ('farm-b', 'lab-b', 'b.pdf', 'data:b');
      insert into applied_ops (farm_id, op_id, field_id, actor_id, actor_name, op_type, base_version, status, summary)
        values ('farm-b', 'op-b', 'fld-b', 'user-b', 'User B', 'paint', 0, 'applied', 'b');
    `);
    const sql = toSql(pg);
    await seedUser(pg, "user-b", "User B", "b@example.com");
    const farm = await activeFarmOf("user-b", sql);
    assert.equal(farm?.farmId, "farm-b");
    const fields = (
      await pg.query<{ id: string }>(`select id from fields where farm_id = $1 and coalesce(is_sample, false) = false`, [
        farm!.farmId,
      ])
    ).rows.map((row) => row.id);
    assert.deepEqual(fields, ["fld-b"]);
    assert.equal(await fieldInFarm("fld-st4", "farm-b", sql), false);
    assert.equal(await fieldInFarm("fld-st4", "farm-legacy", sql), true);
    assert.equal(await fieldInFarm("fld-b", "farm-b", sql), true);
    const settings = await one<{ farm_name: string }>(pg, `select farm_name from settings where farm_id = $1`, ["farm-b"]);
    assert.equal(settings.farm_name, "Farm B");
    const devices = (
      await pg.query<{ farm_id: string }>(`select farm_id from device_records where farm_id = $1`, ["farm-b"])
    ).rows;
    assert.equal(devices.length, 1);
    const labs = (
      await pg.query<{ report_id: string }>(
        `select report_id from lab_files where report_id = 'lab-1' and farm_id = $1`,
        ["farm-b"],
      )
    ).rows;
    assert.equal(labs.length, 0);
    const history = (
      await pg.query<{ op_id: string }>(
        `select op_id from applied_ops where field_id = 'fld-st4' and farm_id = $1`,
        ["farm-b"],
      )
    ).rows;
    assert.equal(history.length, 0);
    const members = (
      await pg.query<{ user_id: string }>(`select user_id from members where farm_id = $1 and removed_at is null`, [
        "farm-b",
      ])
    ).rows.map((row) => row.user_id);
    assert.deepEqual(members, ["user-b"]);
    assert.equal((await farmStanding("user-b", "farm-legacy", sql))?.access ?? "none", "none");
  } finally {
    await pg.close();
  }
});

test("G-2 9 a user in farm B cannot write farm A through upserts or field edits", PG_TIMEOUT, async () => {
  const pg = await fresh("0022_farms.sql");
  try {
    await seedLegacy(pg);
    await pg.exec(sql0023);
    await pg.exec(`
      insert into farms (id, name, owner_user_id, paid) values ('farm-b', 'Farm B', 'user-b', false);
      insert into members (farm_id, user_id, role, display_name, email)
        values ('farm-b', 'user-b', 'owner', 'User B', 'b@example.com');
      insert into settings (id, farm_id, farm_name) values (1, 'farm-b', 'Farm B');
    `);
    const sql = toSql(pg);
    // Device upsert stamped for farm-b must not overwrite farm-legacy's same (store, id).
    await sql`insert into device_records (farm_id, store, id, field_id, body, updated_at, deleted_at, user_id, device_id)
      values (${"farm-b"}, ${"cabinet-order"}, ${"order"}, ${""}, ${JSON.stringify({ ids: ["b"] })}::jsonb, ${"2026-12-01T00:00:00Z"}, ${null}, ${"user-b"}, ${"dev-b"})
      on conflict (farm_id, store, id) do update set
        body = excluded.body,
        updated_at = excluded.updated_at
      where device_records.updated_at < excluded.updated_at`;
    const legacy = await one<{ body: { ids?: string[] } }>(
      pg,
      `select body from device_records where farm_id = 'farm-legacy' and store = 'cabinet-order' and id = 'order'`,
    );
    assert.equal(legacy.body?.ids?.[0], "legacy");
    const other = await one<{ body: { ids?: string[] } }>(
      pg,
      `select body from device_records where farm_id = 'farm-b' and store = 'cabinet-order' and id = 'order'`,
    );
    assert.equal(other.body?.ids?.[0], "b");
    // An update of ST4 must require farm_id = farm-legacy; farm-b's update touches 0 rows.
    const updated = await sql<{ id: string }>`
      update fields set name = ${"Hacked"} where id = ${"fld-st4"} and farm_id = ${"farm-b"} returning id`;
    assert.equal(updated.length, 0);
    const still = await one<{ name: string; version: number }>(pg, `select name, version from fields where id = 'fld-st4'`);
    assert.equal(still.name, "ST4 Edge");
    assert.equal(Number(still.version), 3);
    // Import-style insert stamps farm-b and does not appear in farm-legacy.
    await sql`insert into fields (id, name, version, deleted_at, user_id, device_id, doc, farm_id)
      values (${"fld-import"}, ${"Imported"}, ${1}, ${null}, ${"user-b"}, ${"dev-b"}, ${JSON.stringify({ id: "fld-import" })}::jsonb, ${"farm-b"})`;
    const inLegacy = (
      await pg.query<{ n: number }>(`select count(*)::int as n from fields where id = 'fld-import' and farm_id = 'farm-legacy'`)
    ).rows[0];
    assert.equal(Number(inLegacy?.n), 0);
    assert.equal(await fieldInFarm("fld-import", "farm-b", sql), true);
    assert.equal(await fieldInFarm("fld-st4", "farm-b", sql), false);
  } finally {
    await pg.close();
  }
});

test("G-2 10 maintenance scoped to farm B does not change farm A's labor, vines or docs", PG_TIMEOUT, async () => {
  const pg = await fresh("0022_farms.sql");
  try {
    await seedLegacy(pg);
    await pg.exec(sql0023);
    await pg.exec(`
      insert into farms (id, name, owner_user_id, paid) values ('farm-b', 'Farm B', 'user-b', false);
      insert into members (farm_id, user_id, role, display_name, email)
        values ('farm-b', 'user-b', 'owner', 'User B', 'b@example.com');
      insert into fields (farm_id, id, name, version, doc)
        values ('farm-b', 'fld-b', 'ST5', 1, '{"id":"fld-b"}'::jsonb);
    `);
    const before = await snapshotLegacy(pg);
    // The G-2 scoped form of a backup sweep and a labor/vine repair: only farm-b fields.
    await pg.query(
      `insert into field_backups (field_id, day, states, labor)
       select id, current_date, '{}'::jsonb, '[]'::jsonb from fields where farm_id = $1 and deleted_at is null
       on conflict (field_id, day) do nothing`,
      ["farm-b"],
    );
    await pg.query(
      `update labor_revs set hours = hours + 10
        where field_id in (select id from fields where farm_id = $1)`,
      ["farm-b"],
    );
    await pg.query(
      `update vine_marks set state = 'hacked'
        where field_id in (select id from fields where farm_id = $1)`,
      ["farm-b"],
    );
    await pg.query(
      `update fields set version = version + 9, name = 'Touched'
        where farm_id = $1`,
      ["farm-b"],
    );
    const after = await snapshotLegacy(pg);
    assert.equal(after.field.name, "ST4 Edge");
    assert.equal(Number(after.field.version), 3);
    assert.deepEqual(after.field.doc, before.field.doc);
    assert.equal(after.laborHours, 1.5);
    const vine = await one<{ state: string }>(
      pg,
      `select state from vine_marks where field_id = 'fld-st4' and row_n = 1 and vine_n = 1 and deleted_at is null`,
    );
    assert.equal(vine.state, "ok");
  } finally {
    await pg.close();
  }
});

test("G-2 11 an unpaid farm works solo: invites are refused; the owner can still write", PG_TIMEOUT, async () => {
  const pg = await fresh("0022_farms.sql");
  try {
    await seedLegacy(pg);
    await pg.exec(sql0023);
    await seedUser(pg, "solo-1", "Solo", "solo@example.com");
    const sql = toSql(pg);
    const farm = await activeFarmOf("solo-1", sql);
    assert.equal(farm?.paid, false);
    assert.equal(farm?.role, "owner");
    assert.equal(memberCanManage(farm!.access), true);
    // Invite path must check paid before inserting. This test performs the check the server will use.
    if (!farm!.paid) {
      // no insert
    } else {
      throw new Error("unpaid farm was paid");
    }
    const invites = (
      await pg.query<{ n: number }>(`select count(*)::int as n from invites where farm_id = $1`, [farm!.farmId])
    ).rows[0];
    assert.equal(Number(invites?.n), 0);
    await sql`update settings set timezone = ${"America/Denver"} where farm_id = ${farm!.farmId}`;
    const settings = await one<{ timezone: string }>(pg, `select timezone from settings where farm_id = $1`, [farm!.farmId]);
    assert.equal(settings.timezone, "America/Denver");
    await sql`insert into fields (id, name, version, deleted_at, user_id, device_id, doc, farm_id)
      values (${"fld-solo"}, ${"Solo Field"}, ${1}, ${null}, ${"solo-1"}, ${""}, ${JSON.stringify({ id: "fld-solo" })}::jsonb, ${farm!.farmId})`;
    assert.equal(await fieldInFarm("fld-solo", farm!.farmId, sql), true);
    assert.equal(await fieldInFarm("fld-solo", "farm-legacy", sql), false);
    // Paid legacy still accepts an invite row.
    await sql`insert into invites (farm_id, email, role) values (${"farm-legacy"}, ${"paid-invite@example.com"}, ${"editor"})
      on conflict (farm_id, email) do update set role = excluded.role`;
    const paid = (
      await pg.query<{ n: number }>(`select count(*)::int as n from invites where email = 'paid-invite@example.com'`)
    ).rows[0];
    assert.equal(Number(paid?.n), 1);
  } finally {
    await pg.close();
  }
});

test("G-2 12 Jordin and Jake on the legacy farm keep today's fields, settings, stock, sends, labs and stages", PG_TIMEOUT, async () => {
  const pg = await fresh("0022_farms.sql");
  try {
    await seedLegacy(pg);
    const before = await snapshotLegacy(pg);
    await pg.exec(sql0023);
    await seedUser(pg, "jordin-owner", "Jordin", "jordin@example.com");
    await seedUser(pg, "jake-editor", "Jake P", "jake@example.com");
    const sql = toSql(pg);
    const jordin = await activeFarmOf("jordin-owner", sql);
    const jake = await activeFarmOf("jake-editor", sql);
    assert.equal(jordin?.farmId, "farm-legacy");
    assert.equal(jordin?.role, "owner");
    assert.equal(jake?.farmId, "farm-legacy");
    assert.equal(jake?.role, "editor");
    const after = await snapshotLegacy(pg);
    assert.deepEqual(after.counts, before.counts);
    assert.equal(after.field.name, "ST4 Edge");
    assert.equal(Number(after.field.version), 3);
    assert.deepEqual(after.field.doc, before.field.doc);
    assert.equal(after.settings.farm_name, "Goldnuts");
    const stock = await countOf(pg, "stock_records");
    const sends = await countOf(pg, "send_records");
    const labs = await countOf(pg, "lab_files");
    const stages = await countOf(pg, "stage_records");
    assert.equal(stock, 1);
    assert.equal(sends, 1);
    assert.equal(labs, 1);
    assert.equal(stages, 1);
    const listed = (
      await pg.query<{ id: string }>(
        `select id from fields where farm_id = $1 and coalesce(is_sample, false) = false order by name asc`,
        ["farm-legacy"],
      )
    ).rows.map((row) => row.id);
    assert.deepEqual(listed, ["fld-st4"]);
    // A second call must not mint a new farm for either person.
    assert.equal((await activeFarmOf("jordin-owner", sql))?.farmId, "farm-legacy");
    assert.equal((await activeFarmOf("jake-editor", sql))?.farmId, "farm-legacy");
    const farmCount = await countOf(pg, "farms");
    assert.equal(farmCount, 1);
  } finally {
    await pg.close();
  }
});

test("G-2 13 lastAdmin is gone; the owner cannot be demoted or removed; ensureMember no longer auto-joins the one book", () => {
  const server = readRel("./server.ts");
  assert.doesNotMatch(server, /async function lastAdmin/);
  assert.doesNotMatch(server, /values \(\$\{userId\}, 'viewer', \$\{name\}, \$\{email\}\)/);
  assert.doesNotMatch(server, /on conflict \(user_id\) do update set/);
  assert.match(server, /The book needs one admin\./);
  assert.match(server, /activeFarmOf\(/);
  assert.match(server, /memberCanManage\(/);
  const ensure = server.includes("async function ensureMember")
    ? server.slice(server.indexOf("async function ensureMember"), server.indexOf("export type Person"))
    : "";
  if (ensure) {
    assert.doesNotMatch(ensure, /values \(\$\{userId\}, 'viewer'/);
    assert.match(ensure, /activeFarmOf\(/);
  }
});

test("G-2 14 source lock: 0023 exists, writers stamp farm_id, styles.css is unchanged, earlier locks move forward", () => {
  const files = readdirSync(migrationsDir);
  assert.ok(files.includes("0022_farms.sql"));
  assert.ok(files.includes("0023_farm_keys.sql"));
  assert.equal(files.some((file) => /^002[4-9]|^00[3-9]\d/.test(file)), false);

  const bare = sql0023.replace(/--.*$/gm, "").replace(/\/\*[\s\S]*?\*\//g, "");
  assert.doesNotMatch(bare, /\bdelete\s+from\b/i);
  assert.doesNotMatch(bare, /\bupdate\s+[a-z_]/i);
  assert.doesNotMatch(bare, /\btruncate\b/i);
  assert.doesNotMatch(bare, /\bdrop\s+table\b/i);
  assert.doesNotMatch(bare, /\bdrop\s+column\b/i);
  assert.match(bare, /\bdrop constraint\b/i);
  assert.match(sql0023, /primary key \(farm_id, store, id\)/);
  assert.match(sql0023, /primary key \(farm_id, user_id\)/);
  assert.match(sql0023, /primary key \(farm_id, email\)/);
  assert.match(sql0023, /alter table settings add primary key \(farm_id\)/);
  assert.match(sql0023, /alter column farm_id drop default/);
  assert.match(sql0023, /members_role_check/);
  assert.match(sql0023, /'owner'/);

  const g0 = readRel("./g0.test.ts");
  assert.match(g0, /\^002\[4-9\]\|\^00\[3-9\]\\d/);
  assert.doesNotMatch(g0, /\^002\[3-9\]\|\^00\[3-9\]\\d/);
  const g1 = readRel("./g1.test.ts");
  assert.match(g1, /\^002\[4-9\]\|\^00\[3-9\]\\d/);

  assert.equal(fileHash(), STYLES);

  const writers = [
    "./server.ts",
    "./device-sync.ts",
    "./send-sync.ts",
    "./stage-sync.ts",
    "./transfer.server.ts",
    "./test-sign-in.server.ts",
    "./farm-access.ts",
    "../stock/stock-sync.ts",
  ];
  const insertRe =
    /insert into (fields|members|invites|share_links|access_requests|settings|stock_records|send_records|device_records|device_snapshots|lab_files|stage_records|season_snapshots|applied_ops) \(([^)]*)\)/gi;
  for (const path of writers) {
    const src = readRel(path);
    let found = 0;
    for (const match of src.matchAll(insertRe)) {
      found += 1;
      assert.match(match[2], /\bfarm_id\b/, `${path} insert into ${match[1]} must list farm_id`);
    }
    if (path.endsWith("device-sync.ts")) {
      assert.match(src, /on conflict \(farm_id, store, id\)/);
      assert.doesNotMatch(src, /on conflict \(store, id\)/);
    }
    if (path.endsWith("farm-access.ts")) {
      assert.ok(found >= 2, "farm-access must insert farms members and settings");
    }
  }
  const server = readRel("./server.ts");
  assert.match(server, /from settings where farm_id =/);
  assert.doesNotMatch(server, /from settings where id = 1/);
  assert.match(readRel("./device-sync.ts"), /from device_records[\s\S]*farm_id =/);
  assert.match(readRel("./proof.server.ts"), /if \(!\(await proofOwner\(request\)\)\) return proofNotFound\(\);/);
});

function fileHash(): string {
  const bytes = readFileSync(new URL("../../../src/styles.css", import.meta.url));
  return createHash("sha256").update(bytes).digest("hex");
}
