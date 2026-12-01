import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { blankField, fieldLabel, normalizeDoc, propertyLabel } from "./doc.ts";
import { flagReportLine, flagWalkTitle } from "./flag-walk.ts";
import { applyOp } from "./ops.ts";
import { freshVarietal } from "./season.ts";
import { creditOf } from "./season-plan.ts";
import { plantedLabel } from "./baby-block.ts";
import { stampedSendStage, wentToShares } from "./send-record.ts";
import { timelineRows } from "./timeline.ts";
import { acceptSync } from "../sync/accept.ts";
import { bodyForPost, slimBookPayload } from "../sync/book-payload.ts";
import { bumpAttempts, dequeue, enqueue, loadQueue } from "../sync/queue.ts";
import type { FertilizerEntry, FieldDoc, ScoutLog } from "./types.ts";

function grid(name = "STRESS-2"): FieldDoc {
  return blankField({
    id: "f",
    name,
    rows: 2,
    vinesPerRow: 4,
    vineFt: 6,
    rowFt: 8,
    headlandFt: 0,
    lat: 34,
    lon: -112,
    weatherZip: null,
    property: "",
    now: "2026-11-12T00:00:00.000Z",
  });
}

function withBlocks(): FieldDoc {
  let doc = grid();
  for (const [id, name, cells] of [
    ["mer", "Merlot Old", [{ r: 1, v: 1, before: "" }, { r: 1, v: 2, before: "" }]],
    ["syr", "Syrah Baby", [{ r: 1, v: 3, before: "" }, { r: 1, v: 4, before: "" }]],
    ["cab", "Cabernet", [{ r: 2, v: 1, before: "" }, { r: 2, v: 2, before: "" }]],
  ] as const) {
    const made = applyOp(doc, {
      id: `v-${id}`,
      fieldId: doc.id,
      type: "varietal.create",
      baseVersion: doc.version,
      varietal: freshVarietal({ id, name, color: "#7d9a78" }),
      cells: cells.map((cell) => ({ ...cell })),
    });
    assert.equal(made.ok, true);
    if (!made.ok) return doc;
    doc = made.doc;
  }
  return doc;
}

function fert(id: string, varietalId: string, acres: number): FertilizerEntry {
  return {
    id,
    date: "2026-11-12",
    product: "Calcium nitrate",
    lbNPerAcre: 1,
    varietalId,
    note: "",
    nutrients: { N: 0.1 },
    eventId: "evt-both",
    planSeason: 2028,
    planStages: { [varietalId]: "Budbreak" },
    allocations: [{ varietalId, share: 1, acres }],
    sentAcres: acres,
  };
}

test("a named field keeps its name and a blank name stays Unnamed vineyard", () => {
  const named = normalizeDoc(grid("STRESS-2"));
  assert.equal(fieldLabel(named), "STRESS-2");
  assert.equal(propertyLabel(named), "Unnamed vineyard");
  const blank = normalizeDoc(grid("  "));
  blank.name = "";
  assert.equal(fieldLabel(blank), "Unnamed vineyard");
  const sample = normalizeDoc(grid("Field N"));
  sample.property = "Sample data";
  assert.equal(fieldLabel(sample), "Field N");
  assert.equal(propertyLabel(sample), "Sample data");
});

test("a multi-block send lists every target and the stamped stage, not the calendar stage", () => {
  const doc = withBlocks();
  const rows = [fert("a", "mer", 0.03), fert("b", "syr", 0.03)];
  doc.fertilizers = rows;
  const went = wentToShares(doc, rows);
  assert.equal(went.label, "Merlot Old, Syrah Baby");
  assert.equal(Math.round(went.acres * 100) / 100, 0.06);
  assert.deepEqual(went.shares.map((share) => share.name), ["Merlot Old", "Syrah Baby"]);
  assert.equal(stampedSendStage(rows), "Budbreak");
  assert.equal(stampedSendStage(rows, "mer"), "Budbreak");
  assert.equal(stampedSendStage([{ date: "2026-11-12" } as FertilizerEntry]), "");
  const one = wentToShares(doc, [fert("only", "mer", 0.03)]);
  assert.equal(one.label, "Merlot Old");
  assert.equal(one.shares.length, 1);
  const season = 2028;
  doc.fertilizers = rows;
  const whole = timelineRows(doc, "field", season).filter((row) => row.type === "send");
  assert.equal(whole.length, 1);
  assert.match(whole[0]!.scope.name, /Merlot Old/);
  assert.match(whole[0]!.scope.name, /Syrah Baby/);
  assert.equal(timelineRows(doc, "mer", season).some((row) => row.type === "send"), true);
  assert.equal(timelineRows(doc, "syr", season).some((row) => row.type === "send"), true);
  assert.equal(timelineRows(doc, "cab", season).some((row) => row.type === "send"), false);
  assert.equal(creditOf(doc, { ...rows[0]!, route: "soil" }, "cab", rows.map((row) => ({ ...row, route: "soil" as const }))).factor, 0);
});

test("flag walk names, seasons, and the same report update", () => {
  assert.equal(flagWalkTitle("Pierces"), "Pierces");
  assert.equal(flagWalkTitle("  "), "Flag walk");
  const line = flagReportLine({ note: "Pierces", cells: [{}, {}], date: "2026-11-12", season: 2027 }, 34);
  assert.match(line, /^Pierces · 2 flagged · Nov 12/);
  assert.match(line, /2027$/);
  let doc = grid();
  const log: ScoutLog = {
    id: "rep-1",
    kind: "event",
    date: "2026-11-12",
    scope: "vines",
    varietalId: "",
    valveId: "",
    cells: [{ r: 1, v: 1 }, { r: 1, v: 2 }],
    note: "Pierces",
    photos: [],
    pest: "",
    pestOther: "flag_walk",
    severityMode: "",
    incidencePct: null,
    severityPct: null,
    scale: null,
    replant: "",
    season: 2027,
  };
  const saved = applyOp(doc, { id: "s1", fieldId: doc.id, type: "scout.upsert", baseVersion: 0, log });
  assert.equal(saved.ok, true);
  if (!saved.ok) return;
  const again = normalizeDoc(saved.doc);
  assert.equal(again.scouts[0]?.note, "Pierces");
  assert.equal(again.scouts[0]?.season, 2027);
  assert.equal(again.scouts[0]?.cells.length, 2);
  const updated = applyOp(again, {
    id: "s2",
    fieldId: again.id,
    type: "scout.upsert",
    baseVersion: again.version,
    log: { ...again.scouts[0]!, cells: [...again.scouts[0]!.cells, { r: 1, v: 3 }] },
  });
  assert.equal(updated.ok, true);
  if (!updated.ok) return;
  assert.equal(updated.doc.scouts.length, 1);
  assert.equal(updated.doc.scouts[0]?.cells.length, 3);
  assert.equal(updated.doc.scouts[0]?.note, "Pierces");
  const old = normalizeDoc(grid());
  old.scouts = [{ ...log, id: "old", note: "Flag walk", season: undefined }];
  const kept = normalizeDoc(old);
  assert.equal(kept.scouts[0]?.note, "Flag walk");
  assert.equal(kept.scouts[0]?.season, undefined);
});

test("a book snapshot is acked without being kept, and a failed post stays queued", () => {
  const store = new Map();
  const audit: never[] = [];
  const first = acceptSync({
    id: "op-1",
    collection: "book",
    kind: "upsert",
    payload: { id: "local-book", updatedAt: "2026-11-12T00:00:01.000Z", fields: [{ id: "f", states: ["live"] }] },
  }, store, audit);
  const second = acceptSync({
    id: "op-2",
    collection: "book",
    kind: "upsert",
    payload: { id: "local-book", updatedAt: "2026-11-12T00:00:02.000Z", fields: [{ id: "f", states: ["live", "live"] }] },
  }, store, audit);
  assert.equal(first.status, 200);
  assert.equal(second.status, 200);
  assert.equal(store.size, 0);
  assert.equal(audit.length, 0);
  const slim = slimBookPayload({ activeId: "f", fields: [{ id: "f", name: "STRESS-2", version: 3, states: ["live"] }], ops: [{ id: "paint-1", cells: [{ r: 1 }] }] });
  assert.equal(JSON.stringify(slim).includes("states"), false);
  assert.equal(JSON.stringify(slim).includes("STRESS-2"), true);
  const posted = bodyForPost({
    id: "q1",
    kind: "upsert",
    collection: "book",
    payload: { fields: [{ id: "f", name: "STRESS-2", states: ["x"] }] },
    createdAt: "2026-11-12T00:00:00.000Z",
    attempts: 0,
  });
  assert.equal(JSON.stringify(posted.payload).includes("states"), false);
  const op = enqueue({ collection: "note", kind: "upsert", payload: { id: "keep-me" } });
  bumpAttempts(op.id);
  assert.equal(loadQueue().some((item) => item.id === op.id && item.attempts === 1), true);
  const bad = acceptSync({ collection: "stock", kind: "upsert", payload: { quantity: "nope" } }, store, audit);
  assert.equal(bad.status, 400);
  assert.equal(loadQueue().some((item) => item.id === op.id), true);
  dequeue(op.id);
  assert.equal(loadQueue().some((item) => item.id === op.id), false);
});

test("the vine tray keeps the planted date and the flag map is not Box count", () => {
  const tray = readFileSync(new URL("../../components/field/vine-tray.tsx", import.meta.url), "utf8");
  const history = readFileSync(new URL("./vine-tray.ts", import.meta.url), "utf8");
  assert.match(tray, /className="vn-planted-picker"/);
  assert.match(tray, /aria-label="Planted date"/);
  assert.match(history, /Same as Block/);
  assert.equal(plantedLabel("2026-11-12"), "Nov 12, 2026");
  assert.equal(plantedLabel("2026-11-02"), "Nov 2, 2026");
  const app = readFileSync(new URL("../../components/field/field-app.tsx", import.meta.url), "utf8");
  assert.match(app, /Viewing report:/);
  assert.match(app, /<VineTray/);
  assert.doesNotMatch(app, /<VineSheet/);
  assert.match(app, /placeholder="Flag walk"/);
  assert.match(app, /fieldLabel\(doc\)/);
  const start = app.indexOf("if (opts?.flagTitle)");
  const flagBranch = app.slice(start, app.indexOf("} else {", start));
  assert.doesNotMatch(flagBranch, /setTool\("box"\)/);
  assert.match(flagBranch, /setShowCounts\(false\)/);
  assert.match(flagBranch, /setSelection\(\[\]\)/);
});
