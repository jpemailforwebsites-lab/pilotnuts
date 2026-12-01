import test from "node:test";
import assert from "node:assert/strict";
import { sameStockBody, unionById, mergeBooks, bookFromRecords, type StockBook, type StockRecord } from "./merge.ts";
import type { StockBottle } from "../field/stock.ts";

// QF-9: identical payloads never raise a conflict. Null vs missing deletedAt, jsonb key order,
// and updated_at::text style stamps that parse to the same instant are the same body.

const baseBottle = {
  id: "qa-potash",
  name: "QA Potash",
  form: "dry",
  onHand: 0,
  unit: "lb",
  notes: "Route: soil",
  updatedAt: "2026-11-25T20:48:17.000Z",
} as StockBottle;

test("sameStockBody true for deletedAt null vs missing and key reorder", () => {
  const local = { ...baseBottle }; // no deletedAt
  const echo = { notes: "Route: soil", unit: "lb", onHand: 0, form: "dry", name: "QA Potash", id: "qa-potash", deletedAt: null, updatedAt: "2026-11-25 20:48:17+00" };
  assert.equal(sameStockBody(local, echo), true);
});

test("unionById / mergeBooks produce 0 conflicts for server echo", () => {
  const local: StockBottle = { ...baseBottle };
  const remoteRecord: StockRecord = {
    id: "qa-potash",
    kind: "bottle",
    updatedAt: "2026-11-25 20:48:17+00",
    deletedAt: null,
    body: { notes: "Route: soil", unit: "lb", onHand: 0, form: "dry", name: "QA Potash", id: "qa-potash", updatedAt: "2026-11-25 20:48:17+00" },
  };
  const remoteBook = bookFromRecords([remoteRecord]);
  const localBook: StockBook = { movements: [], lots: [], bottles: [local] };
  const merged = mergeBooks(localBook, remoteBook);
  assert.equal(merged.conflicts.length, 0);
  const union = unionById([local], remoteBook.bottles);
  assert.equal(union.conflicts.length, 0);
});

test("equal clock time and only deletedAt null vs missing: 0 conflicts", () => {
  const local: StockBottle = { ...baseBottle, updatedAt: "2026-11-25T20:48:17.000Z" };
  const remote: StockBottle = { ...baseBottle, deletedAt: null, updatedAt: "2026-11-25T20:48:17.000Z" };
  const result = unionById([local], [remote]);
  assert.equal(result.conflicts.length, 0);
  assert.equal(sameStockBody(local, remote), true);
});

test("real edit (different onHand or notes) still conflicts", () => {
  const local: StockBottle = { ...baseBottle, onHand: 0 };
  const remote: StockBottle = { ...baseBottle, onHand: 5, deletedAt: null };
  const result = unionById([local], [remote]);
  assert.equal(result.conflicts.length, 1);
  assert.equal(sameStockBody(local, remote), false);

  const notesLocal = { ...baseBottle, notes: "Route: soil" };
  const notesRemote = { ...baseBottle, notes: "Route: foliar", deletedAt: null };
  assert.equal(unionById([notesLocal], [notesRemote]).conflicts.length, 1);
});

test("cleanup drops identical-payload conflict row, keeps real difference", () => {
  const identical = {
    recordId: "qa-potash",
    collection: "stock-bottle",
    local: { value: { ...baseBottle }, updatedAt: "2026-11-25T20:48:17.000Z", author: "This device" },
    remote: { value: { ...baseBottle, deletedAt: null, updatedAt: "2026-11-25 20:48:17+00" }, updatedAt: "2026-11-25 20:48:17+00", author: "Another device" },
  };
  const real = {
    recordId: "other",
    collection: "stock-bottle",
    local: { value: { ...baseBottle, onHand: 0 }, updatedAt: "2026-11-25T20:48:17.000Z", author: "This device" },
    remote: { value: { ...baseBottle, onHand: 10, deletedAt: null }, updatedAt: "2026-11-25T20:48:18.000Z", author: "Another device" },
  };
  const rows = [identical, real];
  const next = rows.filter((row) => !sameStockBody(row.local.value, row.remote.value));
  assert.equal(next.length, 1);
  assert.equal(next[0].recordId, "other");
});
