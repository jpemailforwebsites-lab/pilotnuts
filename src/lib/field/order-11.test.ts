import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { blankField, normalizeDoc } from "./doc.ts";
import { flagCards, reportQuery } from "./data-reports.ts";
import { archiveFlagWalkOp, deleteFlagWalkOp, restoreFlagWalkOp, savedFlagReports } from "./flag-walk.ts";
import { applyOp } from "./ops.ts";
import { cleanScout, normalizeScouts } from "./season.ts";
import type { FieldDoc, ScoutLog } from "./types.ts";

function read(path: string): string {
  return readFileSync(new URL(path, import.meta.url), "utf8");
}

function flag(id: string, note: string, date: string, cells: { r: number; v: number }[], archived?: boolean): ScoutLog {
  return {
    id, kind: "event", date, scope: "vines", varietalId: "", valveId: "", cells, note, photos: [],
    pest: "", pestOther: "flag_walk", severityMode: "", incidencePct: null, severityPct: null,
    scale: null, replant: "", season: 2026,
    ...(archived ? { archived: true } : {}),
  };
}

function field(): FieldDoc {
  return blankField({
    id: "r6",
    name: "R6 Test",
    rows: 2,
    vinesPerRow: 3,
    vineFt: 6,
    rowFt: 8,
    headlandFt: 12,
    lat: 33.4,
    lon: -112.2,
    weatherZip: "89084",
    timezone: "America/Phoenix",
    now: "2026-11-15T12:00:00.000Z",
  });
}

test("U1 View dock is Valves, Varietals, Info, Report, Clear", () => {
  const app = read("../../components/field/field-app.tsx");
  const start = app.indexOf('{tool === "view" ? (');
  const end = app.indexOf('{tool === "edges" ? (', start);
  assert.ok(start > 0 && end > start);
  const dock = app.slice(start, end);
  const valves = dock.indexOf(">Valves<");
  const varietals = dock.indexOf(">Varietals<");
  const info = dock.indexOf(">Info<");
  const report = dock.indexOf(">Report<");
  const clear = dock.indexOf(">Clear<");
  assert.ok(valves > 0 && varietals > valves && info > varietals && report > info && clear > report);
  assert.doesNotMatch(dock, />Test</);
  assert.doesNotMatch(dock, />Build</);
  assert.doesNotMatch(dock, /vartest|setSheet\("build"\)/);
  assert.doesNotMatch(app, /popover === "vartest"|aria-label="Varietal test"/);
  assert.match(dock, /popover === "viewreports"/);
  assert.doesNotMatch(dock, /viewReportAsk|setTab\(|setReportsAsk|reportsRequest/);
  assert.match(app, /sheet === "build" && doc && selection.length > 0/);
  assert.match(app, /<BuildSheet/);
  assert.match(app, /label: "Test"/);
  assert.match(app, /aria-label="Saved reports"/);
  assert.match(app, /openSavedReport\(item\.id, true\)/);
  const book = read("../../components/field/book-pages.tsx");
  const varietal = book.slice(book.indexOf("export function VarietalScreen"), book.indexOf("function plantedYear"));
  assert.doesNotMatch(varietal, /onClick=\{\(\) => props\.onTest\?\.\(varietal\.id\)\}>Test</);
  assert.doesNotMatch(varietal, /"Harvest"/);
  const plan = read("../../components/field/plan-screen.tsx");
  assert.match(plan, /Tests & reports/);
  const css = read("../../restore-data-shared.css");
  assert.match(css, /\.fv-pop\.is-vartest \.menu-row \{/);
});

test("U2 View > Report lists saved walks on the map", () => {
  const app = read("../../components/field/field-app.tsx");
  const popAt = app.indexOf('popover === "viewreports"');
  assert.ok(popAt > 0);
  const pop = app.slice(popAt, app.indexOf('popover === "walkmenu"', popAt));
  assert.match(pop, /aria-label="Saved reports"/);
  assert.match(pop, /savedFlagReports\(doc\.scouts\)/);
  assert.match(pop, /No saved reports/);
  assert.match(pop, /openSavedReport\(item\.id, false\)/);
  assert.match(pop, /\$\{item\.count\} flagged · \$\{formatDay\(item\.date\)\}/);
  assert.match(pop, /editor=\{book\.editor\}/);
  assert.match(pop, /current=\{item\.id === openReportId\}/);
  assert.doesNotMatch(pop, /New report/);
  assert.doesNotMatch(pop, /setTab\("data"\)/);

  const open = app.slice(app.indexOf("const showReportOnMap"), app.indexOf("const openSavedReport"));
  assert.doesNotMatch(open, /mapRef|\.frame\(|\.fit\(|\.reveal\(/);
  assert.match(app, /Viewing report:/);
  assert.match(app, /aria-label="Close report"/);
  assert.match(app, /hideReportMarks\(\)/);
  assert.match(app, /stored\.type === "scout\.delete" && openReportRef\.current && stored\.logId === openReportRef\.current\) hideReportMarks\(\)/);
  assert.match(app, /deleteFlagWalkOp\(doc\.id, doc\.version, log\.id/);
  assert.match(app, /archiveFlagWalkOp\(/);
  assert.match(app, /if \(!doc \|\| !book\.editor\) return/);
  assert.match(app, /tone="bar"/);
  assert.doesNotMatch(app, /reportsRequest|viewReportAsk|reportsAsk/);

  const focus = read("../../components/field/focus.tsx");
  const landing = read("../../components/field/data-landing.tsx");
  assert.doesNotMatch(focus, /reportsRequest|onReportsApplied/);
  assert.doesNotMatch(landing, /reportsRequest|onReportsApplied/);
  const desk = landing.slice(landing.indexOf('if (desk === "reports")'), landing.indexOf('aria-label="Data"'));
  assert.match(desk, /<ReportsDesk/);
  assert.match(desk, /onBack=\{\(\) => setDesk\("feed"\)\}/);

  const reports = read("../../components/field/data-reports.tsx");
  assert.match(reports, /<summary>Archived<\/summary>/);
  assert.match(reports, /restoreFlagWalkOp\(/);
  assert.match(reports, /deleteFlagWalkOp\(/);
  assert.match(reports, /canWrite && log/);
  const book = read("../../components/field/book-pages.tsx");
  assert.match(book, /deleteFlagWalkOp\(doc\.id, doc\.version, rep\.id, uid\(\)\)/);
  assert.match(book, /aria-label=\{`Delete \$\{rep\.note \|\| "Flag walk"\}`\}/);
  assert.doesNotMatch(book, /type: "scout\.delete"/);

  const rows = savedFlagReports([
    flag("old", "Pierces", "2026-11-12", [{ r: 1, v: 1 }]),
    flag("new", "Later", "2026-11-14", [{ r: 1, v: 2 }]),
    flag("gone", "Archived walk", "2026-11-15", [{ r: 2, v: 1 }], true),
  ]);
  assert.deepEqual(rows.map((row) => row.name), ["Later", "Pierces"]);
  assert.equal(rows[0]?.count, 1);

  const kept = cleanScout(flag("live", "Live", "2026-11-14", [{ r: 1, v: 1 }]));
  assert.equal("archived" in kept, false);
  assert.equal(cleanScout(flag("box", "Box", "2026-11-14", [{ r: 1, v: 1 }], true)).archived, true);
  assert.equal("archived" in cleanScout({ ...flag("no", "No", "2026-11-14", [{ r: 1, v: 1 }]), archived: false }), false);
  const loaded = normalizeScouts([
    flag("live", "Live", "2026-11-14", [{ r: 1, v: 1 }]),
    flag("gone", "Archived walk", "2026-11-15", [{ r: 2, v: 1 }], true),
  ]);
  assert.equal("archived" in (loaded[0] ?? {}), false);
  assert.equal(loaded[1]?.archived, true);

  let doc = field();
  const live = flag("a", "First", "2026-11-12", [{ r: 1, v: 1 }, { r: 1, v: 2 }]);
  const other = flag("b", "Second", "2026-11-14", [{ r: 2, v: 1 }]);
  for (const log of [live, other]) {
    const step = applyOp(doc, { id: `up-${log.id}`, fieldId: doc.id, type: "scout.upsert", baseVersion: doc.version, log });
    assert.equal(step.ok, true);
    if (!step.ok) return;
    doc = step.doc;
  }
  assert.deepEqual(savedFlagReports(doc.scouts).map((row) => row.name), ["Second", "First"]);
  const archived = applyOp(doc, archiveFlagWalkOp(doc.id, doc.version, doc.scouts.find((item) => item.id === "a")!, "arch"));
  assert.equal(archived.ok, true);
  if (!archived.ok) return;
  doc = normalizeDoc(JSON.parse(JSON.stringify(archived.doc)));
  assert.equal(doc.scouts.find((item) => item.id === "a")?.archived, true);
  assert.deepEqual(savedFlagReports(doc.scouts).map((row) => row.id), ["b"]);
  const cards = flagCards(reportQuery({ doc, scopeId: "field", season: 2026, today: "2026-11-15" }));
  assert.equal(cards.find((card) => card.id === "a")?.archived, true);
  assert.equal(cards.find((card) => card.id === "b")?.archived, false);
  const restored = applyOp(doc, restoreFlagWalkOp(doc.id, doc.version, doc.scouts.find((item) => item.id === "a")!, "back"));
  assert.equal(restored.ok, true);
  if (!restored.ok) return;
  doc = restored.doc;
  assert.equal("archived" in (doc.scouts.find((item) => item.id === "a") ?? {}), false);
  assert.deepEqual(savedFlagReports(doc.scouts).map((row) => row.id), ["b", "a"]);
  const removed = applyOp(doc, deleteFlagWalkOp(doc.id, doc.version, "b", "del"));
  assert.equal(removed.ok, true);
  if (!removed.ok) return;
  assert.equal(removed.doc.scouts.some((item) => item.id === "b"), false);
  const undone = applyOp(removed.doc, { id: "undo", fieldId: doc.id, type: "scout.upsert", baseVersion: removed.doc.version, log: other });
  assert.equal(undone.ok, true);
  if (!undone.ok) return;
  assert.equal(savedFlagReports(undone.doc.scouts).some((row) => row.id === "b"), true);
});
