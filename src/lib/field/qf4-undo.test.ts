import assert from "node:assert/strict";
import test from "node:test";
import { blankField } from "./doc.ts";
import { applyOp } from "./ops.ts";
import type { FieldDoc, ProjectEntry, ScoutLog } from "./types.ts";

function flagLog(id: string, note: string): ScoutLog {
  return {
    id,
    kind: "event",
    date: "2026-11-17",
    scope: "vines",
    varietalId: "",
    valveId: "",
    cells: [{ r: 2, v: 3 }, { r: 2, v: 4 }],
    note,
    photos: [],
    pest: "",
    pestOther: "flag_walk",
    severityMode: "",
    incidencePct: null,
    severityPct: null,
    scale: null,
    replant: "",
    season: 2026,
  };
}

function project(id: string, name: string): ProjectEntry {
  return {
    id,
    name,
    category: "field",
    status: "active",
    createdAt: "2026-11-17T12:00:00.000Z",
    updatedAt: "2026-11-17T12:00:00.000Z",
  };
}

test("delete then upsert restore returns the identical flag report", () => {
  const doc = blankField({
    id: "f1",
    name: "QA Flag",
    rows: 4,
    vinesPerRow: 10,
    vineFt: 6,
    rowFt: 8,
    headlandFt: 12,
    lat: 33.4,
    lon: -112.2,
    weatherZip: "89084",
    timezone: "America/Phoenix",
    now: "2026-11-17T12:00:00.000Z",
  });
  const log = flagLog("rep1", "QA Flag 2");
  let next = applyOp(doc, { id: "up1", fieldId: doc.id, type: "scout.upsert", baseVersion: doc.version, log });
  assert.equal(next.ok, true);
  if (!next.ok) return;
  const saved = next.doc;
  assert.equal(saved.scouts.find((item) => item.id === "rep1")?.note, "QA Flag 2");

  const deleted = applyOp(saved, { id: "del1", fieldId: doc.id, type: "scout.delete", baseVersion: saved.version, logId: "rep1" });
  assert.equal(deleted.ok, true);
  if (!deleted.ok) return;
  assert.equal(deleted.doc.scouts.find((item) => item.id === "rep1"), undefined);

  const restored = applyOp(deleted.doc, {
    id: "undo1",
    fieldId: doc.id,
    type: "scout.upsert",
    baseVersion: deleted.doc.version,
    log,
  });
  assert.equal(restored.ok, true);
  if (!restored.ok) return;
  const back = restored.doc.scouts.find((item) => item.id === "rep1");
  assert.ok(back);
  assert.equal(back.note, "QA Flag 2");
  assert.deepEqual(back.cells, log.cells);
  assert.equal(back.season, 2026);
  assert.equal(restored.doc.scouts.filter((item) => item.id === "rep1").length, 1);
});

test("delete, then restore upsert does not create a duplicate", () => {
  const doc = blankField({
    id: "f2",
    name: "QA Flag",
    rows: 2,
    vinesPerRow: 5,
    vineFt: 6,
    rowFt: 8,
    headlandFt: 12,
    lat: 33.4,
    lon: -112.2,
    weatherZip: "89084",
    timezone: "America/Phoenix",
    now: "2026-11-17T12:00:00.000Z",
  });
  const log = flagLog("rep2", "QA Flag 2");
  let next = applyOp(doc, { id: "up", fieldId: doc.id, type: "scout.upsert", baseVersion: 0, log });
  assert.equal(next.ok, true);
  if (!next.ok) return;
  next = applyOp(next.doc, { id: "del", fieldId: doc.id, type: "scout.delete", baseVersion: next.doc.version, logId: "rep2" });
  assert.equal(next.ok, true);
  if (!next.ok) return;
  const restored = applyOp(next.doc, { id: "rest", fieldId: doc.id, type: "scout.upsert", baseVersion: next.doc.version, log });
  assert.equal(restored.ok, true);
  if (!restored.ok) return;
  assert.equal(restored.doc.scouts.filter((item) => item.id === "rep2").length, 1);
  assert.equal(restored.doc.scouts[0]?.note, "QA Flag 2");
});

test("discard then upsert restore brings the project card back", () => {
  const doc = blankField({
    id: "p1",
    name: "QA Project",
    rows: 2,
    vinesPerRow: 5,
    vineFt: 6,
    rowFt: 8,
    headlandFt: 12,
    lat: 33.4,
    lon: -112.2,
    weatherZip: "89084",
    timezone: "America/Phoenix",
    now: "2026-11-17T12:00:00.000Z",
  });
  const proj = project("proj1", "QA Project 1");
  let next = applyOp(doc, { id: "up", fieldId: doc.id, type: "project.upsert", baseVersion: 0, project: proj });
  assert.equal(next.ok, true);
  if (!next.ok) return;
  assert.equal(next.doc.projects?.find((item) => item.id === "proj1")?.name, "QA Project 1");
  assert.equal(next.doc.projects?.find((item) => item.id === "proj1")?.deletedAt == null, true);

  const discarded = applyOp(next.doc, {
    id: "del",
    fieldId: doc.id,
    type: "project.delete",
    baseVersion: next.doc.version,
    projectId: "proj1",
  });
  assert.equal(discarded.ok, true);
  if (!discarded.ok) return;
  assert.ok(discarded.doc.projects?.find((item) => item.id === "proj1")?.deletedAt);

  const now = "2026-11-17T13:00:00.000Z";
  const restored = applyOp(discarded.doc, {
    id: "undo",
    fieldId: doc.id,
    type: "project.upsert",
    baseVersion: discarded.doc.version,
    at: now,
    project: { ...proj, deletedAt: null, updatedAt: now },
  });
  assert.equal(restored.ok, true);
  if (!restored.ok) return;
  const back = restored.doc.projects?.find((item) => item.id === "proj1");
  assert.ok(back);
  assert.equal(back.deletedAt, null);
  assert.equal(back.name, "QA Project 1");
});
