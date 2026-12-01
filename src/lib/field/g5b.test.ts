import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import test from "node:test";
import type { PGlite as PGliteType } from "@electric-sql/pglite";
import type { Sql } from "@/lib/db";
import { activeFarmOf, joinInvitedFarms, listActiveFarms } from "./farm-access.ts";
import { JOIN_KEY, JOIN_MAX_AGE_MS, JOIN_MISSING_LINE, clearJoin, joinIdFromSearch, joinStep, readJoin, stashJoin } from "./join-link.ts";

const migrationsDir = new URL("../../../migrations/", import.meta.url);
const readRel = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const readMigration = (name: string) => readFileSync(new URL(name, migrationsDir), "utf8");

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
  await pg.exec("create table if not exists _migrations (\n    name text primary key,\n    applied_at timestamptz not null default now()\n  )");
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

function toSql(pg: PGliteType): Sql {
  const sql = (async <T = Record<string, unknown>>(strings: TemplateStringsArray, ...values: unknown[]): Promise<T[]> => {
    let text = strings[0];
    for (let i = 0; i < values.length; i += 1) text += "$" + (i + 1) + strings[i + 1];
    return (await pg.query<T>(text, values)).rows;
  }) as unknown as Sql;
  sql.query = async <T = Record<string, unknown>>(text: string, params: unknown[] = []) =>
    (await pg.query<T>(text, params)).rows;
  return sql;
}

async function seedUser(pg: PGliteType, id: string, name: string, email: string): Promise<void> {
  await pg.query(
    "insert into \"user\" (id, name, email, \"emailVerified\", \"createdAt\", \"updatedAt\") values ($1, $2, $3, true, now(), now()) on conflict (id) do nothing",
    [id, name, email],
  );
}

function fakeStorage(): Storage {
  const m = new Map<string, string>();
  return {
    get length() { return m.size; },
    clear: () => m.clear(),
    getItem: (k) => m.get(k) ?? null,
    setItem: (k, v) => { m.set(k, String(v)); },
    removeItem: (k) => m.delete(k),
    key: (i) => [...m.keys()][i] ?? null,
  } as Storage;
}

async function seedMini(pg: PGliteType): Promise<void> {
  await pg.query("insert into members (user_id, role, display_name, email, created_at) values ('jordin-owner', 'admin', 'Jordin', 'jordin@example.com', '2024-01-01T00:00:00Z'), ('jake-editor', 'editor', 'Jake P', 'jake@example.com', '2024-06-01T00:00:00Z'), ('removed-admin', 'admin', 'Gone', 'gone@example.com', '2023-01-01T00:00:00Z')");
  await pg.query("update members set removed_at = '2026-01-01T00:00:00Z' where user_id = 'removed-admin'");
  await pg.query("update farms set owner_user_id = 'jordin-owner' where id = 'farm-legacy' and owner_user_id is null");
}

test("G-5b 1 an existing account joins an invited paid farm; the active farm does not change", PG_TIMEOUT, async () => {
  const pg = await fresh("0022_farms.sql");
  try {
    await seedMini(pg);
    await pg.exec(readMigration("0023_farm_keys.sql"));
    await seedUser(pg, "grower-1", "Grower One", "grower@example.com");
    const sql = toSql(pg);
    const own = await activeFarmOf("grower-1", sql);
    assert.ok(own);
    await pg.query("insert into invites (farm_id, email, role) values ($1, $2, $3)", ["farm-legacy", "Grower@Example.com", "editor"]);
    const still = await activeFarmOf("grower-1", sql);
    assert.equal(still?.farmId, own.farmId);
    const invitesBefore = (await pg.query<{ n: number }>("select count(*)::int as n from invites where lower(email) = $1", ["grower@example.com"])).rows[0];
    assert.equal(Number(invitesBefore?.n), 1);
    const joined = await joinInvitedFarms("grower-1", sql);
    assert.equal(joined, 1);
    const afterPref = await activeFarmOf("grower-1", sql, own.farmId);
    assert.equal(afterPref?.farmId, own.farmId);
    const after = await activeFarmOf("grower-1", sql);
    assert.equal(after?.farmId, own.farmId);
    const farms = await listActiveFarms(sql, "grower-1");
    const ids = farms.map((f) => f.farmId).sort();
    assert.deepEqual(ids, [own.farmId, "farm-legacy"].sort());
    const legacy = farms.find((f) => f.farmId === "farm-legacy");
    assert.equal(legacy?.role, "editor");
    const invitesAfter = (await pg.query<{ n: number }>("select count(*)::int as n from invites where lower(email) = $1", ["grower@example.com"])).rows[0];
    assert.equal(Number(invitesAfter?.n), 0);
    const second = await joinInvitedFarms("grower-1", sql);
    assert.equal(second, 0);
  } finally {
    await pg.close();
  }
});

test("G-5b 2 a stored admin invite joins as Editor", PG_TIMEOUT, async () => {
  const pg = await fresh("0022_farms.sql");
  try {
    await seedMini(pg);
    await pg.exec(readMigration("0023_farm_keys.sql"));
    await seedUser(pg, "grower-2", "Grower Two", "grower2@example.com");
    const sql = toSql(pg);
    await activeFarmOf("grower-2", sql);
    await pg.query("insert into invites (farm_id, email, role) values ($1, $2, $3)", ["farm-legacy", "grower2@example.com", "admin"]);
    const joined = await joinInvitedFarms("grower-2", sql);
    assert.equal(joined, 1);
    const member = (await pg.query<{ role: string }>("select role from members where farm_id = $1 and user_id = $2", ["farm-legacy", "grower-2"])).rows[0];
    assert.equal(member?.role, "editor");
    const farms = await listActiveFarms(sql, "grower-2");
    const legacy = farms.find((f) => f.farmId === "farm-legacy");
    assert.equal(legacy?.role, "editor");
  } finally {
    await pg.close();
  }
});

test("G-5b 3 an invite to an unpaid farm stays pending", PG_TIMEOUT, async () => {
  const pg = await fresh("0022_farms.sql");
  try {
    await seedMini(pg);
    await pg.exec(readMigration("0023_farm_keys.sql"));
    await seedUser(pg, "owner-u", "Owner U", "owneru@example.com");
    await seedUser(pg, "grower-3", "Grower Three", "grower3@example.com");
    const sql = toSql(pg);
    const unpaid = await activeFarmOf("owner-u", sql);
    assert.ok(unpaid);
    assert.equal(unpaid.paid, false);
    await activeFarmOf("grower-3", sql);
    await pg.query("insert into invites (farm_id, email, role) values ($1, $2, $3)", [unpaid.farmId, "grower3@example.com", "viewer"]);
    const joined = await joinInvitedFarms("grower-3", sql);
    assert.equal(joined, 0);
    const invites = (await pg.query<{ n: number }>("select count(*)::int as n from invites where lower(email) = $1", ["grower3@example.com"])).rows[0];
    assert.equal(Number(invites?.n), 1);
    const farms = await listActiveFarms(sql, "grower-3");
    assert.equal(farms.length, 1);
  } finally {
    await pg.close();
  }
});

test("G-5b 4 farm-legacy member rows are untouched", PG_TIMEOUT, async () => {
  const pg = await fresh("0022_farms.sql");
  try {
    await seedMini(pg);
    await pg.exec(readMigration("0023_farm_keys.sql"));
    const before = (await pg.query<{ user_id: string; role: string; display_name: string; email: string; removed_at: string | null; created_at: string }>("select user_id, role, display_name, email, removed_at::text as removed_at, created_at::text as created_at from members where farm_id = 'farm-legacy' order by user_id")).rows;
    await seedUser(pg, "grower-4", "Grower Four", "grower4@example.com");
    const sql = toSql(pg);
    await activeFarmOf("grower-4", sql);
    await pg.query("insert into invites (farm_id, email, role) values ($1, $2, $3)", ["farm-legacy", "grower4@example.com", "viewer"]);
    const joined = await joinInvitedFarms("grower-4", sql);
    assert.equal(joined, 1);
    const afterAll = (await pg.query<{ user_id: string; role: string; display_name: string; email: string; removed_at: string | null; created_at: string }>("select user_id, role, display_name, email, removed_at::text as removed_at, created_at::text as created_at from members where farm_id = 'farm-legacy' order by user_id")).rows;
    const after = afterAll.filter((r) => r.user_id !== "grower-4");
    assert.deepEqual(after, before);
    const jordin = afterAll.find((r) => r.user_id === "jordin-owner");
    assert.equal(jordin?.role, "admin");
    const removed = afterAll.find((r) => r.user_id === "removed-admin");
    assert.ok(removed?.removed_at);
    const grower = afterAll.find((r) => r.user_id === "grower-4");
    assert.equal(grower?.role, "viewer");
  } finally {
    await pg.close();
  }
});

test("G-5b 5 join-link helpers", () => {
  const now = 1_800_000_000_000;
  assert.equal(joinIdFromSearch("?join=farm-legacy"), "farm-legacy");
  assert.equal(joinIdFromSearch("join=farm-1b2c-3d"), "farm-1b2c-3d");
  assert.equal(joinIdFromSearch("?join=evil"), "");
  assert.equal(joinIdFromSearch("?join=farm-<x>"), "");
  assert.equal(joinIdFromSearch("?join="), "");
  assert.equal(joinIdFromSearch(""), "");
  const s = fakeStorage();
  assert.equal(stashJoin("?a=1&join=farm-legacy", s, now), "farm-legacy");
  assert.equal(readJoin(s, now), "farm-legacy");
  assert.equal(readJoin(s, now + JOIN_MAX_AGE_MS + 1), "");
  assert.equal(s.getItem(JOIN_KEY), null);
  s.setItem(JOIN_KEY, "not json");
  assert.equal(readJoin(s, now), "");
  s.setItem(JOIN_KEY, JSON.stringify({ id: "farm-legacy", at: now }));
  clearJoin(s);
  assert.equal(s.getItem(JOIN_KEY), null);
  assert.equal(joinStep("farm-a", [{ id: "farm-a" }], "farm-a"), "here");
  assert.equal(joinStep("farm-b", [{ id: "farm-a" }, { id: "farm-b" }], "farm-a"), "switch");
  assert.equal(joinStep("farm-c", [{ id: "farm-a" }], "farm-a"), "missing");
  assert.equal(JOIN_MISSING_LINE, "No invite for this account. Sign in with the email it was sent to.");
});

test("G-5b 6 wiring", () => {
  const server = readRel("../field/server.ts");
  const myRoleSlice = server.slice(server.indexOf("export const myRole"), server.indexOf("export const saveSettings"));
  assert.ok(myRoleSlice.includes("await joinInvitedFarms(context.userId);"));
  assert.ok(myRoleSlice.indexOf("await joinInvitedFarms(context.userId);") < myRoleSlice.indexOf("await activeFarmOf(context.userId, undefined, data.farmId)"));
  const farmAccess = readRel("./farm-access.ts");
  assert.ok(farmAccess.includes('row.role === "editor" || row.role === "admin" ? "editor" : "viewer"'));
  assert.ok(!farmAccess.includes('const role = row.role === "editor" ? "editor" : "viewer";'));
  const fieldApp = readRel("../../components/field/field-app.tsx");
  assert.ok(fieldApp.includes("stashJoin("));
  assert.ok(fieldApp.includes("readJoin("));
  assert.ok(fieldApp.includes("joinStep("));
  assert.ok(fieldApp.includes("book.switchFarm(pending)"));
  assert.ok(fieldApp.includes("setNotice(JOIN_MISSING_LINE)"));
  assert.ok(fieldApp.includes("LIVE_OWNER_KEY"));
  const joinLink = readRel("./join-link.ts");
  const self = readRel("./g5b.test.ts");
  const tick = String.fromCharCode(96);
  assert.ok(!joinLink.includes(tick));
  assert.ok(!self.includes(tick));
});

test("G-5b 7 locks", () => {
  const styles = readFileSync(new URL("../../styles.css", import.meta.url), "utf8");
  const hash = createHash("sha256").update(styles).digest("hex");
  assert.equal(hash, "b407f1fc525e5a5fdb6848778707acd2fa6c99be5b2bb4e4266124cfe5686a1c");
  const files = readdirSync(migrationsDir).filter((name) => /^\d{4}_.+\.sql$/.test(name)).sort();
  assert.equal(files[files.length - 1], "0023_farm_keys.sql");
  const focus = readFileSync(new URL("../../components/field/focus.tsx", import.meta.url), "utf8");
  const matches = focus.split("<MasterEntry").length - 1;
  assert.equal(matches, 1);
});
