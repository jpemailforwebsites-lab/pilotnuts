import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { blankField } from "./doc.ts";
import { applyOp } from "./ops.ts";
import { countCells, statusShares } from "./math.ts";
import { viewInfoRows } from "./view-info.ts";
import type { CellState } from "./types.ts";

const NOW = "2026-11-26T12:00:00.000Z";

function make(rows: number, vines: number) {
  return blankField({
    id: "qa-otter",
    name: "QA Otter 1",
    rows,
    vinesPerRow: vines,
    vineFt: 6,
    rowFt: 8,
    headlandFt: 12,
    lat: null,
    lon: null,
    weatherZip: null,
    now: NOW,
  });
}

function paint(doc: ReturnType<typeof blankField>, cells: { r: number; v: number; state: CellState }[]) {
  const res = applyOp(doc, {
    type: "paint",
    id: "p",
    fieldId: doc.id,
    baseVersion: doc.version,
    cells: cells.map((c) => ({ r: c.r, v: c.v, before: "vacant" as const, state: c.state })),
  });
  if (!res.ok) throw new Error(res.reason);
  return res.doc;
}

function assertShares(doc: ReturnType<typeof blankField>, keys: readonly string[] = []) {
  const model = viewInfoRows(doc, keys);
  const c = countCells(doc, keys.length ? keys : undefined);
  const shares = statusShares(c);
  const five = model.rows.filter((r) => ["live", "stunted", "dead", "baby", "vacant"].includes(r.state));
  assert.equal(five.length, 5);
  assert.equal(five[0]!.percent, `${shares.live.text}%`);
  assert.equal(five[1]!.percent, `${shares.stunted.text}%`);
  assert.equal(five[2]!.percent, `${shares.dead.text}%`);
  assert.equal(five[3]!.percent, `${shares.young.text}%`);
  assert.equal(five[4]!.percent, `${shares.empty.text}%`);
  const sum = [shares.live, shares.stunted, shares.dead, shares.young, shares.empty]
    .map((row) => Number(row.text))
    .reduce((a, b) => a + b, 0);
  assert.equal(Math.round(sum * 10) / 10, 100);
  const planted = model.rows.at(-1)!;
  assert.equal(planted.label, "Planted");
  assert.equal(planted.count, c.live + c.stunted + c.young);
  assert.equal(planted.percent, `${shares.planted.text}%`);
  assert.equal(planted.note, "Live+Weak+Young");
  assert.equal(model.rows.some((r) => r.label === "Not counted"), false);
  return model;
}

test("QF-26 QA Otter 1 shape: 8×10, Live 76 Dead 2 black 2 Empty 0 — no Not counted, Planted 76/97.4, title Whole field · 78 spaces", () => {
  let doc = make(8, 10);
  const cells: { r: number; v: number; state: CellState }[] = [];
  for (let i = 0; i < 76; i++) cells.push({ r: Math.floor(i / 10) + 1, v: (i % 10) + 1, state: "live" });
  cells.push({ r: 8, v: 7, state: "dead" }, { r: 8, v: 8, state: "dead" }, { r: 8, v: 9, state: "black" }, { r: 8, v: 10, state: "black" });
  doc = paint(doc, cells);
  const model = assertShares(doc);
  assert.equal(model.title, "Whole field · 78 spaces");
  assert.equal(model.rows.find((r) => r.state === "live")!.count, 76);
  assert.equal(model.rows.find((r) => r.state === "dead")!.count, 2);
  assert.equal(model.rows.find((r) => r.state === "vacant")!.count, 0);
  assert.equal(model.rows.at(-1)!.count, 76);
  assert.equal(model.rows.at(-1)!.percent, "97.4%");
});

test("QF-26 base-bug case: 220 spaces Live 6 Dead 3 Empty 211 → 2.7/0.0/1.4/0.0/95.9 Planted 2.7", () => {
  let doc = make(22, 10);
  const cells: { r: number; v: number; state: CellState }[] = [];
  for (let i = 0; i < 6; i++) cells.push({ r: 1, v: i + 1, state: "live" });
  for (let i = 0; i < 3; i++) cells.push({ r: 2, v: i + 1, state: "dead" });
  doc = paint(doc, cells);
  const model = assertShares(doc);
  assert.equal(model.rows.find((r) => r.state === "live")!.percent, "2.7%");
  assert.equal(model.rows.find((r) => r.state === "dead")!.percent, "1.4%");
  assert.equal(model.rows.find((r) => r.state === "vacant")!.percent, "95.9%");
  assert.equal(model.rows.at(-1)!.percent, "2.7%");
});

test("QF-26 box: 5 counted (3 live 2 dead) + 1 black → Box · 5 spaces, Live 60.0 Dead 40.0 Planted 3/60.0, no Not counted", () => {
  let doc = make(2, 5);
  const cells = [
    { r: 1, v: 1, state: "live" as const },
    { r: 1, v: 2, state: "live" as const },
    { r: 1, v: 3, state: "live" as const },
    { r: 1, v: 4, state: "dead" as const },
    { r: 1, v: 5, state: "dead" as const },
    { r: 2, v: 1, state: "black" as const },
  ];
  doc = paint(doc, cells);
  const keys = ["1:1", "1:2", "1:3", "1:4", "1:5", "2:1"];
  const model = assertShares(doc, keys);
  assert.equal(model.title, "Box · 5 spaces");
  assert.equal(model.rows.find((r) => r.state === "live")!.percent, "60.0%");
  assert.equal(model.rows.find((r) => r.state === "dead")!.percent, "40.0%");
  assert.equal(model.rows.at(-1)!.count, 3);
  assert.equal(model.rows.at(-1)!.percent, "60.0%");
});

test("QF-26 QA report 3 / R-FLD-17: 220 spaces Live 9 Dead 3 Empty 208 → 4.1 / 0.0 / 1.4 / 0.0 / 94.5 Planted 9/4.1", () => {
  let doc = make(22, 10);
  const cells: { r: number; v: number; state: CellState }[] = [];
  for (let i = 0; i < 9; i++) cells.push({ r: 1, v: i + 1, state: "live" });
  for (let i = 0; i < 3; i++) cells.push({ r: 2, v: i + 1, state: "dead" });
  doc = paint(doc, cells);
  const model = assertShares(doc);
  assert.equal(model.rows.find((r) => r.state === "live")!.percent, "4.1%");
  assert.equal(model.rows.find((r) => r.state === "dead")!.percent, "1.4%");
  assert.equal(model.rows.find((r) => r.state === "vacant")!.percent, "94.5%");
  assert.equal(model.rows.at(-1)!.percent, "4.1%");
  assert.equal(model.rows.at(-1)!.count, 9);
});

test("QF-26 Outside row edges: cell past Edge shows one muted Outside row with — ; none when outside = 0", () => {
  let doc = make(2, 5);
  const edgeRes = applyOp(doc, {
    type: "edges",
    id: "e",
    fieldId: doc.id,
    baseVersion: doc.version,
    rows: [{ row: 2, before: { start: 1, end: 5, startLocked: false, endLocked: false }, after: { start: 1, end: 4, startLocked: false, endLocked: false } }],
  });
  if (!edgeRes.ok) throw new Error(edgeRes.reason);
  doc = edgeRes.doc;
  const model = viewInfoRows(doc, []);
  const outside = model.rows.find((r) => r.label === "Outside row edges");
  assert.ok(outside);
  assert.equal(outside!.percent, "—");
  assert.equal(outside!.muted, true);
  assert.equal(outside!.count, 1);
  const clean = make(1, 5);
  const cleanModel = viewInfoRows(clean, []);
  assert.equal(cleanModel.rows.some((r) => r.label === "Outside row edges"), false);
});

test("QF-26 source shape: tray model uses statusShares, no local base table, no black push", () => {
  const src = readFileSync(new URL("./view-info.ts", import.meta.url), "utf8");
  assert.equal(src.includes('base: "vines"'), false);
  assert.equal(src.includes("labels.black"), false);
  assert.equal(src.includes("statusShares"), true);
  assert.equal(src.includes("Outside row edges"), true);
  const card = readFileSync(new URL("../../components/field/info-card.tsx", import.meta.url), "utf8");
  assert.equal(card.includes("viewInfoRows"), true);
  assert.equal(card.includes("is-planted"), true);
  assert.equal(card.includes("<small>"), true);
});
