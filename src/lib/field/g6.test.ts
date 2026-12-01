import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import test from "node:test";
import type { PGlite as PGliteType } from "@electric-sql/pglite";
import type { Sql } from "@/lib/db";
import { removedFrom } from "./farm-access.ts";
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
test("G-6 1", PG_TIMEOUT, async () => {
  const pg = await fresh("0023_farm_keys.sql");
  const sql = toSql(pg);
  await pg.query("insert into farms (id, name, owner_user_id, paid) values ($1, $2, $3, $4)", ["farm-b", "Test Farm B", "owner", true]);
  await pg.query("insert into members (farm_id, user_id, role, display_name, email, removed_at) values ($1, $2, $3, $4, $5, now())", ["farm-b", "user-removed", "viewer", "Removed", "r@example.com"]);
  await pg.query("insert into members (farm_id, user_id, role, display_name, email) values ($1, $2, $3, $4, $5)", ["farm-b", "user-active", "viewer", "Active", "a@example.com"]);
  const removed = await removedFrom("user-removed", "farm-b", sql);
  assert.deepEqual(removed, { id: "farm-b", name: "Test Farm B" });
  const active = await removedFrom("user-active", "farm-b", sql);
  assert.equal(active, null);
  const unknown = await removedFrom("user-removed", "no-such", sql);
  assert.equal(unknown, null);
  const empty = await removedFrom("user-removed", "", sql);
  assert.equal(empty, null);
});
test("G-6 2", () => {
  const server = readRel("server.ts");
  const book = readRel("../../components/field/use-book.ts");
  const app = readRel("../../components/field/field-app.tsx");
  assert.match(server, /removedFrom/);
  assert.match(server, /const removedFromValue = data\.farmId \? await removedFrom/);
  assert.match(book, /removedFrom/);
  assert.match(book, /setRemovedFrom/);
  assert.match(app, /removedFrom/);
  assert.match(app, /You were removed from /);
  assert.match(app, /pp-sheet removed/);
});
test("G-6 3", () => {
  const server = readRel("server.ts");
  const app = readRel("../../components/field/field-app.tsx");
  assert.equal(server.indexOf("ensureShareLink"), -1);
  assert.equal(server.indexOf("acceptShare"), -1);
  assert.equal(app.indexOf("acceptShare"), -1);
  assert.equal(app.indexOf("shareOnly"), -1);
  assert.equal(app.indexOf("PeopleEditor"), -1);
  assert.equal(app.indexOf("ROLE_LABEL"), -1);
  assert.equal(app.indexOf("inviteMember"), -1);
  assert.equal(app.indexOf("removeAccess"), -1);
  assert.equal(app.indexOf("setMemberRole"), -1);
});
test("G-6 4", () => {
  const focus = readRel("../../components/field/focus.tsx");
  const privacy = readRel("../../routes/privacy.tsx");
  const sentence = "A view-only link lets a signed-in person read the book and nothing else.";
  assert.equal(focus.indexOf(sentence), -1);
  assert.equal(privacy.indexOf(sentence), -1);
});
test("G-6 5", () => {
  const styles = readFileSync(new URL("../../../src/styles.css", import.meta.url), "utf8");
  const hash = createHash("sha256").update(styles).digest("hex");
  assert.equal(hash, "b407f1fc525e5a5fdb6848778707acd2fa6c99be5b2bb4e4266124cfe5686a1c");
  const focus = readRel("../../components/field/focus.tsx");
  assert.equal((focus.match(/<MasterEntry/g) || []).length, 1);
  const files = migrationFilesThrough("0023_farm_keys.sql");
  assert.equal(files[files.length - 1], "0023_farm_keys.sql");
});
test("G-6 6", () => {
  const app = readRel("../../components/field/field-app.tsx");
  assert.match(app, /const farmPaid = book\.farm \? book\.farm\.paid : null;/);
  assert.match(app, /function MorePage/);
});
