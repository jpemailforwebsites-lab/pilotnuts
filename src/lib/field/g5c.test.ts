import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import test from "node:test";
import type { PGlite as PGliteType } from "@electric-sql/pglite";
import type { Sql } from "@/lib/db";
import { handleMasterFarms, handleSetFarmPaid, farmSubLine, paidOffLine } from "../master/handler.ts";
import { loadMasterFarms, flipFarmPaid } from "../master/farms.ts";
import { PAID_LOCK_LINE, tabLocked } from "./paid-gate.ts";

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

async function seedMini(pg: PGliteType): Promise<void> {
  await pg.query("insert into members (user_id, role, display_name, email, created_at) values ('jordin-owner', 'admin', 'Jordin', 'jordin@example.com', '2024-01-01T00:00:00Z'), ('jake-editor', 'editor', 'Jake P', 'jake@example.com', '2024-06-01T00:00:00Z'), ('removed-admin', 'admin', 'Gone', 'gone@example.com', '2023-01-01T00:00:00Z')");
  await pg.query("update members set removed_at = '2026-01-01T00:00:00Z' where user_id = 'removed-admin'");
  await pg.query("update farms set owner_user_id = 'jordin-owner' where id = 'farm-legacy' and owner_user_id is null");
}

test("G-5c 1 handleMasterFarms", async () => {
  let calls = 0;
  const loadFarms = async () => {
    calls += 1;
    return [{ id: "farm-a", name: "A", paid: true, ownerName: "O", fields: 1, people: 1 }];
  };
  assert.deepEqual(await handleMasterFarms({ userId: null, userEmail: null, loadFarms }), { status: 404 });
  assert.deepEqual(await handleMasterFarms({ userId: "u-a", userEmail: "other@example.com", loadFarms }), { status: 404 });
  assert.deepEqual(await handleMasterFarms({ userId: "u-owner", userEmail: null, loadFarms }), { status: 404 });
  assert.equal(calls, 0);
  const result = await handleMasterFarms({ userId: "u-owner", userEmail: "  jpemailforwebsites@gmail.com  ", loadFarms });
  assert.deepEqual(result, { status: 200, farms: [{ id: "farm-a", name: "A", paid: true, ownerName: "O", fields: 1, people: 1 }] });
  assert.equal(calls, 1);
});

test("G-5c 2 handleSetFarmPaid", async () => {
  let calls = 0;
  const flip = async (farmId: string, paid: boolean, userId: string) => {
    calls += 1;
    return { ok: true as const, farmId, paid, changed: true };
  };
  assert.deepEqual(await handleSetFarmPaid({ userId: null, userEmail: null, farmId: "farm-b", paid: false, flip }), { status: 404 });
  assert.deepEqual(await handleSetFarmPaid({ userId: "u-a", userEmail: "other@example.com", farmId: "farm-b", paid: false, flip }), { status: 404 });
  assert.deepEqual(await handleSetFarmPaid({ userId: "u-owner", userEmail: null, farmId: "farm-b", paid: false, flip }), { status: 404 });
  assert.equal(calls, 0);
  assert.deepEqual(await handleSetFarmPaid({ userId: "u-owner", userEmail: "jpemailforwebsites@gmail.com", farmId: "  ", paid: false, flip }), { status: 200, result: { ok: false, reason: "Bad request." } });
  assert.deepEqual(await handleSetFarmPaid({ userId: "u-owner", userEmail: "jpemailforwebsites@gmail.com", farmId: "farm-b", paid: "yes", flip }), { status: 200, result: { ok: false, reason: "Bad request." } });
  assert.equal(calls, 0);
  const result = await handleSetFarmPaid({ userId: "u-owner", userEmail: "jpemailforwebsites@gmail.com", farmId: " farm-b ", paid: false, flip });
  assert.deepEqual(result, { status: 200, result: { ok: true, farmId: "farm-b", paid: false, changed: true } });
  assert.equal(calls, 1);
});

test("G-5c 3 farmSubLine and paidOffLine", () => {
  assert.equal(farmSubLine({ ownerName: "Jake P", fields: 10, people: 1 }), "Jake P · 10 fields · 1 person");
  assert.equal(farmSubLine({ ownerName: " ", fields: 1, people: 2 }), "1 field · 2 people");
  assert.equal(paidOffLine("Goldnuts"), "Turn off Paid for Goldnuts? Invites, Apply and Plan stop until it's back on.");
  assert.equal(paidOffLine(""), "Turn off Paid for this farm? Invites, Apply and Plan stop until it's back on.");
});

test("G-5c 4 loadMasterFarms and flipFarmPaid", PG_TIMEOUT, async () => {
  const pg = await fresh("0022_farms.sql");
  try {
    await seedMini(pg);
    await pg.exec(readMigration("0023_farm_keys.sql"));
    await seedUser(pg, "jordin-owner", "Jordin", "jordin@example.com");
    await seedUser(pg, "jake-editor", "Jake P", "jake@example.com");
    await pg.query("update farms set name = 'Goldnuts' where id = 'farm-legacy'");
    await pg.query("insert into farms (id, name, owner_user_id, paid, created_at) values ('farm-b', 'Test Farm B', 'jake-editor', false, '2030-01-01T00:00:00Z')");
    await pg.query("insert into members (farm_id, user_id, role, display_name, email) values ('farm-b', 'jake-editor', 'owner', 'Jake P', 'jake@example.com')");
    await pg.query("insert into fields (id, name, version, deleted_at, user_id, device_id, doc, farm_id) values ('f1', 'Live1', 1, null, 'u', 'd', '{}'::jsonb, 'farm-legacy')");
    await pg.query("insert into fields (id, name, version, deleted_at, user_id, device_id, doc, farm_id) values ('f2', 'Live2', 1, null, 'u', 'd', '{}'::jsonb, 'farm-legacy')");
    await pg.query("insert into fields (id, name, version, deleted_at, user_id, device_id, doc, farm_id) values ('f3', 'Dead', 1, '2026-01-01T00:00:00Z', 'u', 'd', '{}'::jsonb, 'farm-legacy')");
    const sql = toSql(pg);
    assert.deepEqual(await loadMasterFarms(sql), [
      { id: "farm-legacy", name: "Goldnuts", paid: true, ownerName: "Jordin", fields: 2, people: 2 },
      { id: "farm-b", name: "Test Farm B", paid: false, ownerName: "Jake P", fields: 0, people: 1 },
    ]);
    assert.deepEqual(await flipFarmPaid(sql, "farm-legacy", false, "u-owner"), { ok: true, farmId: "farm-legacy", paid: false, changed: true });
    const paid = await pg.query<{ paid: boolean }>("select paid from farms where id = 'farm-legacy'");
    assert.equal(paid.rows[0].paid, false);
    const audit1 = await pg.query<{ user_id: string; action: string; path: string; detail: unknown }>("select user_id, action, path, detail from owner_audit");
    assert.equal(audit1.rows.length, 1);
    assert.equal(audit1.rows[0].user_id, "u-owner");
    assert.equal(audit1.rows[0].action, "paid");
    assert.equal(audit1.rows[0].path, "/master");
    assert.deepEqual(audit1.rows[0].detail, { farmId: "farm-legacy", name: "Goldnuts", paid: false });
    assert.deepEqual(await flipFarmPaid(sql, "farm-legacy", false, "u-owner"), { ok: true, farmId: "farm-legacy", paid: false, changed: false });
    const audit2 = await pg.query<{ n: number }>("select count(*)::int as n from owner_audit");
    assert.equal(audit2.rows[0].n, 1);
    assert.deepEqual(await flipFarmPaid(sql, "farm-legacy", true, "u-owner"), { ok: true, farmId: "farm-legacy", paid: true, changed: true });
    const audit3 = await pg.query<{ n: number }>("select count(*)::int as n from owner_audit");
    assert.equal(audit3.rows[0].n, 2);
    assert.deepEqual(await flipFarmPaid(sql, "farm-nope", true, "u-owner"), { ok: false, reason: "No such farm." });
    const audit4 = await pg.query<{ n: number }>("select count(*)::int as n from owner_audit");
    assert.equal(audit4.rows[0].n, 2);
  } finally {
    await pg.close();
  }
});

test("G-5c 5 tabLocked", () => {
  assert.equal(tabLocked("apply", false), true);
  assert.equal(tabLocked("soil", false), true);
  assert.equal(tabLocked("home", false), false);
  assert.equal(tabLocked("data", false), false);
  assert.equal(tabLocked("apply", true), false);
  assert.equal(tabLocked("soil", null), false);
  assert.equal(tabLocked("apply", undefined), false);
  assert.equal(PAID_LOCK_LINE, "Apply and Plan open once your farm is upgraded.");
});

test("G-5c 6 Wiring", () => {
  const fieldApp = readRel("../../components/field/field-app.tsx");
  assert.ok(fieldApp.includes("const farmPaid = book.farm ? book.farm.paid : null;"));
  assert.ok(fieldApp.includes("sneak={!insightUnlocked}"));
  assert.ok(!fieldApp.includes("setTabLock"));
  assert.ok(!fieldApp.includes("{PAID_LOCK_LINE}"));
  assert.ok(!fieldApp.includes("Apply and Plan open once your farm is upgraded."));
  assert.ok(fieldApp.includes("setTab(\"home\")"));
  assert.ok(fieldApp.includes("farmPaid={book.farm ? book.farm.paid : null}"));
  const masterPage = readRel("../../components/master/MasterPage.tsx");
  assert.ok(masterPage.includes("Paid farms"));
  assert.ok(masterPage.includes("paidOffLine("));
  assert.ok(masterPage.includes("farmSubLine("));
  assert.ok(masterPage.includes("setFarmPaid("));
  assert.ok(masterPage.includes("role=\"switch\""));
  assert.ok(masterPage.includes(">Turn off<"));
  assert.ok(masterPage.includes(">Cancel<"));
  assert.ok(!masterPage.includes("Read-only · synced accounts"));
  const route = readRel("../../routes/master.tsx");
  const totalsPos = route.indexOf("getMasterTotals()");
  const farmsPos = route.indexOf("getMasterFarms()");
  assert.ok(totalsPos >= 0 && farmsPos > totalsPos);
  const farmsTs = readRel("../master/farms.ts");
  assert.ok(farmsTs.includes("update farms set paid = $1"));
  assert.ok(farmsTs.includes("insert into owner_audit"));
  const tick = String.fromCharCode(96);
  for (const path of ["../master/farms.ts", "./paid-gate.ts", "../../components/master/MasterPage.tsx", "../../routes/master.tsx", "./g5c.test.ts"]) {
    assert.ok(!readRel(path).includes(tick));
  }
});

test("G-5c 7 Locks", () => {
  const css = readFileSync(new URL("../../styles.css", import.meta.url));
  assert.equal(createHash("sha256").update(css).digest("hex"), "f86d2cc24ac9505221439abd662b1d1779fff7b2dfe05ca9a6237ae92e623d99");
  const names = readdirSync(migrationsDir).filter((name) => /^\d{4}_.+\.sql$/.test(name)).sort();
  assert.equal(names[names.length - 1], "0023_farm_keys.sql");
  const focus = readRel("../../components/field/focus.tsx");
  assert.equal((focus.match(/<MasterEntry/g) ?? []).length, 1);
  const menu = readRel("../../account-menu.css");
  assert.ok(menu.includes(".tabs .tab.is-locked"));
  function walk(dir: string, out: string[] = []): string[] {
    for (const name of readdirSync(dir)) {
      const path = join(dir, name);
      if (statSync(path).isDirectory()) walk(path, out);
      else out.push(path);
    }
    return out;
  }
  const fieldDir = new URL("../../components/field/", import.meta.url).pathname;
  for (const path of walk(fieldDir)) {
    const text = readFileSync(path, "utf8");
    assert.ok(!/\bmp-[a-z]/.test(text), relative(fieldDir, path));
  }
});
