import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { blankField, normalizeDoc } from "./doc.ts";
import { appliedRead } from "./nutrient-ledger.ts";
import { applyOp, foldScoutOps, replay } from "./ops.ts";
import { makeBlockSample } from "./sample.ts";
import { buildApplicationRecords, nutrientEffect } from "./season-plan.ts";
import { sendNoteWithUser, userSendNote } from "./send-record.ts";
import { deleteSendOps, sendStockIds } from "./send-delete.ts";
import { timelineRows } from "./timeline.ts";
import type { FieldDoc, Op, ScoutLog } from "./types.ts";
import { allocateSend } from "../stock/fefo.ts";
import { onHandByLot, recordReceived, type Lot } from "../stock/ledger.ts";

const NOW = "2026-11-11T15:04:00.000Z";

function read(path: string): string {
  return readFileSync(new URL(path, import.meta.url), "utf8");
}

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
    resolvedAt: null,
    resolvedNote: null,
    ...partial,
  };
}

function step(doc: FieldDoc, op: Op): FieldDoc {
  const next = applyOp(doc, op);
  if (!next.ok) throw new Error(`${op.type}: ${next.reason}`);
  return next.doc;
}

test("create, delete, undo, delete again, reload, and the issue is gone", () => {
  const created = scout({ id: "zz", date: "2026-11-08", title: "ZZTEST", note: "check the line" });
  const base = field();
  const up: Op = { id: "c", fieldId: "f", type: "scout.upsert", baseVersion: 0, log: created };
  const del: Op = { id: "d", fieldId: "f", type: "scout.delete", baseVersion: 0, logId: "zz" };
  const back: Op = { id: "u", fieldId: "f", type: "scout.upsert", baseVersion: 0, log: created };
  const del2: Op = { id: "d2", fieldId: "f", type: "scout.delete", baseVersion: 0, logId: "zz" };
  const undone = replay(base, [up, del, back]).doc;
  assert.equal(undone?.scouts.find((item) => item.id === "zz")?.note, "check the line");
  const ops = [up, del, back, del2];
  const live = replay(base, ops).doc;
  if (!live) throw new Error("replay failed");
  const reloaded = normalizeDoc(JSON.parse(JSON.stringify(foldScoutOps(live, ops, live))));
  assert.equal(reloaded.scouts.some((item) => item.id === "zz"), false);
  const sheet = read("../../components/field/labor-sheet.tsx");
  assert.match(sheet, /Delete this issue\?/);
  assert.match(sheet, /canWrite \?/);
  const home = read("../../components/field/focus.tsx");
  assert.match(home, /log\.note\?\.trim\(\) \? <small>\{log\.note\.trim\(\)\}<\/small>/);
  assert.match(home, /Delete this send\? Stock and Plan credit will be put back\./);
});

test("0.1 lb calcium nitrate delete returns stock and Plan, and undo puts both back", () => {
  const doc = makeBlockSample("2026-11-08T12:00:00.000Z");
  doc.fertilizers = [];
  doc.sprays = [];
  const effect = nutrientEffect({
    form: "dry",
    unit: "lb",
    amount: 0.1,
    density: null,
    analysis: { N: 15.5, Ca: 19 },
    pkBasis: "elemental",
    route: "soil",
  });
  assert.equal(effect.unresolved.length, 0);
  const priorN = appliedRead(doc, "soil", "field", "N", 2026).amount;
  const priorCa = appliedRead(doc, "soil", "field", "Ca", 2026).amount;
  const lot: Lot = {
    id: "lot-cal",
    productId: "calcium-nitrate",
    lotNumber: "lot-cal",
    expiry: "2027-06-01",
    supplierId: null,
    locationId: null,
    costTotal: null,
    costPerUnit: null,
    receivedQty: 2,
    unit: "lb",
    receivedDate: "2026-01-02",
  };
  const opening = recordReceived("calcium-nitrate", 2, "lb", lot.id);
  const priorHand = onHandByLot([opening], lot.id);
  const built = buildApplicationRecords({
    eventId: "evt-cal",
    doc,
    route: "soil",
    date: "2026-05-01",
    varietalIds: [],
    lines: [{
      id: "cal",
      productId: "calcium-nitrate",
      product: "Calcium nitrate",
      nutrients: effect.nutrients,
      containers: 0.1 / 50,
      quantity: 0.1,
      reiHours: 0,
      phiDays: 0,
    }],
  });
  assert.equal(built.ok, true);
  if (!built.ok) return;
  const entry = { ...built.fertilizers[0]!, note: sendNoteWithUser(built.fertilizers[0]!.note, "end of row") };
  const saved = step(doc, { id: "save", fieldId: doc.id, type: "fert.upsert", baseVersion: doc.version, entry });
  const sentN = appliedRead(saved, "soil", "field", "N", 2026).amount;
  const sentCa = appliedRead(saved, "soil", "field", "Ca", 2026).amount;
  assert.notEqual(sentCa, priorCa);
  const draw = allocateSend("calcium-nitrate", 0.1, "lb", "evt-cal", [lot], [opening]);
  assert.equal(draw.short, 0);
  const ledger = [opening, ...draw.movements];
  const afterHand = onHandByLot(ledger, lot.id);
  assert.notEqual(afterHand, priorHand);
  const ids = sendStockIds([saved], "soil", "evt-cal");
  let removed = saved;
  for (const op of deleteSendOps([saved], "soil", "evt-cal")) removed = step(removed, op);
  const rest = ledger.filter((row) => !ids.includes(row.sourceId ?? ""));
  assert.equal(removed.fertilizers.length, 0);
  assert.equal(appliedRead(removed, "soil", "field", "N", 2026).amount, priorN);
  assert.equal(appliedRead(removed, "soil", "field", "Ca", 2026).amount, priorCa);
  assert.equal(onHandByLot(rest, lot.id), priorHand);
  const undone = step(removed, { id: "undo", fieldId: doc.id, type: "fert.upsert", baseVersion: removed.version, entry, releaseDrop: true });
  const restored = [...rest, ...draw.movements];
  assert.equal(appliedRead(undone, "soil", "field", "N", 2026).amount, sentN);
  assert.equal(appliedRead(undone, "soil", "field", "Ca", 2026).amount, sentCa);
  assert.equal(onHandByLot(restored, lot.id), afterHand);
  assert.equal(userSendNote(undone.fertilizers[0]?.note), "end of row");
  const data = timelineRows(undone, "field", 2026).find((row) => row.type === "send");
  assert.match(data?.sub ?? "", /end of row/);
});

test("a 60 minute water run stays after reload and a delete removes it", () => {
  const doc = makeBlockSample("2026-11-08T12:00:00.000Z");
  const valve = doc.valves.find((item) => !item.deletedAt);
  if (!valve) throw new Error("sample field has no valve");
  const run = { id: "run-60", valveId: valve.id, date: "2026-06-02", time: "06:00", minutes: 60, status: "ran" as const, note: "" };
  const saved = step(doc, { id: "log", fieldId: doc.id, type: "run.upsert", baseVersion: doc.version, run });
  const reloaded = normalizeDoc(JSON.parse(JSON.stringify(saved)));
  assert.equal(reloaded.runs.some((item) => item.id === "run-60" && item.minutes === 60), true);
  assert.equal(timelineRows(reloaded, "field", 2026).some((row) => row.id === "water:run-60"), true);
  const gone = step(reloaded, { id: "drop", fieldId: doc.id, type: "run.delete", baseVersion: reloaded.version, runId: "run-60" });
  assert.equal(gone.runs.some((item) => item.id === "run-60"), false);
  const back = step(gone, { id: "undo-run", fieldId: doc.id, type: "run.upsert", baseVersion: gone.version, run });
  assert.equal(back.runs.some((item) => item.id === "run-60" && item.minutes === 60), true);
  const panel = read("../../components/field/water-panel.tsx");
  assert.match(panel, /View only\. An editor can log a run\./);
  assert.match(panel, /Create valve/);
  assert.match(panel, /saveRecord\.current/);
  assert.match(panel, /Delete this run\?/);
  assert.match(panel, /canWrite/);
});

test("an optional apply note is stored, and a lab delete stays on the list", () => {
  const note = sendNoteWithUser("Broadcast · 0.1 lb total · Field", "end of row");
  assert.match(note, /Note: end of row/);
  assert.equal(userSendNote(note), "end of row");
  assert.equal(sendNoteWithUser("Broadcast · credit", "   "), "Broadcast · credit");
  const apply = read("../../components/apply/ApplyComposer.tsx");
  assert.match(apply, /aria-label="Note"/);
  assert.match(apply, /sendNoteWithUser/);
  const sheet = read("../../components/field/send-sheet.tsx");
  assert.match(sheet, /userSendNote/);
  const plan = read("../../components/field/plan-screen.tsx");
  const deleted = plan.slice(plan.indexOf("onDeleted={(report)"));
  assert.match(deleted, /setPage\(reportFrom === "plan" \? "plan" : "tests"\)/);
  assert.doesNotMatch(deleted.slice(0, deleted.indexOf("setTick")), /setPage\("jar"\)/);
  assert.equal(plan.includes("<h2>Jar texture</h2>"), false);
});
