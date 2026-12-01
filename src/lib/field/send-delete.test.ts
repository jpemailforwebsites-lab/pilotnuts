import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { agendaOn, sprayPhiEnd, sprayReiEnd } from "./agenda.ts";
import { fieldToJson } from "./csv.ts";
import { normalizeDoc } from "./doc.ts";
import { sprayCsv } from "./export-sheet.ts";
import { appliedRead } from "./nutrient-ledger.ts";
import { applyOp, replay } from "./ops.ts";
import { makeBlockSample } from "./sample.ts";
import { planLeft } from "./season-plan.ts";
import { buildApplicationRecords, scopeSummary } from "./season-plan.ts";
import { deleteSendOps, sendStockIds } from "./send-delete.ts";
import { filterTimeline, timelineRows, timelineTotals } from "./timeline.ts";
import type { FieldDoc, LaborEntry, Op } from "./types.ts";
import { allocateSend } from "../stock/fefo.ts";
import { dropSendEntries, forgetSendStock, onHandByLot, recordReceived, recordUsed, type Lot } from "../stock/ledger.ts";

function step(doc: FieldDoc, op: Op): FieldDoc {
  const next = applyOp(doc, op);
  if (!next.ok) throw new Error(`${op.type}: ${next.reason}`);
  return next.doc;
}

function cabId(doc: FieldDoc): string {
  const cab = doc.varietals.find((item) => item.name === "Cabernet");
  if (!cab) throw new Error("no cabernet");
  return cab.id;
}

function lot(id: string, productId: string, unit: string, qty: number): Lot {
  return {
    id,
    productId,
    lotNumber: id,
    expiry: "2027-06-01",
    supplierId: null,
    locationId: null,
    costTotal: null,
    costPerUnit: null,
    receivedQty: qty,
    unit,
    receivedDate: "2026-01-02",
  };
}

function memory() {
  const store = new Map<string, string>();
  const localStorage = {
    getItem: (key: string) => (store.has(key) ? store.get(key)! : null),
    setItem: (key: string, value: string) => { store.set(key, String(value)); },
    removeItem: (key: string) => { store.delete(key); },
    clear: () => { store.clear(); },
    key: (index: number) => [...store.keys()][index] ?? null,
    get length() { return store.size; },
  };
  Object.defineProperty(globalThis, "localStorage", { value: localStorage, configurable: true });
  Object.defineProperty(globalThis, "window", {
    value: { localStorage, dispatchEvent: () => true },
    configurable: true,
  });
}

function counts(doc: FieldDoc) {
  const rows = timelineRows(doc, "field", 2026);
  const sends = filterTimeline(rows, "send");
  return { sends: sends.length, label: timelineTotals(rows).sends };
}

test("deleting a soil send puts the lot, Plan, and Data counts back", () => {
  const doc = makeBlockSample("2026-11-08T12:00:00.000Z");
  doc.fertilizers = [];
  doc.sprays = [];
  const labor: LaborEntry = { id: "hours", date: "2026-05-02", task: "Spread", crew: 1, workers: "", hours: 2, category: "fertilizer" };
  doc.labor = [labor];
  const cab = cabId(doc);
  const priorField = appliedRead(doc, "soil", "field", "N", 2026).amount;
  const priorCab = appliedRead(doc, "soil", cab, "N", 2026).amount;
  const priorLeft = planLeft(20, priorField);
  const priorCounts = counts(doc);
  const priorFoliar = appliedRead(doc, "foliar", "field", "K", 2026).amount;
  const fishLot = lot("lot-compost", "compost", "lb", 40);
  const opening = recordReceived("compost", 40, "lb", fishLot.id);
  const kept = recordUsed("gypsum", 1, "lb", "other-send");
  const priorLedger = [opening, kept];
  const priorHand = onHandByLot(priorLedger, fishLot.id);
  const built = buildApplicationRecords({
    eventId: "evt-soil",
    doc,
    route: "soil",
    date: "2026-05-01",
    varietalIds: [],
    lines: [{ id: "l", productId: "compost", product: "Compost", nutrients: { N: 18.2 }, containers: 1, quantity: 40, reiHours: 0, phiDays: 0 }],
  });
  assert.equal(built.ok, true);
  if (!built.ok) return;
  const entry = built.fertilizers[0]!;
  let saved = step(doc, { id: "save", fieldId: doc.id, type: "fert.upsert", baseVersion: doc.version, entry });
  const laborHeld = JSON.stringify(saved.labor);
  const other = makeBlockSample("2026-11-08T12:00:00.000Z");
  other.id = "other-field";
  other.fertilizers = [];
  other.sprays = [];
  other.fertilizers = [{ ...entry, id: "other-row", nutrients: { N: 4 }, allocations: undefined, varietalId: "" }];
  const draw = allocateSend("compost", 40, "lb", "evt-soil", [fishLot], priorLedger);
  assert.equal(draw.short, 0);
  const ledger = [...priorLedger, ...draw.movements];
  assert.ok(appliedRead(saved, "soil", "field", "N", 2026).amount > priorField);
  assert.ok(Math.abs(appliedRead(saved, "soil", cab, "N", 2026).amount - 18.2 * scopeSummary(saved, cab).acres / scopeSummary(saved, "field").acres) < 0.06);
  const books = [saved, other];
  const ids = sendStockIds(books, "soil", "evt-soil");
  const ops = deleteSendOps(books, "soil", "evt-soil");
  assert.equal(ops.length, 2);
  for (const op of ops) {
    if (op.fieldId === saved.id) saved = step(saved, op);
    else other.fertilizers = step(other, op).fertilizers, other.droppedSends = step(other, op).droppedSends;
  }
  const rest = dropSendEntries(ledger, ids);
  assert.equal(saved.fertilizers.length, 0);
  assert.equal(other.fertilizers.length, 0);
  assert.equal(appliedRead(saved, "soil", "field", "N", 2026).amount, priorField);
  assert.equal(appliedRead(saved, "soil", cab, "N", 2026).amount, priorCab);
  assert.deepEqual(planLeft(20, appliedRead(saved, "soil", "field", "N", 2026).amount), priorLeft);
  assert.equal(appliedRead(saved, "foliar", "field", "K", 2026).amount, priorFoliar);
  assert.deepEqual(counts(saved), priorCounts);
  assert.equal(onHandByLot(rest, fishLot.id), priorHand);
  assert.equal(rest.some((row) => row.sourceId === "evt-soil"), false);
  assert.equal(rest.some((row) => row.sourceId === "other-send"), true);
  assert.equal(fishLot.receivedQty, 40);
  assert.equal(JSON.stringify(saved.labor), laborHeld);
  const exported = JSON.parse(fieldToJson(saved)) as FieldDoc;
  assert.equal(exported.fertilizers.length, 0);
  assert.equal(exported.fertilizers.some((row) => row.id === entry.id), false);
});

test("deleting a foliar send puts the lot, Plan, REI, and export back", () => {
  const doc = makeBlockSample("2026-11-08T12:00:00.000Z");
  doc.fertilizers = [];
  doc.sprays = [];
  const cab = cabId(doc);
  const priorField = appliedRead(doc, "foliar", "field", "K", 2026).amount;
  const priorCab = appliedRead(doc, "foliar", cab, "K", 2026).amount;
  const priorSoil = appliedRead(doc, "soil", "field", "N", 2026).amount;
  const priorLeft = planLeft(30, priorField);
  const priorCounts = counts(doc);
  const fishLot = lot("lot-fish", "fish", "gal", 1);
  const opening = recordReceived("fish", 1, "gal", fishLot.id);
  const built = buildApplicationRecords({
    eventId: "evt-fol",
    doc,
    route: "foliar",
    date: "2026-06-02",
    varietalIds: [],
    lines: [{ id: "l", productId: "fish", product: "Fish", nutrients: { K: 22.7 }, containers: 0.1, quantity: 0.1, reiHours: 24, phiDays: 7 }],
  });
  assert.equal(built.ok, true);
  if (!built.ok) return;
  const spray = built.sprays[0]!;
  assert.equal(spray.reiHours, 24);
  assert.equal(spray.phiDays, 7);
  let saved = step(doc, { id: "spray", fieldId: doc.id, type: "spray.upsert", baseVersion: doc.version, spray });
  const draw = allocateSend("fish", 0.1, "gal", "evt-fol", [fishLot], [opening]);
  assert.equal(draw.short, 0);
  assert.equal(draw.movements[0]?.lotId, fishLot.id);
  assert.equal(draw.movements[0]?.quantity, -0.1);
  const ledger = [opening, ...draw.movements];
  assert.ok(Math.abs(onHandByLot(ledger, fishLot.id) - 0.9) < 1e-9);
  const reiDay = sprayReiEnd(saved.sprays[0]!).date;
  const phiDay = sprayPhiEnd(saved.sprays[0]!);
  assert.ok(agendaOn(saved, saved.sprays[0]!.date).some((item) => item.kind === "spray" && item.title === "Fish"));
  assert.ok(agendaOn(saved, reiDay).some((item) => item.id.startsWith("rei:")));
  assert.ok(agendaOn(saved, phiDay).some((item) => item.kind === "phi"));
  assert.match(sprayCsv(saved, "field", { start: "2026-01-01", end: "2026-12-31" }), /Fish/);
  const ids = sendStockIds([saved], "foliar", "evt-fol");
  const ops = deleteSendOps([saved], "foliar", "evt-fol");
  assert.equal(ops.length, 1);
  assert.equal(ops[0]?.type, "spray.delete");
  for (const op of ops) saved = step(saved, op);
  const rest = dropSendEntries(ledger, ids);
  assert.equal(saved.sprays.length, 0);
  assert.equal(appliedRead(saved, "foliar", "field", "K", 2026).amount, priorField);
  assert.equal(appliedRead(saved, "foliar", cab, "K", 2026).amount, priorCab);
  assert.deepEqual(planLeft(30, appliedRead(saved, "foliar", "field", "K", 2026).amount), priorLeft);
  assert.equal(appliedRead(saved, "soil", "field", "N", 2026).amount, priorSoil);
  assert.deepEqual(counts(saved), priorCounts);
  assert.equal(onHandByLot(rest, fishLot.id), 1);
  assert.equal(rest.some((row) => row.sourceId === "evt-fol"), false);
  assert.equal(agendaOn(saved, "2026-06-02").some((item) => item.kind === "spray"), false);
  assert.equal(agendaOn(saved, reiDay).some((item) => item.id.startsWith("rei:")), false);
  assert.equal(agendaOn(saved, phiDay).some((item) => item.kind === "phi"), false);
  assert.doesNotMatch(sprayCsv(saved, "field", { start: "2026-01-01", end: "2026-12-31" }), /Fish/);
  const exported = JSON.parse(fieldToJson(saved)) as FieldDoc;
  assert.equal(exported.sprays.some((row) => row.product === "Fish"), false);
});

test("cancel keeps the send, and a second device cannot put it back", () => {
  memory();
  const doc = makeBlockSample("2026-11-08T12:00:00.000Z");
  doc.fertilizers = [];
  doc.sprays = [];
  const built = buildApplicationRecords({
    eventId: "evt-soil",
    doc,
    route: "soil",
    date: "2026-05-01",
    varietalIds: [],
    lines: [{ id: "l", productId: "compost", product: "Compost", nutrients: { N: 18.2 }, containers: 1, quantity: 40, reiHours: 0, phiDays: 0 }],
  });
  assert.equal(built.ok, true);
  if (!built.ok) return;
  const entry = built.fertilizers[0]!;
  const upsert: Op = { id: "save", fieldId: doc.id, type: "fert.upsert", baseVersion: doc.version, entry };
  const saved = step(doc, upsert);
  const page = readFileSync(new URL("../../components/field/send-sheet.tsx", import.meta.url), "utf8");
  const ask = page.slice(page.indexOf('className="sd-delete"'));
  assert.match(ask, /Delete this send\? Stock and Plan credit will be put back\./);
  assert.match(ask, /setAsk\(false\)\}>Cancel/);
  assert.doesNotMatch(ask.slice(0, ask.indexOf(">Cancel")), /remove\(/);
  assert.match(ask, /onClick=\{remove\}>Delete/);
  const opening = recordReceived("compost", 40, "lb", "lot-compost");
  const draw = allocateSend("compost", 40, "lb", "evt-soil", [], [opening]);
  localStorage.setItem("fieldview.stock.ledger.v1", JSON.stringify([opening, ...draw.movements]));
  const ops = deleteSendOps([saved], "soil", "evt-soil");
  const removed = replay(saved, ops).doc;
  if (!removed) throw new Error("replay failed");
  assert.equal(removed.fertilizers.length, 0);
  const again = applyOp(removed, { ...upsert, id: "stale" });
  assert.equal(again.ok, true);
  if (!again.ok) return;
  assert.equal(again.doc.fertilizers.length, 0);
  const queued = replay(doc, [upsert, ...ops, { ...upsert, id: "later" }]).doc;
  assert.equal(queued?.fertilizers.length, 0);
  const pasted = normalizeDoc({ ...again.doc, fertilizers: [entry] });
  assert.equal(pasted.fertilizers.length, 0);
  assert.ok(pasted.droppedSends?.some((row) => row.id === entry.id || row.id === "evt-soil"));
  const stock = forgetSendStock(sendStockIds([saved], "soil", "evt-soil"));
  assert.equal(stock.some((row) => row.sourceId === "evt-soil"), false);
  assert.equal(onHandByLot(stock, "lot-compost"), 40);
  assert.equal(saved.fertilizers.length, 1);
});
