import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { createAsyncGate, loadWasOvertaken } from "../sync/local.ts";
import { blankField } from "./doc.ts";
import { homeIssueWindow, laborCategory } from "./labor.ts";
import { applyOp } from "./ops.ts";
import { cleanScout, normalizeScouts, scoutIssueFields } from "./season.ts";
import type { FieldDoc, LaborEntry, Op, ProjectEntry, ScoutLog } from "./types.ts";

const NOW = "2026-11-10T12:00:00.000Z";

function field(): FieldDoc {
  return blankField({
    id: "f",
    name: "Block",
    rows: 2,
    vinesPerRow: 2,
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

function step(doc: FieldDoc, op: Op): FieldDoc {
  const next = applyOp(doc, op);
  if (!next.ok) throw new Error(`${op.type}: ${next.reason}`);
  return next.doc;
}

const project: ProjectEntry = {
  id: "nets",
  name: "Nets",
  category: "canopy",
  targetHours: 16,
  varietalId: null,
  valveId: null,
  notes: "",
  status: "active",
  completedAt: null,
  createdAt: NOW,
  updatedAt: NOW,
  deletedAt: null,
};

test("laborCategory keeps a discarded project's category", () => {
  const entry: Pick<LaborEntry, "category" | "projectId"> = { category: "field", projectId: "nets" };
  assert.equal(laborCategory(entry, [{ ...project, deletedAt: NOW }]), "canopy");
  assert.equal(laborCategory(entry, [project]), "canopy");
});

test("resolvedNote round-trips through scoutIssueFields", () => {
  assert.equal(scoutIssueFields({ resolvedNote: "  Flushed line  " }).resolvedNote, "Flushed line");
  assert.equal(scoutIssueFields({ resolvedNote: "   " }).resolvedNote, null);
  assert.equal(scoutIssueFields({ resolvedNote: "x".repeat(240) }).resolvedNote?.length, 200);
  const log: ScoutLog = {
    id: "s",
    kind: "watch",
    date: "2026-11-01",
    scope: "field",
    varietalId: "",
    valveId: "",
    cells: [],
    note: "Emitter",
    photos: [],
    pest: "",
    pestOther: "",
    severityMode: "",
    incidencePct: null,
    severityPct: null,
    scale: null,
    replant: "",
    title: "Emitter plugged",
    resolvedAt: NOW,
    resolvedNote: "  Flushed line  ",
  };
  assert.equal(cleanScout(log).resolvedNote, "Flushed line");
  assert.equal(cleanScout({ ...log, resolvedNote: null }).resolvedNote, null);
  const [row] = normalizeScouts([log]);
  assert.equal(row?.resolvedNote, "Flushed line");
  assert.equal(row?.resolvedAt, NOW);
});

test("discard and undo restore the project and leave its hours", () => {
  let doc = step(field(), { id: "c", fieldId: "f", type: "field.create", doc: field(), baseVersion: 0 });
  doc = step(doc, { id: "p", fieldId: "f", type: "project.upsert", baseVersion: 0, project });
  const entry: LaborEntry = {
    id: "lab",
    date: "2026-11-09",
    task: "Netting",
    crew: 1,
    workers: "",
    hours: 6,
    category: "field",
    projectId: "nets",
    projectName: "Nets",
  };
  doc = step(doc, { id: "l", fieldId: "f", type: "labor.add", baseVersion: 0, entry });
  assert.equal(laborCategory(entry, doc.projects), "canopy");
  doc = step(doc, { id: "d", fieldId: "f", type: "project.delete", baseVersion: 0, projectId: "nets" });
  const gone = (doc.projects ?? []).find((item) => item.id === "nets");
  assert.ok(gone?.deletedAt);
  assert.equal(doc.labor.find((item) => item.id === "lab")?.hours, 6);
  assert.equal(laborCategory(entry, doc.projects), "canopy");
  doc = step(doc, {
    id: "u",
    fieldId: "f",
    type: "project.upsert",
    baseVersion: 0,
    project: { ...project, deletedAt: null, updatedAt: "2026-11-11T00:00:00.000Z" },
  });
  assert.equal((doc.projects ?? []).find((item) => item.id === "nets")?.deletedAt, null);
  assert.equal(doc.labor.find((item) => item.id === "lab")?.hours, 6);
  assert.equal(laborCategory(doc.labor[0]!, doc.projects), "canopy");
});

test("a discard saved during an IndexedDB read is not written back", async () => {
  const gate = createAsyncGate();
  let disk: { nets: "active" | "deleted" } = { nets: "active" };
  let snapshot: { nets: "active" | "deleted" } | null = null;
  const atStart = snapshot;
  const loading = gate(async () => {
    await new Promise((resolve) => setTimeout(resolve, 15));
    return disk;
  });
  const saving = gate(async () => {
    disk = { nets: "deleted" };
    snapshot = disk;
  });
  const loaded = await loading;
  await saving;
  const applied = loadWasOvertaken(atStart, snapshot) ? snapshot : loaded;
  assert.deepEqual(applied, { nets: "deleted" });
  assert.equal(disk.nets, "deleted");
  assert.equal(loaded.nets, "active");
});

test("writes on the IndexedDB gate cannot pass each other", async () => {
  const gate = createAsyncGate();
  const order: string[] = [];
  const first = gate(async () => {
    await new Promise((resolve) => setTimeout(resolve, 20));
    order.push("a");
  });
  const second = gate(async () => {
    order.push("b");
  });
  await Promise.all([first, second]);
  assert.deepEqual(order, ["a", "b"]);
});

test("a quiet IndexedDB read still hydrates", () => {
  const atStart = null;
  const snapshot = null;
  const loaded = { nets: "active" as const };
  const applied = loadWasOvertaken(atStart, snapshot) ? snapshot : loaded;
  assert.deepEqual(applied, { nets: "active" });
});

test("home shows five issues and a see-all count past that", () => {
  assert.equal(homeIssueWindow([1, 2, 3, 4, 5, 6, 7]).shown.join(","), "1,2,3,4,5");
  assert.equal(homeIssueWindow([1, 2, 3, 4, 5, 6, 7]).seeAll, 7);
  assert.equal(homeIssueWindow([1, 2, 3, 4, 5]).seeAll, null);
  assert.equal(homeIssueWindow([]).shown.length, 0);
});

test("home is the weather hero and calendar, not the vine grid", () => {
  const focus = readFileSync(new URL("../../components/field/focus.tsx", import.meta.url), "utf8");
  assert.equal(focus.includes("wx-hero"), true);
  assert.equal(focus.includes("wx-hero-top"), true);
  assert.equal(focus.includes('className="hub-top fx-hero"'), false);
  assert.equal(focus.includes("/dusk.jpg"), true);
  assert.equal(focus.includes("<HomeCalendar"), true);
  assert.equal(focus.indexOf("wx-hero-top") < focus.indexOf("<TerraVineLogo"), true);
  assert.equal(focus.indexOf("<TerraVineLogo") < focus.indexOf("wx-hero-main"), true);
  assert.equal(focus.indexOf("<HomeCalendar") < focus.indexOf('aria-label="On the board"'), true);
  assert.equal(focus.includes("fx-counts"), false);
  assert.equal(focus.includes("fx-barline"), false);
  assert.equal(focus.includes("<TodayLine"), false);
});
