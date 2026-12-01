import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { vinePaint } from "./vine-color.ts";
import { markUndoStates, compactMarkUndo } from "../sync/local.ts";
import { seasonOf } from "./budget.ts";
import { BUILD_DEFAULTS, buildTotals } from "./build.ts";
import { censusToCsv, fieldFromCsv, fieldToCsv } from "./csv.ts";
import { blankField, checkFieldShape } from "./doc.ts";
import { cellAcres, cellIndex, countCells, fieldAcres, isPlanted, percentLive, plantedAcres, vineCount } from "./math.ts";
import { applyOp, compactPaintOp, expandPaintCells, invertOp } from "./ops.ts";
import { postSettings } from "./posts.ts";
import { scopeSummary } from "./season-plan.ts";
import { CELL_STATES, type CellState, type FieldDoc, type Op } from "./types.ts";

function read(path: string): string {
  return readFileSync(new URL(path, import.meta.url), "utf8");
}

function tiny(): FieldDoc {
  return blankField({
    id: "r6",
    name: "R6 Test",
    rows: 1,
    vinesPerRow: 6,
    vineFt: 6,
    rowFt: 10,
    headlandFt: 0,
    lat: 34,
    lon: -112,
    elevationFt: 1000,
    weatherZip: "89031",
    timezone: "America/Phoenix",
    property: "Test",
    now: "2026-11-15T12:00:00.000Z",
  });
}

function paint(doc: FieldDoc, cells: Extract<Op, { type: "paint" }>["cells"], id = "p"): Extract<Op, { type: "paint" }> {
  return {
    id,
    clientId: id,
    fieldId: doc.id,
    type: "paint",
    baseVersion: doc.version,
    season: 2026,
    cells,
  };
}

function step(doc: FieldDoc | null, op: Op): FieldDoc {
  const next = applyOp(doc, op);
  if (!next.ok) throw new Error(next.reason);
  return next.doc;
}

test("stunted is a planted class after young, and young stays young", () => {
  assert.deepEqual(CELL_STATES, ["live", "stunted", "dead", "baby", "vacant", "black"]);
  assert.equal(isPlanted("stunted"), true);
  assert.equal(isPlanted("vacant"), false);
  const app = read("../../components/field/field-app.tsx");
  const tray = read("../../components/field/vine-tray.tsx");
  assert.match(app, /stunted: "Weak"/);
  assert.match(app, /baby: "Young"/);
  assert.match(app, /const PAINTS: CellState\[\] = \[\.\.\.CELL_STATES\]/);
  assert.match(app, /\["live", "stunted", "dead", "baby", "vacant"\]/);
  assert.match(tray, /baby: "#5B8FD4"/);
  assert.match(tray, /stunted: "#E0B15A"/);
  assert.doesNotMatch(tray, /baby: "#E0B84C"/);
  assert.match(app, /Vines \(Live\+Weak\+Dead\+Young\)/);
});

test("a throwaway row can mark stunted, undo it, and sync the compact paint", () => {
  const base = tiny();
  const cells = [
    { r: 1, v: 1, before: "vacant" as const, state: "live" as const },
    { r: 1, v: 2, before: "vacant" as const, state: "live" as const },
    { r: 1, v: 3, before: "vacant" as const, state: "dead" as const },
    { r: 1, v: 4, before: "vacant" as const, state: "baby" as const, plantedOn: "2024-03-15" },
    { r: 1, v: 5, before: "vacant" as const, state: "baby" as const, plantedOn: "2022-05-01" },
  ];
  let doc = step(base, paint(base, cells, "mark"));
  assert.equal(doc.states[3], "baby");
  assert.equal(doc.plantedDate?.[String(cellIndex(doc.vinesPerRow, 1, 4))], "2024-03-15");
  const prior = doc.plantedDate?.[String(cellIndex(doc.vinesPerRow, 1, 5))];
  assert.equal(prior, "2022-05-01");

  const stunt = paint(doc, [{ r: 1, v: 5, before: "baby", state: "stunted" }], "stunt");
  const compact = compactPaintOp(stunt);
  assert.equal(compact.state, "stunted");
  assert.equal(expandPaintCells(compact)[0]?.state, "stunted");
  const perCell = step(doc, stunt);
  const shared = step(doc, compact);
  assert.deepEqual(perCell.states, shared.states);
  doc = perCell;
  const kept = String(cellIndex(doc.vinesPerRow, 1, 5));
  assert.equal(doc.states[4], "stunted");
  assert.equal(doc.plantedDate?.[kept], "2022-05-01");
  assert.equal(doc.plantedSeason?.[kept], seasonOf("2022-05-01", doc.lat));
  assert.equal(doc.plantedDate?.[String(cellIndex(doc.vinesPerRow, 1, 4))], "2024-03-15");

  const wiped = step(doc, paint(doc, [{ r: 1, v: 4, before: "baby", state: "live" }], "hand-live"));
  assert.equal(wiped.plantedDate?.[String(cellIndex(doc.vinesPerRow, 1, 4))], undefined);
  assert.equal(wiped.plantedDate?.[String(cellIndex(doc.vinesPerRow, 1, 5))], "2022-05-01");
  doc = wiped;

  const shape = checkFieldShape(doc);
  assert.equal(shape.ok, true);
  const count = countCells(doc);
  assert.deepEqual(
    { live: count.live, dead: count.dead, young: count.young, stunted: count.stunted, empty: count.empty, vines: count.vines, spaces: count.spaces },
    { live: 3, dead: 1, young: 0, stunted: 1, empty: 1, vines: 5, spaces: 6 },
  );

  const undone = invertOp(stunt);
  assert.ok(undone);
  const back = step(doc, { ...undone, id: "undo-stunt" });
  assert.equal(back.states[4], "baby");
  assert.equal(back.plantedDate?.[String(cellIndex(doc.vinesPerRow, 1, 5))], "2022-05-01");
  assert.equal(back.plantedSeason?.[String(cellIndex(doc.vinesPerRow, 1, 5))], seasonOf("2022-05-01", doc.lat));

  const replaced = step(doc, { id: "rep", fieldId: doc.id, type: "field.replace", baseVersion: doc.version, doc });
  assert.equal(replaced.states[4], "stunted");
  const snap = compactMarkUndo({ id: "u", fieldId: doc.id, count: 1, cells: [{ r: 1, v: 5, state: "stunted" }] });
  assert.deepEqual(markUndoStates(snap), [{ r: 1, v: 5, state: "stunted" }]);
});

test("counts, acres, csv, and scope include stunted as planted", () => {
  const base = tiny();
  const states: CellState[] = ["live", "live", "dead", "baby", "stunted", "vacant"];
  const doc = step(base, paint(base, states.map((state, i) => ({
    r: 1,
    v: i + 1,
    before: "vacant" as const,
    state,
    ...(state === "baby" ? { plantedOn: "2026-04-02" } : {}),
  })), "mix"));
  const count = countCells(doc);
  assert.equal(count.live, 2);
  assert.equal(count.dead, 1);
  assert.equal(count.young, 1);
  assert.equal(count.stunted, 1);
  assert.equal(count.empty, 1);
  assert.equal(count.vines, 5);
  assert.equal(count.spaces, 6);
  assert.equal(vineCount({ live: count.live, dead: count.dead, baby: count.young, stunted: count.stunted }), 5);
  assert.equal(percentLive(count.live, count.vines), 2 / 5);
  const one = cellAcres(doc.vineFt, doc.rowFt);
  assert.equal(plantedAcres(doc), 5 * one);
  assert.equal(fieldAcres(doc), 6 * one);
  const asLive = structuredClone(doc);
  asLive.states[4] = "live";
  assert.equal(fieldAcres(asLive), fieldAcres(doc));
  assert.equal(doc.plantedDate?.[String(cellIndex(doc.vinesPerRow, 1, 4))], "2026-04-02");
  assert.equal(scopeSummary(doc, "field").vines, 5);

  const census = censusToCsv(doc).split("\n");
  assert.equal(census[0], "section,row_or_name,live,dead,young,weak,empty,not_counted,planted_total,notes");
  assert.equal(census[1], "row,Row 1,2,1,1,1,1,0,5,");
  const round = fieldFromCsv(fieldToCsv(doc), "r6b", "2026-11-15T12:00:00.000Z");
  assert.equal(round.ok, true);
  if (round.ok) assert.deepEqual(round.doc.states, doc.states);

  const totals = buildTotals(doc, ["1:1", "1:2", "1:3", "1:4", "1:5", "1:6"], BUILD_DEFAULTS, "2026-11-15", postSettings(doc));
  assert.equal(totals.planted, 6);
  assert.equal(totals.toPlant, 3);
});

test("an unknown future state paints as empty and is still rejected on sync", () => {
  const base = tiny();
  const doc = step(base, paint(base, [{ r: 1, v: 1, before: "vacant", state: "stunted" }], "one"));
  const bad = structuredClone(doc);
  bad.states[1] = "future" as CellState;
  assert.equal(bad.states[1], "future");
  const check = checkFieldShape(bad);
  assert.equal(check.ok, false);
  const count = countCells(bad);
  assert.equal(count.stunted, 1);
  assert.equal(count.empty, 5);
  assert.equal(count.vines, 1);
  assert.equal(vinePaint("future"), "#8A948B");
  assert.equal(vinePaint("stunted"), "#E0B15A");
  assert.equal(vinePaint("baby"), "#5B8FD4");
  assert.equal(vinePaint("live"), "#5FA85A");
  assert.equal(vinePaint("dead"), "#D4534A");
  assert.equal(vinePaint("black"), "#161616");
  const css = read("../../styles.shipped.css");
  assert.match(css, /--young:#5b8fd4;/);
  assert.match(css, /--stunted:#e0b15a;/);
  assert.match(css, /--gold:#e0b84c;/);
  assert.match(css, /--live:#5fa85a;/);
  assert.match(css, /--dead:#d4534a;/);
  assert.match(css, /--empty:#8a948b;/);
  assert.match(css, /\.swatch-stunted\{background:var\(--stunted\)/);
  assert.match(css, /\.dock-dot\.dot-stunted\{--dot:var\(--stunted\)\}/);
  assert.match(css, /grid-template-columns:repeat\(5,minmax\(0,1fr\)\)/);
  const proof = read("./proof.server.ts");
  assert.match(proof, /import \{ CELL_STATES,/);
  assert.doesNotMatch(proof, /const CELL_STATES/);
});

test("the label is Weak while the stored state stays stunted", () => {
  assert.ok(CELL_STATES.includes("stunted"));
  assert.equal(isPlanted("stunted"), true);
  assert.equal(vinePaint("stunted"), "#E0B15A");
  assert.equal(vinePaint("baby"), "#5B8FD4");
  const app = read("../../components/field/field-app.tsx");
  const tray = read("../../components/field/vine-tray.tsx");
  const report = read("./report.ts");
  assert.match(app, /stunted: "Weak"/);
  assert.match(tray, /stunted: "Weak"/);
  assert.match(report, /label: "Weak"/);
  assert.doesNotMatch(app, /"Stunted"/);
  assert.doesNotMatch(tray, /"Stunted"/);
  assert.doesNotMatch(report, /"Stunted"/);

  const base = tiny();
  const doc = step(base, paint(base, [{ r: 1, v: 1, before: "vacant", state: "stunted" }], "weak-label"));
  assert.equal(doc.states[0], "stunted");
  const cell = fieldToCsv(doc).split("\n").find((line) => line.startsWith("1,1,"));
  assert.equal(cell?.split(",")[2], "stunted");
  const header = censusToCsv(doc).split("\n")[0] ?? "";
  assert.match(header, /,young,weak,empty,/);
  assert.doesNotMatch(header, /stunted/);
  const count = countCells(doc);
  assert.equal(count.stunted, 1);
  assert.equal(count.vines, 1);
  assert.equal(plantedAcres(doc), cellAcres(doc.vineFt, doc.rowFt));
});
