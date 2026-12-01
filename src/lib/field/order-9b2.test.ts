import assert from "node:assert/strict";
import test from "node:test";
import { blankField } from "./doc.ts";
import { foldChunkAcks, paintWireChunks, appliedOpRepeat, collapsePaintChunks, PAINT_CHUNK } from "./paint-chunks.ts";
import type { CellState, FieldDoc, Op } from "./types.ts";

function field(rows: number, vines: number): FieldDoc {
  return blankField({
    id: "r5",
    name: "R5 Test",
    rows,
    vinesPerRow: vines,
    vineFt: 6,
    rowFt: 10,
    headlandFt: 0,
    lat: null,
    lon: null,
    weatherZip: null,
    now: "2026-11-15T05:00:00.000Z",
  });
}

function cellsOf(rows: number, vines: number, state: CellState) {
  const cells = [];
  for (let r = 1; r <= rows; r += 1) {
    for (let v = 1; v <= vines; v += 1) cells.push({ r, v, state, before: "vacant" as const });
  }
  return cells;
}

function paint(doc: FieldDoc, count = doc.rows * doc.vinesPerRow): Extract<Op, { type: "paint" }> {
  return {
    id: "box",
    clientId: "box",
    fieldId: doc.id,
    type: "paint",
    baseVersion: doc.version,
    cells: cellsOf(doc.rows, doc.vinesPerRow, "dead").slice(0, count),
  };
}

test("14,400 cells chunk into 12 stable ids, and acks 0 to 4 leave 5 to 11", () => {
  assert.equal(PAINT_CHUNK, 1200);
  const doc = field(120, 120);
  const op = paint(doc);
  assert.equal(op.cells.length, 14400);
  const first = paintWireChunks(op);
  const again = paintWireChunks({ ...op, cells: [...op.cells].reverse() });
  assert.equal(first.length, 12);
  assert.deepEqual(first.map((chunk) => chunk.id), again.map((chunk) => chunk.id));
  assert.deepEqual(first.map((chunk) => chunk.clientId), again.map((chunk) => chunk.clientId));
  assert.deepEqual(first.map((chunk) => chunk.id), Array.from({ length: 12 }, (_, index) => `box:${index}/12`));
  assert.deepEqual(first.map((chunk) => chunk.clientId), Array.from({ length: 12 }, (_, index) => `box:${index}/12`));
  assert.equal(new Set(first.map((chunk) => chunk.clientId)).size, 12);
  for (const chunk of first) assert.ok(chunk.cells.length <= 1200);
  assert.equal(first.reduce((sum, chunk) => sum + chunk.cells.length, 0), 14400);
  assert.deepEqual(first[0]?.cells[0], { r: 1, v: 1 });
  assert.equal(first[0]?.state, "dead");
  assert.equal(first[0]?.before, "vacant");
  assert.equal("state" in (first[0]?.cells[0] ?? {}), false);
  assert.equal("before" in (first[0]?.cells[0] ?? {}), false);
  assert.equal(first[0] && "ackedChunks" in first[0], false);
  const body = JSON.stringify(first[0]).length;
  assert.ok(body < 120_000 && body > 8_000, `chunk body ${body}`);

  const acked = first.slice(0, 5).map((chunk) => chunk.id);
  const rest = paintWireChunks({ ...op, ackedChunks: acked });
  assert.deepEqual(rest.map((chunk) => chunk.id), first.slice(5).map((chunk) => chunk.id));
  assert.equal(rest[0]?.id, "box:5/12");
  assert.equal(rest.at(-1)?.id, "box:11/12");

  let queued = op;
  const sent: string[] = [];
  for (let n = 0; n < 20 && paintWireChunks(queued).length > 0; n += 1) {
    const chunk = paintWireChunks(queued)[0]!;
    sent.push(chunk.id);
    queued = { ...queued, ackedChunks: [...(queued.ackedChunks ?? []), chunk.id] };
  }
  assert.deepEqual(sent, first.map((chunk) => chunk.id));
  const after = foldChunkAcks([paint(doc)], acked, []);
  assert.equal(after.length, 1);
  assert.deepEqual(after[0] && after[0].type === "paint" ? after[0].ackedChunks : [], acked);
  assert.equal(after[0] && after[0].type === "paint" ? after[0].cells.length : 0, 14400);
  const done = foldChunkAcks(after, first.slice(5).map((chunk) => chunk.id), []);
  assert.deepEqual(done, []);
});

test("a duplicate paint chunk is applied once", () => {
  const doc = field(120, 120);
  const chunks = paintWireChunks(paint(doc));
  const store = new Map<string, { op_id: string; status: string }>();
  const send = (id: string, clientId: string) => {
    const existing = [...store.values()].filter((row) => row.op_id === id || (clientId !== "" && row.op_id === clientId));
    if (appliedOpRepeat(existing, id, clientId, false)) return "skipped";
    store.set(id, { op_id: id, status: "applied" });
    if (clientId && clientId !== id) store.set(clientId, { op_id: clientId, status: "applied" });
    return "wrote";
  };
  const chunk = chunks[0]!;
  assert.equal(send(chunk.id, chunk.clientId ?? ""), "wrote");
  assert.equal(send(chunk.id, chunk.clientId ?? ""), "skipped");
  assert.equal([...store.keys()].filter((id) => id === chunk.id).length, 1);
  const next = chunks[1]!;
  assert.equal(send(next.id, next.clientId ?? ""), "wrote");
  assert.equal(appliedOpRepeat([{ op_id: "box:0/12", status: "applied" }], "box:1/12", "box:0/12", false), true);
  assert.notEqual(chunk.clientId, next.clientId);

  const other: Op = { id: "labor", fieldId: doc.id, type: "field.meta", patch: { name: "R5 Test" }, baseVersion: 1 };
  const kept = foldChunkAcks([paint(doc), other], [chunk.id], []);
  assert.equal(kept.length, 2);
  assert.equal(kept[1]?.id, "labor");
});

test("chunked history is one painted line, and other edits still group by the minute", () => {
  const chunks = Array.from({ length: 12 }, (_, index) => ({
    op_id: `box:${index}/12`,
    actor_name: "Jordin",
    summary: "Painted 1200 vines",
    created_at: "2026-11-15 05:00:00+00",
  }));
  const between = {
    op_id: "note",
    actor_name: "Jordin",
    summary: "Updated field info",
    created_at: "2026-11-15 05:00:10+00",
  };
  const collapsed = collapsePaintChunks([chunks[0]!, between, ...chunks.slice(1)]);
  assert.equal(collapsed.length, 2);
  assert.equal(collapsed[0]?.summary, "Painted 14,400 vines");
  assert.equal(collapsed[0]?.op_id, "box");
  assert.equal(collapsed[1]?.summary, "Updated field info");
  const plain = collapsePaintChunks([
    { op_id: "a", summary: "Updated field info", created_at: "2026-11-15T05:00:00.000Z" },
    { op_id: "b", summary: "Updated field info", created_at: "2026-11-15T05:00:20.000Z" },
  ]);
  assert.equal(plain.length, 2);
  assert.equal(plain[0]?.summary, "Updated field info");
});
