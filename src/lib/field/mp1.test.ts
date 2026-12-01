import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { isMasterOwner } from "../master/gate.ts";
import { handleMasterAccess, handleMasterRequest, showMasterEntry, type OwnerAuditRow } from "../master/handler.ts";
import { computeMasterTotals, type TotalsInput } from "../master/totals.ts";

const NOW = "2026-11-18T12:00:00.000Z";
const DAY = 24 * 60 * 60 * 1000;
const ago = (ms: number) => new Date(Date.parse(NOW) - ms).toISOString();
const SRC = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const ROOT = join(SRC, "..");
const ENV_NAME = ["MASTER", "OWNER", "USER", "ID"].join("_");
const ROUTE_LITERAL = new RegExp(["[\"'`]", "/mas", "ter", "[\"'`?#]"].join(""));
const LABEL = new RegExp([">\\s*Mas", "ter\\s*<"].join(""));

function fixtures(): TotalsInput {
  const send = (id: string, fieldId: string, date: string, deleted = false) => ({ id, fieldId, deleted, entry: { date } });
  return {
    accounts: 3,
    fields: [
      {
        id: "f1",
        lat: 34,
        deleted: false,
        sample: false,
        doc: {
          runs: [
            { id: "r1", date: "2026-07-01", status: "ran" },
            { id: "r2", date: "2026-08-15", status: "ran" },
            { id: "r3", date: "2026-08-16", status: "skipped" },
          ],
          labor: [{ id: "l1", date: "2026-09-01" }],
          harvests: [{ id: "h1", date: "2026-10-01" }],
          scouts: [{ id: "s1", date: "2026-07-20" }],
        },
      },
      {
        id: "f2",
        lat: 34,
        deleted: false,
        sample: false,
        doc: {
          labor: [{ id: "l2", date: "2026-11-17" }],
          scouts: [{ id: "s2", date: "2026-11-01", season: 2026 }],
        },
      },
      { id: "f3", lat: 34, deleted: true, sample: false, doc: {} },
    ],
    sends: [
      send("se1", "f1", "2026-07-01"),
      send("se2", "f1", "2026-09-10"),
      send("se3", "f2", "2026-11-17"),
      send("se4", "f2", "2026-10-01", true),
      send("se5", "f1", "2025-06-01"),
    ],
    stages: [{ id: "stg:f1:2026:field:budbreak", fieldId: "f1", deleted: false, season: 2026 }],
    stock: [
      { id: "m1", kind: "movement", deleted: false, date: "2026-07-02" },
      { id: "m2", kind: "movement", deleted: false, date: "2026-11-17" },
      { id: "lot1", kind: "lot", deleted: false, date: "2026-07-02" },
      { id: "b1", kind: "bottle", deleted: false, date: null },
    ],
    device: [
      { store: "lab-report", id: "lab1", fieldId: "f1", deleted: false, body: { id: "lab1", date: "2026-08-01" } },
      { store: "lab-report", id: "lab2", fieldId: "f2", deleted: false, body: { id: "lab2", date: "2026-09-01" } },
      { store: "lab-report", id: "lab2", fieldId: "f2", deleted: false, body: { id: "lab2", date: "2026-09-01" } },
      { store: "jar", id: "jar1", fieldId: "f1", deleted: false, body: { id: "jar1", date: "2026-08-01" } },
    ],
    writes: [
      { userId: "u-a", at: ago(29 * DAY) },
      { userId: "u-b", at: ago(31 * DAY) },
      { userId: "u-owner", at: ago(DAY) },
    ],
  };
}

const OWNER = "jpemailforwebsites@gmail.com";

function fakeRequest(userId: string | null, userEmail: string | null) {
  const audits: OwnerAuditRow[] = [];
  let loads = 0;
  const req = {
    userId,
    userEmail,
    now: NOW,
    loadInput: async () => {
      loads += 1;
      return fixtures();
    },
    insertAudit: async (row: OwnerAuditRow) => {
      audits.push(row);
    },
  };
  return { req, audits, loads: () => loads };
}

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) walk(path, out);
    else if (/\.(ts|tsx|css|sql|mjs|js)$/.test(name) && !/\.test\.ts$/.test(name)) out.push(path);
  }
  return out;
}
const rel = (path: string) => relative(SRC, path).split(sep).join("/");
const read = (path: string) => readFileSync(path, "utf8");

test("MP-1 1 Gate fails closed", () => {
  assert.equal(isMasterOwner(null), false);
  assert.equal(isMasterOwner(undefined), false);
  assert.equal(isMasterOwner(""), false);
  assert.equal(isMasterOwner("   "), false);
  assert.equal(isMasterOwner("other@example.com"), false);
  assert.equal(isMasterOwner("jake@example.com"), false);
  assert.equal(isMasterOwner(OWNER), true);
  assert.equal(isMasterOwner("JPemailforwebsites@gmail.com"), true);
  assert.equal(isMasterOwner("  jpemailforwebsites@gmail.com  "), true);
});

test("MP-1 2 Non-owner gets 404", async () => {
  for (const [userId, userEmail] of [[null, null], ["u-a", "other@example.com"], ["u-owner", "wrong@example.com"], ["u-owner", null]] as const) {
    const fake = fakeRequest(userId, userEmail);
    const result = await handleMasterRequest(fake.req);
    assert.deepEqual(result, { status: 404 });
    assert.equal("totals" in result, false);
    assert.equal(fake.loads(), 0);
    assert.equal(fake.audits.length, 0);
  }
});

test("MP-1 3 Owner gets 200", async () => {
  const fake = fakeRequest("u-owner", `  ${OWNER}  `);
  const result = await handleMasterRequest(fake.req);
  assert.equal(result.status, 200);
  assert.ok(result.status === 200 && result.totals.accounts === 3);
  assert.equal(fake.loads(), 1);
});

test("MP-1 4 Counts match fixtures", () => {
  assert.deepEqual(computeMasterTotals(fixtures(), NOW), {
    accounts: 3,
    active30: 2,
    fields: 2,
    season: 2026,
    recordsThisSeason: 15,
    byType: { applies: 3, water: 2, labor: 2, stages: 1, labs: 2, harvest: 1, scouts: 2, stock: 2 },
    lastSync: ago(DAY),
  });
  const sample = fixtures();
  sample.fields = [...sample.fields, { id: "fs", lat: 34, deleted: false, sample: true, doc: { labor: [{ id: "ls", date: "2026-09-01" }] } }];
  sample.sends = [...sample.sends, { id: "se6", fieldId: "fs", deleted: false, entry: { date: "2026-09-01" } }];
  const withSample = computeMasterTotals(sample, NOW);
  assert.equal(withSample.fields, 2);
  assert.equal(withSample.recordsThisSeason, 15);
});

test("MP-1 5 Active 30 boundary", () => {
  const at = (ms: number) => ({ ...fixtures(), writes: [{ userId: "u-a", at: ago(ms) }] });
  assert.equal(computeMasterTotals(at(30 * DAY), NOW).active30, 1);
  assert.equal(computeMasterTotals(at(30 * DAY + 1), NOW).active30, 0);
});

test("MP-1 6 Audit row written", async () => {
  const fake = fakeRequest("u-owner", OWNER);
  await handleMasterRequest(fake.req);
  assert.deepEqual(fake.audits, [{ userId: "u-owner", action: "view", path: "/master", detail: { season: 2026 } }]);
  const failing = fakeRequest("u-owner", OWNER);
  failing.req.insertAudit = async () => {
    throw new Error("insert failed");
  };
  await assert.rejects(handleMasterRequest(failing.req));
  for (const [userId, userEmail] of [[null, null], ["u-a", "other@example.com"], ["u-owner", null]] as const) {
    const denied = fakeRequest(userId, userEmail);
    await handleMasterRequest(denied.req);
    assert.equal(denied.audits.length, 0);
  }
});

test("MP-1 7 Audit is append-only; Master writes only farms.paid (source check)", () => {
  const files = [...walk(SRC), ...walk(join(ROOT, "migrations"))];
  const migration = files.filter((path) => read(path).includes("create table if not exists owner_audit"));
  assert.equal(migration.length, 1);
  const sql = read(migration[0]!);
  assert.ok(/before update or delete on owner_audit/i.test(sql));
  assert.ok(/before truncate on owner_audit/i.test(sql));
  for (const path of files) {
    const text = read(path);
    assert.ok(!/\bupdate\s+owner_audit\b/i.test(text), rel(path));
    assert.ok(!/\bdelete\s+from\s+owner_audit\b/i.test(text), rel(path));
    assert.ok(!/\btruncate\s+(table\s+)?owner_audit\b/i.test(text), rel(path));
  }
  const master = files.filter((path) => rel(path).startsWith("lib/master/"));
  assert.ok(master.length > 0);
  let inserts = 0;
  let updates = 0;
  for (const path of master) {
    const text = read(path);
    inserts += (text.match(/\binsert\s+into\s+owner_audit\b/gi) ?? []).length;
    assert.equal((text.match(/\binsert\s+into\b/gi) ?? []).length, (text.match(/\binsert\s+into\s+owner_audit\b/gi) ?? []).length, rel(path));
    const sets = text.match(/\bupdate\s+\w+\s+set\b/gi) ?? [];
    for (const hit of sets) assert.ok(/^update\s+farms\s+set$/i.test(hit), rel(path));
    updates += sets.length;
    assert.ok(!/\bdelete\s+from\b/i.test(text), rel(path));
  }
  assert.equal(inserts, 2);
  assert.equal(updates, 1);
});

test("MP-1 8 Owner email is not an env var and stays out of components", () => {
  for (const path of walk(SRC)) {
    const text = read(path);
    const name = rel(path);
    assert.ok(!text.includes("VITE_" + "MASTER"), name);
    assert.ok(!text.includes(ENV_NAME), name);
    if (name.startsWith("components/") || name.startsWith("routes/")) {
      assert.ok(!text.includes(OWNER), name);
      assert.ok(!text.includes("process" + ".env"), name);
    }
  }
  assert.match(read(join(SRC, "lib", "master", "gate.ts")), /jpemailforwebsites@gmail.com/);
});

test("MP-1 9 Field app untouched (source check)", () => {
  const css = readFileSync(join(SRC, "styles.css"));
  assert.equal(createHash("sha256").update(css).digest("hex"), "f86d2cc24ac9505221439abd662b1d1779fff7b2dfe05ca9a6237ae92e623d99");
  for (const path of walk(SRC)) {
    const name = rel(path);
    if (!name.startsWith("components/field/") && !(name.startsWith("routes/") && name !== "routes/master.tsx")) continue;
    const text = read(path);
    assert.ok(!ROUTE_LITERAL.test(text), name);
    assert.ok(!/\bmp-[a-z]/.test(text), name);
  }
  const masterCss = read(join(SRC, "components", "master", "master.css"));
  const selectors = masterCss.replace(/@media[^{]*\{/g, "").match(/(^|\})\s*([^{}@]+)\{/g) ?? [];
  assert.ok(selectors.length > 0);
  for (const raw of selectors) {
    for (const part of raw.replace(/^\}/, "").replace(/\{$/, "").split(",")) assert.ok(part.trim().startsWith(".mp-"), part);
  }
  const importers = walk(SRC).filter((path) => /master\.css["']/.test(read(path))).map(rel);
  assert.deepEqual(importers, ["components/master/MasterPage.tsx"]);
});

test("MP-1 10 Entry flag comes from the server and is false for everyone but the owner", () => {
  assert.deepEqual(handleMasterAccess({ userEmail: null }), { master: false });
  assert.deepEqual(handleMasterAccess({ userEmail: "other@example.com" }), { master: false });
  assert.deepEqual(handleMasterAccess({ userEmail: "" }), { master: false });
  assert.deepEqual(handleMasterAccess({ userEmail: "jake@example.com" }), { master: false });
  assert.deepEqual(handleMasterAccess({ userEmail: `  ${OWNER}  ` }), { master: true });
});

test("MP-1 11 No entry point or master strings for signed-out users and non-owners (source check)", () => {
  const entry = read(join(SRC, "components", "master", "MasterEntry.tsx"));
  assert.ok(/useState\(false\)/.test(entry));
  assert.ok(entry.includes("masterAccess("));
  assert.ok(entry.includes("showMasterEntry("));
  assert.ok(/if \(!show\) return null;/.test(entry));
  assert.ok(/if \(!userId\) return;/.test(entry));
  assert.ok(/import\(["']\.\/entry-link(\.tsx)?["']\)/.test(entry));
  assert.ok(!/from ["']\.\/entry-link/.test(entry));
  assert.ok(!ROUTE_LITERAL.test(entry));
  assert.ok(!LABEL.test(entry));
  assert.ok(!entry.includes(ENV_NAME) && !entry.includes("process" + ".env"));
  assert.equal(showMasterEntry(undefined), false);
  assert.equal(showMasterEntry(null), false);
  assert.equal(showMasterEntry({}), false);
  assert.equal(showMasterEntry({ master: false }), false);
  assert.equal(showMasterEntry({ master: "true" }), false);
  assert.equal(showMasterEntry({ master: 1 }), false);
  assert.equal(showMasterEntry(handleMasterAccess({ userEmail: "other@example.com" })), false);
  assert.equal(showMasterEntry(handleMasterAccess({ userEmail: null })), false);
  const outside = walk(SRC).filter((path) => !rel(path).startsWith("components/master/") && rel(path) !== "routes/master.tsx" && !rel(path).startsWith("lib/master/"));
  let mounts = 0;
  for (const path of outside) {
    const text = read(path);
    const name = rel(path);
    mounts += (text.match(/<MasterEntry\b/g) ?? []).length;
    assert.ok(!/entry-link|MasterPage|master\.css/.test(text), name);
    if (name.startsWith("components/") || (name.startsWith("routes/") && !name.endsWith("routeTree.gen.ts"))) {
      assert.ok(!ROUTE_LITERAL.test(text), name);
      assert.ok(!LABEL.test(text), name);
    }
  }
  assert.equal(mounts, 1);
});

test("MP-1 12 The owner gets the entry point", () => {
  assert.equal(showMasterEntry(handleMasterAccess({ userEmail: OWNER })), true);
  const link = read(join(SRC, "components", "master", "entry-link.tsx"));
  assert.ok(/href="\/master"/.test(link));
  assert.ok(LABEL.test(link));
  assert.ok(!/from ["']@\/lib\/master|process\.env/.test(link));
});
