import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { activeAfterEdit, deferUntilHydrated, rememberedPick } from "./active-pick.ts";
import { blankField } from "./doc.ts";
import { PRE_GATE_REASON } from "./pre-gate-queue.ts";
import { parseYieldText, formatPlanShown, seasonTable, shouldMigrateYield, withSeasonYield, yieldBoxText } from "./season-plan.ts";
import { syncPill, syncQueueCounts } from "./sync-face.ts";
import { loadWasOvertaken } from "../sync/local.ts";
import { youngCells } from "./vine-age.ts";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");

test("applyLocal leaves the open field alone and does not publish before hydration", () => {
  assert.equal(activeAfterEdit("field-y", "field-x"), "field-y");
  assert.equal(activeAfterEdit("field-y", "field-y"), "field-y");
  assert.equal(activeAfterEdit("", "field-x"), "");
  let snapshot: { activeId: string } | null = null;
  const atStart = snapshot;
  const queued = deferUntilHydrated(false, [], "yield-migrate");
  assert.equal(queued.apply, null);
  assert.deepEqual(queued.queued, ["yield-migrate"]);
  assert.equal(loadWasOvertaken(atStart, snapshot), false);
  snapshot = { activeId: "stress-farm" };
  const ready = deferUntilHydrated(true, queued.queued, "user-edit");
  assert.equal(ready.apply, "user-edit");
  assert.equal(snapshot.activeId, "stress-farm");
  const book = read("../../components/field/use-book.ts");
  const applyLocal = book.slice(book.indexOf("const applyLocal = useCallback"), book.indexOf("const undo = useCallback"));
  assert.equal((applyLocal.match(/setActiveId\(/g) ?? []).length, 0);
  assert.equal((applyLocal.match(/publish\(/g) ?? []).length, 1);
  assert.match(applyLocal, /deferUntilHydrated\(hydratedRef\.current/);
  assert.match(applyLocal, /activeAfterEdit\(/);
  assert.match(applyLocal, /VIEW_ONLY/);
  assert.match(book, /rememberedPick\(\{ slot, base, journal \}\)/);
  assert.match(book, /activePickKeyFor\(accountId, /);
  assert.match(book, /confirmedRole\.current/);
  assert.match(book, /readMigratedYieldIds\(/);
  assert.match(book, /markYieldFieldMigrated\(doc\.id\)/);
  const app = read("../../components/field/field-app.tsx");
  assert.match(app, /if \(!book\.hydrated \|\| !doc\) return;\n\s*const ops = sendImportOps\(doc\)/);
  assert.match(app, /if \(!book\.hydrated \|\| !doc\) return;\n\s*runStageMigration\(/);
  assert.match(app, /if \(!book\.hydrated \|\| !doc\) return;\n\s*for \(const entry of testLogEntries\(/);
  const restores = app.split('type: "field.restore"').slice(1);
  assert.equal(restores.length, 3);
  for (const part of restores) assert.match(part.slice(0, 320), /selectField\(/);
});

test("remembered pick is the account slot, then the base key, then the journal", () => {
  assert.equal(rememberedPick({ slot: "slot", base: "base", journal: "journal" }), "slot");
  assert.equal(rememberedPick({ slot: "", base: "base", journal: "journal" }), "base");
  assert.equal(rememberedPick({ slot: "", base: "", journal: "journal" }), "journal");
  assert.equal(rememberedPick({ slot: null, base: null, journal: "" }), "");
});

test("yield migration runs once and not for a null role", () => {
  assert.equal(shouldMigrateYield({ hydrated: true, role: null, alreadyMarked: false }), false);
  assert.equal(shouldMigrateYield({ hydrated: true, role: "viewer", alreadyMarked: false }), false);
  assert.equal(shouldMigrateYield({ hydrated: false, role: "editor", alreadyMarked: false }), false);
  assert.equal(shouldMigrateYield({ hydrated: true, role: "editor", alreadyMarked: false }), true);
  assert.equal(shouldMigrateYield({ hydrated: true, role: "admin", alreadyMarked: false }), true);
  assert.equal(shouldMigrateYield({ hydrated: true, role: "editor", yieldMigrated: true, alreadyMarked: false }), false);
  assert.equal(shouldMigrateYield({ hydrated: true, role: "editor", alreadyMarked: true }), false);
  assert.equal(shouldMigrateYield({ hydrated: true, role: "editor", deleted: true, alreadyMarked: false }), false);
  const seen = new Set<string>();
  const run = (role: string | null) => {
    if (!shouldMigrateYield({ hydrated: true, role, alreadyMarked: seen.has("f") })) return 0;
    seen.add("f");
    return 1;
  };
  assert.equal(run(null), 0);
  assert.equal(run("editor"), 1);
  assert.equal(run("editor"), 0);
});

test("the sync pill counts only edits that will still send", () => {
  const counts = syncQueueCounts(
    [{ held: false }, { held: true }, {}],
    [{ reason: "The server refused this edit." }, { reason: PRE_GATE_REASON }],
  );
  assert.equal(counts.queued, 2);
  assert.equal(counts.held, 1);
  assert.equal(counts.look, 2);
  const online = { onLine: true, reachable: true, signedIn: true, acked: true, queued: 0, look: 0 };
  const rejectedOnly = syncPill({ ...online, look: 2 });
  assert.equal(rejectedOnly.short, "Needs a look (2)");
  assert.equal(rejectedOnly.status, "Needs a look (2)");
  assert.equal(rejectedOnly.openPending, true);
  assert.notEqual(rejectedOnly.short, "Syncing");
  assert.equal(syncPill({ ...online, queued: 3 }).short, "Syncing (3)");
  assert.equal(syncPill({ ...online, queued: 3, look: 2 }).short, "Syncing (3)");
  assert.equal(syncPill({ ...online, queued: 1 }).status, "Syncing · 1 local edit");
  assert.equal(syncPill(online).short, "Synced");
  assert.equal(syncPill({ ...online, acked: false }).short, "Syncing");
  assert.equal(syncPill({ ...online, signedIn: false }).short, "Local");
  assert.equal(syncPill({ ...online, onLine: false, look: 2 }).short, "Offline");
  assert.equal(syncPill({ ...online, onLine: false, queued: 3, look: 2 }).short, "Offline · 3");
  assert.equal(syncPill({ ...online, onLine: false, queued: 3, look: 2 }).status, "Offline · 3 pending");
  assert.equal(syncPill({ ...online, queued: 0, look: 0 }).short, "Synced");
});

test("the yield box keeps typed text when a stored value arrives mid-edit", () => {
  assert.equal(yieldBoxText({ text: "4,5", focused: true, dirty: true }, 4.5), "4,5");
  assert.equal(yieldBoxText({ text: "4,5", focused: false, dirty: true }, 4.5), "4,5");
  assert.equal(yieldBoxText({ text: "4,5", focused: true, dirty: false }, 6), "4,5");
  assert.equal(yieldBoxText({ text: "4,5", focused: false, dirty: false }, 4.5), "4.5");
  assert.equal(yieldBoxText({ text: "", focused: false, dirty: false }, null), "");
  const parsed = parseYieldText("4,5");
  assert.equal(parsed.ok, true);
  if (parsed.ok) assert.equal(parsed.tons, 4.5);
  const plan = read("../../components/field/plan-screen.tsx");
  assert.match(plan, /key=\{id\}/);
  assert.doesNotMatch(plan, /key=\{`\$\{id\}:\$\{line\.entered/);
  assert.match(plan, /yieldBoxText\(/);
  assert.match(plan, /parseYieldText\(trimmed\)/);
});

test("whole-field Plan N at 4.5 and 6 t/ac matches the live blend", () => {
  const doc = blankField({
    id: "stress",
    name: "Blend",
    rows: 20,
    vinesPerRow: 30,
    vineFt: 6,
    rowFt: 10,
    headlandFt: 12,
    lat: 33.4,
    lon: -112,
    weatherZip: "85001",
    now: "2026-11-15T12:00:00.000Z",
  });
  doc.states = Array.from({ length: 600 }, (_, index) => (index < 25 ? "live" : index < 35 ? "baby" : "vacant"));
  const planted: Record<string, number> = {};
  for (let index = 25; index < 35; index += 1) planted[String(index)] = 2026;
  doc.plantedSeason = planted;
  assert.equal(youngCells(doc, 2026).length, 10);
  const shown = (tons: number) => {
    const next = withSeasonYield(doc, "field", 2026, tons, "2026-11-15T12:00:00.000Z");
    const rows = seasonTable(next, "field", 2026);
    const cell = (nutrient: "N" | "P" | "K" | "Mg") => formatPlanShown(rows.find((row) => row.nutrient === nutrient)!.plan.lbPerAc, nutrient);
    return { N: cell("N"), P: cell("P"), K: cell("K"), Mg: cell("Mg") };
  };
  assert.deepEqual(shown(4.5), { N: "12.7", P: "2.7", K: "26.6", Mg: "0.89" });
  assert.deepEqual(shown(6), { N: "16.9", P: "3.6", K: "35.5", Mg: "1.2" });
});
