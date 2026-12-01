import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { blankField } from "./doc.ts";
import { replay } from "./ops.ts";
import { nameMatches, resetCandidates, resetCountLine, resetDeleteOps, resetToast, restoreOps } from "./reset-farm.ts";
import { cleanFarmName } from "./farm-name.ts";

function read(path: string): string {
  return readFileSync(new URL(path, import.meta.url), "utf8");
}

function fn(src: string, name: string): string {
  const start = src.indexOf(`function ${name}(`);
  assert.ok(start >= 0, name);
  const next = src.indexOf("\nfunction ", start + 1);
  return src.slice(start, next === -1 ? src.length : next);
}

function field(id: string, name: string, extra?: { property?: string; deletedAt?: string | null; purgedAt?: string | null }) {
  const doc = blankField({
    id,
    name,
    rows: 2,
    vinesPerRow: 3,
    vineFt: 6,
    rowFt: 8,
    headlandFt: 12,
    lat: null,
    lon: null,
    weatherZip: null,
    property: extra?.property,
    now: "2026-11-15T12:00:00.000Z",
  });
  doc.version = 4;
  if (extra?.deletedAt) doc.deletedAt = extra.deletedAt;
  if (extra?.purgedAt) doc.purgedAt = extra.purgedAt;
  return doc;
}

test("only the owner sees Reset, and a blank farm name is saved first", () => {
  const focus = read("../../components/field/focus.tsx");
  const settings = fn(focus, "SettingsPage");
  const sheet = read("../../components/field/reset-farm.tsx");
  const app = read("../../components/field/field-app.tsx");
  assert.match(settings, /canResetFarm\(\{ owner: props\.owner, admin: props\.admin \}\) \? jsx\(ResetFarm/);
  assert.doesNotMatch(settings, /props\.admin \? jsx\(ResetFarm|props\.editor \? jsx\(ResetFarm/);
  assert.match(app, /owner=\{book\.owner\}/);
  assert.match(sheet, /if \(live\.length === 0\) return null/);
  assert.match(sheet, /Name your farm/);
  assert.match(sheet, /cleanFarmName\(draft\)/);
  assert.match(sheet, /onSettings\(\{ \.\.\.settings, farmName \}\)/);
  assert.equal(cleanFarmName("  Cedar Hill  "), "Cedar Hill");
  assert.equal(cleanFarmName(`  ${"a".repeat(80)}  `).length, 60);
  assert.equal(nameMatches("  cedar hill ", "Cedar Hill"), true);
  assert.equal(nameMatches("Cedar", "Cedar Hill"), false);
  assert.equal(nameMatches("Cedar Hill", ""), false);
});

test("Reset waits for a backup and a matching name, then deletes only live fields", () => {
  const sheet = read("../../components/field/reset-farm.tsx");
  const backup = read("../../components/backup/BackupControls.tsx");
  const app = read("../../components/field/field-app.tsx");
  const book = read("../../components/field/use-book.ts");
  assert.match(sheet, /if \(!open\) return;\s*saveBackup\(\)/);
  assert.match(sheet, /downloadFarmBackup\(onBackup \? onBackup\(\) : \{\}\)/);
  assert.match(backup, /farm-backup-\$\{new Date\(\)\.toISOString\(\)\.slice\(0, 10\)\}\.json/);
  assert.match(sheet, /Backup failed\. Tap to try again\./);
  assert.match(sheet, /Backup saved/);
  assert.match(sheet, /disabled=\{!ready\}/);
  assert.match(sheet, /nameMatches\(typed, farmName\)/);
  assert.match(sheet, /resetDeleteOps\(/);
  assert.doesNotMatch(sheet, /field\.purge|setStock|setMembers|setOps\(\[\]\)/);
  assert.match(app, /type: "field\.restore"/);
  assert.match(app, /resetToast\(ids\.length\)/);
  assert.match(book, /applyLocal/);

  const live = field("a", "Block A");
  const other = field("b", "Block B");
  live.states[0] = "live";
  live.labor = [{ id: "hours", date: "2026-11-01", task: "Pruning", crew: 1, workers: "Ana", hours: 3.5, category: "canopy" }];
  live.fertilizers = [{ id: "send", date: "2026-11-02", product: "Compost", lbNPerAcre: 0, varietalId: "", note: "soil" }];
  live.sprays = [{ id: "spray", date: "2026-11-03", time: "06:00", product: "Sulfur", target: "Mildew", phiDays: 0, reiHours: 12, varietalId: "", note: "" }];
  live.water = { ...live.water, rainIn: 1.25 };
  const sample = field("sample-block", "Sample block", { property: "Sample data" });
  const trashed = field("old", "Old", { deletedAt: "2026-11-01T00:00:00.000Z" });
  const purged = field("gone", "Gone", { deletedAt: "2026-11-01T00:00:00.000Z", purgedAt: "2026-11-02T00:00:00.000Z" });
  const fields = [live, other, sample, trashed, purged];
  const queue = [{ id: "queued-paint", fieldId: "a", type: "paint" as const }];
  const ops = resetDeleteOps(fields, (id) => `del-${id}`);
  assert.deepEqual(ops.map((op) => op.fieldId), ["a", "b"]);
  assert.deepEqual(ops.map((op) => op.type), ["field.delete", "field.delete"]);
  assert.deepEqual(ops.map((op) => op.baseVersion), [4, 4]);
  const nextQueue = [...queue, ...ops];
  assert.equal(nextQueue[0]?.id, "queued-paint");
  assert.equal(resetCountLine(2), "2 fields go to Trash. Stock and people stay.");
  assert.equal(resetToast(2), "2 fields moved to Trash");

  const deletedA = replay(live, [ops[0]!]).doc;
  const deletedB = replay(other, [ops[1]!]).doc;
  assert.ok(deletedA?.deletedAt);
  assert.equal(deletedA?.purgedAt ?? null, null);
  assert.ok(deletedB?.deletedAt);
  assert.equal(deletedA?.states[0], "live");
  assert.equal(deletedA?.labor[0]?.hours, 3.5);
  assert.equal(deletedA?.fertilizers[0]?.product, "Compost");
  assert.equal(deletedA?.sprays[0]?.product, "Sulfur");
  assert.equal(deletedA?.water.rainIn, 1.25);
  const trash = [deletedA, deletedB].filter((doc) => doc && doc.deletedAt && !doc.purgedAt);
  assert.deepEqual(trash.map((doc) => doc!.id), ["a", "b"]);

  const back = restoreOps([deletedA!, deletedB!], ["a"]);
  assert.deepEqual(back.map((op) => op.type), ["field.restore"]);
  assert.deepEqual(back.map((op) => op.fieldId), ["a"]);
  const restored = replay(deletedA, back).doc;
  assert.equal(restored?.deletedAt, null);
  assert.equal(restored?.states[0], "live");
  assert.equal(restored?.labor[0]?.task, "Pruning");
  assert.equal(restored?.fertilizers[0]?.note, "soil");
  assert.equal(restored?.sprays[0]?.target, "Mildew");
  assert.equal(restored?.water.rainIn, 1.25);
  assert.equal(resetCandidates([sample, trashed, purged]).length, 0);
});
