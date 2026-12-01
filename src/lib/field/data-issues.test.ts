import assert from "node:assert/strict";
import test from "node:test";
import { blankField, normalizeDoc } from "./doc.ts";
import { restoreResolved } from "./labor.ts";
import { applyOp, foldScoutOps, replay } from "./ops.ts";
import { cleanScout, normalizeScouts, scoutIssueFields } from "./season.ts";
import { splitIssueFeed, timelineRows } from "./timeline.ts";
import type { FieldDoc, Op, ScoutLog } from "./types.ts";

const NOW = "2026-11-11T15:04:00.000Z";

function field(): FieldDoc {
  return blankField({
    id: "f",
    name: "Block",
    rows: 4,
    vinesPerRow: 4,
    vineFt: 6,
    rowFt: 10,
    headlandFt: 12,
    lat: 33.4,
    lon: -112,
    weatherZip: "85001",
    timezone: "America/Phoenix",
    property: "Sample data",
    now: NOW,
  });
}

function scout(partial: Partial<ScoutLog> & { id: string; date: string }): ScoutLog {
  return {
    kind: "watch",
    scope: "field",
    varietalId: "",
    valveId: "",
    cells: [],
    note: "",
    photos: [],
    pest: "",
    pestOther: "",
    severityMode: "",
    incidencePct: null,
    severityPct: null,
    scale: null,
    replant: "",
    title: partial.id,
    ...partial,
  };
}

function step(doc: FieldDoc, op: Op): FieldDoc {
  const next = applyOp(doc, op);
  if (!next.ok) throw new Error(`${op.type}: ${next.reason}`);
  return next.doc;
}

test("Issues split lists open by date, then resolved by resolvedAt", () => {
  const doc = field();
  doc.scouts = [
    scout({ id: "open-old", date: "2026-11-01", title: "Leak" }),
    scout({ id: "open-new", date: "2026-11-08", title: "Clog" }),
    scout({
      id: "done-early",
      date: "2026-11-03",
      title: "Flush",
      resolvedAt: "2026-11-04T12:00:00.000Z",
      resolvedNote: "Flushed line",
    }),
    scout({
      id: "done-late",
      date: "2026-11-02",
      title: "Break",
      resolvedAt: "2026-11-09T12:00:00.000Z",
      resolvedNote: "",
    }),
    scout({ id: "replant-done", date: "2026-11-06", kind: "replant", title: "Replant", replant: "done" }),
    scout({ id: "replant-open", date: "2026-11-07", kind: "replant", title: "Missing vine", replant: "needed" }),
  ];
  const rows = timelineRows(doc, "field", 2026);
  const issues = rows.filter((row) => row.type === "issue");
  assert.deepEqual(issues.map((row) => row.date), [
    "2026-11-08",
    "2026-11-07",
    "2026-11-06",
    "2026-11-03",
    "2026-11-02",
    "2026-11-01",
  ]);
  const split = splitIssueFeed(rows);
  assert.deepEqual(split.open.map((row) => row.title), ["Clog", "Missing vine", "Leak"]);
  assert.ok(split.open.every((row) => row.right === "Noted" && !row.resolved));
  assert.deepEqual(split.resolved.map((row) => row.title), ["Break", "Flush", "Replant"]);
  const flush = split.resolved.find((row) => row.title === "Flush")!;
  assert.equal(flush.right, "Resolved Nov 4");
  assert.equal(flush.note, "Flushed line");
  const replant = split.resolved.find((row) => row.title === "Replant")!;
  assert.equal(replant.right, "Resolved");
  assert.equal(replant.note, undefined);
  const quiet = split.resolved.find((row) => row.title === "Break")!;
  assert.equal(quiet.note, undefined);
  assert.equal(quiet.right, "Resolved Nov 9");
});

test("reopen then undo restores the same resolvedAt and resolvedNote", () => {
  const log = scout({
    id: "line",
    date: "2026-11-08",
    title: "Plugged emitter",
    note: "End of row 4",
    resolvedAt: NOW,
    resolvedNote: "Flushed line",
  });
  let doc = field();
  doc = step(doc, { id: "up", fieldId: "f", type: "scout.upsert", baseVersion: 0, log });
  const prev = { resolvedAt: NOW, resolvedNote: "Flushed line", replant: "" as const };
  const cleared = { ...log, resolvedAt: null, resolvedNote: null, replant: "" as const };
  doc = step(doc, { id: "re", fieldId: "f", type: "scout.upsert", baseVersion: doc.version, log: cleared });
  assert.equal(doc.scouts.find((item) => item.id === "line")?.resolvedAt ?? null, null);
  const result = restoreResolved(doc, cleared, prev, (op) => {
    doc = step(doc, op);
    return { ok: true };
  });
  assert.equal(result.ok, true);
  const stored = doc.scouts.find((item) => item.id === "line");
  assert.equal(stored?.resolvedAt, NOW);
  assert.equal(stored?.resolvedNote, "Flushed line");
  assert.equal(stored?.replant, "");
});

test("a resolved evening shows the device's local day, not the UTC date", () => {
  const previous = process.env.TZ;
  process.env.TZ = "America/Phoenix";
  try {
    const doc = field();
    doc.scouts = [
      scout({
        id: "eve",
        date: "2026-11-10",
        title: "Flush",
        resolvedAt: "2026-11-11T05:00:00.000Z",
        resolvedNote: "Flushed line",
      }),
    ];
    const row = timelineRows(doc, "field", 2026).find((item) => item.title === "Flush");
    assert.equal(row?.right, "Resolved Nov 10");
    assert.notEqual(row?.right, "Resolved Nov 11");
  } finally {
    if (previous == null) delete process.env.TZ;
    else process.env.TZ = previous;
  }
});

test("create, resolve, then reopen is still open after a reload", () => {
  const created = scout({
    id: "zz",
    date: "2026-11-08",
    title: "ZZTEST",
    note: "original note",
    resolvedAt: null,
    resolvedNote: null,
  });
  const base = field();
  const ops: Op[] = [
    { id: "c", fieldId: "f", type: "scout.upsert", baseVersion: 0, log: created },
    { id: "r", fieldId: "f", type: "scout.upsert", baseVersion: 0, log: { ...created, resolvedAt: NOW, resolvedNote: "done" } },
    { id: "o", fieldId: "f", type: "scout.upsert", baseVersion: 0, log: { ...created, resolvedAt: null, resolvedNote: null } },
  ];
  const live = replay(base, ops).doc;
  if (!live) throw new Error("replay failed");
  const reloaded = normalizeDoc(JSON.parse(JSON.stringify(foldScoutOps(replay(base, ops).doc ?? base, ops, live))));
  const row = reloaded.scouts.find((item) => item.id === "zz");
  assert.ok(row);
  assert.equal(row?.title, "ZZTEST");
  assert.equal(row?.note, "original note");
  assert.equal(row?.resolvedAt ?? null, null);
  const resolvedOnly = replay(base, ops.slice(0, 2)).doc;
  if (!resolvedOnly) throw new Error("resolve replay failed");
  const stillResolved = normalizeDoc(JSON.parse(JSON.stringify(foldScoutOps(resolvedOnly, ops.slice(0, 2), resolvedOnly))));
  assert.equal(stillResolved.scouts.find((item) => item.id === "zz")?.resolvedAt, NOW);
  const createdOnly = replay(base, ops.slice(0, 1)).doc;
  if (!createdOnly) throw new Error("create replay failed");
  const stillThere = foldScoutOps(createdOnly, ops.slice(0, 1), createdOnly);
  assert.equal(stillThere.scouts.find((item) => item.id === "zz")?.resolvedAt ?? null, null);
  assert.equal(cleanScout(created).title, "ZZTEST");
});
