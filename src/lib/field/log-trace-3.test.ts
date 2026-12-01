import assert from "node:assert/strict";
import test from "node:test";
import { budgetBar } from "./budget-bar.ts";
import { budgetRow } from "./budget.ts";

test("LT3 nothing applied: the bar is empty and only the Expected tick shows", () => {
  const row = budgetRow("soil", 0.25, "P", 1.82, 0);
  const bar = budgetBar({ ...row, send: 0 });
  assert.equal(bar.fillPct, 0);
  assert.equal(bar.sendPct, 0);
  assert.equal(bar.tickPct, 25);
});

test("LT3 applied fills to Applied over Cap; the tick stays at Expected", () => {
  const row = budgetRow("soil", 0.25, "N", 1.82, 18.2);
  const bar = budgetBar({ ...row, send: 0 });
  assert.equal(Math.round(bar.fillPct * 1000) / 1000, 33.333);
  assert.equal(bar.tickPct, 25);
});

test("LT3 a picked send with nothing applied draws only the send segment from 0", () => {
  const bar = budgetBar({ applied: 0, expected: 10, cap: 40, send: 8 });
  assert.equal(bar.fillPct, 0);
  assert.equal(bar.sendPct, 20);
  assert.equal(bar.tickPct, 25);
});

test("LT3 Cap 0 draws nothing and over-Cap clamps at 100", () => {
  assert.deepEqual(budgetBar({ applied: 5, expected: 0, cap: 0, send: 3 }), { fillPct: 0, sendPct: 0, tickPct: 0 });
  assert.equal(budgetBar({ applied: 90, expected: 10, cap: 40, send: 0 }).fillPct, 100);
});
