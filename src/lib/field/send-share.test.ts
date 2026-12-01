import assert from "node:assert/strict";
import test from "node:test";
import { allocateSend } from "../stock/fefo.ts";
import { recordReceived } from "../stock/ledger.ts";
import { appliedRead } from "./nutrient-ledger.ts";
import { applyOp } from "./ops.ts";
import { planAcres } from "./math.ts";
import { makeBlockSample } from "./sample.ts";
import {
  acreShares,
  appliedElemental,
  buildApplicationRecords,
  creditOf,
  scopeSummary,
  shareLogNote,
  wholeFieldAllocations,
} from "./season-plan.ts";
import type { FieldDoc, Op } from "./types.ts";

function step(doc: FieldDoc, op: Op): FieldDoc {
  const next = applyOp(doc, op);
  if (!next.ok) throw new Error(`${op.type}: ${next.reason}`);
  return next.doc;
}

function sample(): FieldDoc {
  return makeBlockSample("2026-11-08T12:00:00.000Z");
}

function cabId(doc: FieldDoc): string {
  const cab = doc.varietals.find((item) => item.name === "Cabernet");
  if (!cab) throw new Error("no cabernet");
  return cab.id;
}

test("whole-field shares use Field acres, split by planted vines, and sum to the full send", () => {
  const doc = sample();
  doc.fertilizers = [];
  doc.sprays = [];
  const fieldAcres = scopeSummary(doc, "field").acres;
  const cabAcres = scopeSummary(doc, cabId(doc)).acres;
  assert.equal(fieldAcres, planAcres(doc));
  assert.ok(Math.abs(fieldAcres - 1.82) < 1e-9);
  assert.ok(cabAcres > 0 && cabAcres < fieldAcres);
  const parts = acreShares(doc);
  assert.ok(Math.abs(parts.reduce((sum, row) => sum + row.share, 0) - 1) < 1e-9);
  assert.equal(parts.some((row) => row.varietalId === ""), false);
  const alloc = wholeFieldAllocations(doc, { N: 18.2 }, 40);
  const nitrogen = alloc.reduce((sum, row) => sum + (row.nutrients?.N ?? 0), 0);
  const quantity = alloc.reduce((sum, row) => sum + (row.quantity ?? 0), 0);
  assert.ok(Math.abs(nitrogen - 18.2) < 1e-9);
  assert.ok(Math.abs(quantity - 40) < 1e-9);
  const cab = alloc.find((row) => row.varietalId === cabId(doc));
  const expected = 18.2 * cabAcres / fieldAcres;
  assert.ok(cab);
  assert.ok(Math.abs((cab?.nutrients?.N ?? 0) - expected) < 1e-9);
  assert.equal(cab?.acres, cabAcres);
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
  assert.ok(built.fertilizers.length >= 2);
  assert.ok(built.fertilizers.every((row) => row.varietalId !== ""));
  assert.equal(new Set(built.fertilizers.map((row) => row.lbNPerAcre)).size, 1);
  assert.ok(Math.abs(built.fertilizers.reduce((sum, row) => sum + (row.containers ?? 0), 0) - 1) < 1e-9);
  assert.ok(Math.abs(built.fertilizers.reduce((sum, row) => sum + (row.nutrients?.N ?? 0), 0) - 18.2) < 1e-9);
  let saved = doc;
  for (const entry of built.fertilizers) {
    saved = step(saved, { id: `save-${entry.id}`, fieldId: doc.id, type: "fert.upsert", baseVersion: saved.version, entry });
  }
  assert.equal(saved.fertilizers.length, built.fertilizers.length);
  assert.equal(appliedRead(saved, "soil", "field", "N", 2026).amount, 18.2);
  const read = appliedRead(saved, "soil", cabId(doc), "N", 2026);
  assert.ok(Math.abs(read.amount - expected) < 0.002);
  assert.equal(read.unknown, false);
  const cabLog = saved.fertilizers.find((row) => row.varietalId === cabId(doc));
  assert.ok(cabLog);
  const credit = creditOf(saved, { ...cabLog!, route: "soil" }, cabId(doc));
  assert.equal(credit.estimated, false);
  assert.equal(credit.fromWhole, false);
  assert.equal(shareLogNote(credit, cabId(doc)), "");
  const opened = structuredClone(doc);
  const index = opened.varietalIds.findIndex((id, i) => id && opened.states[i] === "live");
  opened.varietalIds[index] = "";
  assert.ok(acreShares(opened).some((row) => row.varietalId === ""));
});

test("legacy sample compost is estimated, marked est. split, and not rewritten", () => {
  const doc = sample();
  const before = JSON.stringify(doc.fertilizers);
  const row = doc.fertilizers[0]!;
  assert.equal(row.allocations, undefined);
  assert.equal(row.nutrients?.N, 18.2);
  assert.equal(row.note, "Sample data");
  const id = cabId(doc);
  const credit = creditOf(doc, { ...row, route: "soil" }, id);
  assert.equal(credit.estimated, true);
  assert.match(shareLogNote(credit, id), /from Whole field send/);
  assert.match(shareLogNote(credit, id), /est\. split/);
  const fieldCredit = creditOf(doc, { ...row, route: "soil" }, "field");
  assert.equal(fieldCredit.estimated, false);
  assert.equal(shareLogNote(fieldCredit, "field"), "");
  const cab = appliedRead(doc, "soil", id, "N", 2026);
  const field = appliedRead(doc, "soil", "field", "N", 2026);
  assert.equal(field.amount, 18.2);
  const cabShare = scopeSummary(doc, id).acres / scopeSummary(doc, "field").acres;
  assert.ok(Math.abs(cab.amount - 18.2 * cabShare) < 0.06);
  assert.equal(cab.unknown, false);
  assert.equal(JSON.stringify(doc.fertilizers), before);
});

test("stock is deducted once for the full quantity, not once per varietal", () => {
  const opening = recordReceived("compost", 40, "lb");
  const draw = allocateSend("compost", 40, "lb", "evt-soil", [], [opening]);
  assert.equal(draw.short, 0);
  assert.equal(draw.movements.length, 1);
  assert.equal(draw.movements[0]?.type, "Used");
  assert.equal(draw.movements[0]?.quantity, -40);
  assert.equal(draw.movements[0]?.sourceId, "evt-soil");
  const doc = sample();
  doc.fertilizers = [];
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
  assert.ok(built.fertilizers.length > 1);
  assert.ok(Math.abs(built.fertilizers.reduce((sum, row) => sum + (row.nutrients?.N ?? 0), 0) - 18.2) < 1e-9);
});

test("a whole-field row covers a varietal row from the same send", () => {
  const doc = sample();
  const id = cabId(doc);
  const alloc = wholeFieldAllocations(doc, { N: 18.2 }, 40);
  const expected = alloc.find((row) => row.varietalId === id)?.nutrients?.N ?? 0;
  doc.fertilizers = [
    {
      id: "whole", date: "2026-05-01", product: "Compost", lbNPerAcre: 10, varietalId: "", note: "",
      nutrients: { N: 18.2 }, allocations: alloc, eventId: "same",
    },
    {
      id: "cab-row", date: "2026-05-01", product: "Compost", lbNPerAcre: 10, varietalId: id, note: "",
      nutrients: { N: 18.2 }, eventId: "same",
    },
  ];
  assert.equal(appliedRead(doc, "soil", "field", "N", 2026).amount, 18.2);
  assert.ok(Math.abs(appliedRead(doc, "soil", id, "N", 2026).amount - expected) < 1e-9);
});

test("later acreage does not change a stored share, and an override does not move a new send", () => {
  const doc = sample();
  const id = cabId(doc);
  const alloc = wholeFieldAllocations(doc, { N: 18.2 }, 40);
  const frozen = alloc.find((row) => row.varietalId === id)?.nutrients?.N ?? 0;
  doc.fertilizers = [{
    id: "whole", date: "2026-05-01", product: "Compost", lbNPerAcre: 10, varietalId: "", note: "",
    nutrients: { N: 18.2 }, allocations: alloc, eventId: "old",
  }];
  doc.acresOverride = 9;
  assert.equal(appliedRead(doc, "soil", id, "N", 2026).amount, frozen);
  assert.equal(doc.fertilizers[0]?.allocations?.find((row) => row.varietalId === id)?.nutrients?.N, frozen);
  const fresh = wholeFieldAllocations(doc, { N: 18.2 }, 40);
  const freshCab = fresh.find((row) => row.varietalId === id);
  assert.equal(freshCab?.nutrients?.N, frozen);
  const oldAcres = alloc.find((row) => row.varietalId === id)?.acres ?? 0;
  assert.ok(Math.abs((freshCab?.acres ?? 0) - oldAcres * (9 / 1.82)) < 1e-6);
});

test("a foliar whole-field send splits grams and does not move soil", () => {
  const doc = sample();
  doc.fertilizers = [];
  doc.sprays = [];
  const id = cabId(doc);
  const built = buildApplicationRecords({
    eventId: "evt-fol",
    doc,
    route: "foliar",
    date: "2026-05-02",
    varietalIds: [],
    lines: [{ id: "l", productId: "kelp", product: "Kelp", nutrients: { K: 22.7 }, containers: 0.18, quantity: 91, reiHours: 0, phiDays: 0 }],
  });
  assert.equal(built.ok, true);
  if (!built.ok) return;
  let saved = doc;
  for (const spray of built.sprays) {
    saved = step(saved, { id: `spray-${spray.id}`, fieldId: doc.id, type: "spray.upsert", baseVersion: saved.version, spray });
  }
  assert.equal(saved.sprays.length, built.sprays.length);
  assert.ok(saved.sprays.length > 1);
  assert.equal(appliedRead(saved, "soil", "field", "N", 2026).amount, 0);
  assert.equal(appliedRead(saved, "soil", id, "N", 2026).amount, 0);
  assert.equal(appliedElemental(saved, "field", "N", 2026).lb, 0);
  assert.ok(Math.abs(appliedRead(saved, "foliar", "field", "K", 2026).amount - 22.7) < 1e-6);
  const expected = 22.7 * scopeSummary(saved, id).acres / scopeSummary(saved, "field").acres;
  assert.ok(Math.abs(appliedRead(saved, "foliar", id, "K", 2026).amount - expected) < 0.002);
});

test("editing or deleting the send changes every share together", () => {
  const doc = sample();
  doc.fertilizers = [];
  const first = wholeFieldAllocations(doc, { N: 18.2 }, 40);
  const entry = {
    id: "one", date: "2026-05-01", product: "Compost", lbNPerAcre: 10, varietalId: "", note: "",
    nutrients: { N: 18.2 }, allocations: first, eventId: "evt", containers: 1,
  };
  let saved = step(doc, { id: "a", fieldId: doc.id, type: "fert.upsert", baseVersion: doc.version, entry });
  assert.equal(saved.fertilizers.length, 1);
  assert.equal(saved.fertilizers[0]?.allocations?.length, first.length);
  doc.acresOverride = 4;
  const next = wholeFieldAllocations(doc, { N: 9 }, 20);
  saved = step(saved, {
    id: "b", fieldId: doc.id, type: "fert.upsert", baseVersion: saved.version,
    entry: { ...entry, nutrients: { N: 9 }, allocations: next, containers: 1 },
  });
  assert.equal(saved.fertilizers.length, 1);
  assert.equal(saved.fertilizers[0]?.nutrients?.N, 9);
  assert.equal(saved.fertilizers[0]?.allocations?.length, next.length);
  assert.equal(appliedRead(saved, "soil", "field", "N", 2026).amount, 9);
  saved = step(saved, { id: "c", fieldId: doc.id, type: "fert.delete", baseVersion: saved.version, entryId: "one" });
  assert.equal(saved.fertilizers.length, 0);
  assert.equal(appliedRead(saved, "soil", "field", "N", 2026).amount, 0);
  assert.equal(appliedRead(saved, "soil", cabId(doc), "N", 2026).amount, 0);
});
