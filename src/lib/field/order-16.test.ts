import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { blankField } from "./doc.ts";
import { cellKey, countCells, statusShares } from "./math.ts";
import type { CellState, FieldDoc } from "./types.ts";
import { viewInfoRows } from "./view-info.ts";

function read(path: string): string {
  return readFileSync(new URL(path, import.meta.url), "utf8");
}

function field(): FieldDoc {
  const doc = blankField({
    id: "r6",
    name: "R6 Test",
    rows: 2,
    vinesPerRow: 4,
    vineFt: 6,
    rowFt: 10,
    headlandFt: 0,
    lat: 34,
    lon: -112,
    weatherZip: "89031",
    timezone: "America/Phoenix",
    now: "2026-11-15T12:00:00.000Z",
  });
  const paint: CellState[] = ["live", "dead", "baby", "stunted", "vacant", "live", "dead", "vacant"];
  doc.states = paint;
  return doc;
}

test("View Info matches countCells for a box and for the whole field", () => {
  const doc = field();
  const keys = [cellKey(1, 1), cellKey(1, 2), cellKey(1, 3), cellKey(1, 4)];
  const boxed = countCells(doc, keys);
  const card = viewInfoRows(doc, keys);
  assert.equal(card.boxed, true);
  assert.equal(card.title, `Box · ${boxed.spaces.toLocaleString("en-US")} spaces`);
  const by = Object.fromEntries(card.rows.map((row) => [row.state, row]));
  assert.equal(by.live?.count, boxed.live);
  assert.equal(by.dead?.count, boxed.dead);
  assert.equal(by.baby?.count, boxed.young);
  assert.equal(by.baby?.label, "Young");
  assert.equal(by.stunted?.count, boxed.stunted);
  assert.equal(by.stunted?.label, "Weak");
  assert.equal(by.vacant?.count, boxed.empty);
  const shares = statusShares(boxed);
  assert.equal(by.live?.percent, `${shares.live.text}%`);
  assert.equal(by.vacant?.percent, `${shares.empty.text}%`);
  assert.equal(by.live?.count, 1);
  assert.equal(by.stunted?.count, 1);
  assert.equal(card.rows.some((row) => row.state === "black"), false);

  const painted = { ...doc, states: doc.states.slice() };
  painted.states[1] = "stunted";
  const next = viewInfoRows(painted, keys);
  const nextBy = Object.fromEntries(next.rows.map((row) => [row.state, row]));
  assert.equal(nextBy.stunted?.count, by.stunted!.count + 1);

  const wholeCount = countCells(doc);
  const whole = viewInfoRows(doc, []);
  assert.equal(whole.boxed, false);
  assert.equal(whole.title, `Whole field · ${wholeCount.spaces.toLocaleString("en-US")} spaces`);
  const wholeBy = Object.fromEntries(whole.rows.map((row) => [row.state, row]));
  assert.equal(wholeBy.live?.count, wholeCount.live);
  assert.equal(wholeBy.dead?.count, wholeCount.dead);
  assert.equal(wholeBy.baby?.count, wholeCount.young);
  assert.equal(wholeBy.stunted?.count, wholeCount.stunted);
  assert.equal(wholeBy.vacant?.count, wholeCount.empty);
  assert.equal(whole.rows.filter((row) => !row.muted && row.state !== "planted").length, 5);
  assert.equal(whole.rows.at(-1)?.label, "Planted");

  const edged = {
    ...doc,
    edges: doc.edges.map((edge, index) => (index === 1 ? { ...edge, end: 2 } : edge)),
    states: doc.states.slice(),
  };
  edged.states[4] = "black";
  const missed = countCells(edged);
  assert.ok(missed.black > 0 || missed.outside > 0);
  const tray = viewInfoRows(edged, []);
  assert.equal(tray.rows.some((row) => row.state === "black" || row.label === "Not counted"), false);
  if (missed.outside > 0) {
    const muted = tray.rows.find((row) => row.state === "outside");
    assert.equal(muted?.muted, true);
    assert.equal(muted?.label, "Outside row edges");
    assert.equal(muted?.count, missed.outside);
    assert.equal(muted?.percent, "—");
  }

  const cardSrc = read("../../components/field/info-card.tsx");
  assert.match(cardSrc, /className="vine-tray view-info"/);
  assert.match(cardSrc, /className="vt-head"/);
  assert.match(cardSrc, /className="vt-x"/);
  assert.match(cardSrc, /viewInfoRows\(doc, keys\)/);
  assert.doesNotMatch(cardSrc, /viewInfoModel\(doc, keys, STATE_LABEL\)/);
  assert.doesNotMatch(cardSrc, /Flow|Last labor|Last irrigation|Est\. acres|Varietals/);
  const app = read("../../components/field/field-app.tsx");
  const dock = app.slice(app.indexOf('{tool === "view" ? ('), app.indexOf('{tool === "edges" ? ('));
  const info = dock.slice(dock.indexOf(">Info<") - 220, dock.indexOf(">Info<"));
  assert.match(info, /setViewInfo\(\(open\) => !open\)/);
  assert.doesNotMatch(info, /setSheet\("boxinfo"\)|setSelection\(/);
  assert.match(app, /<ViewInfoCard doc=\{doc\} keys=\{selection\} onClose=\{\(\) => setViewInfo\(false\)\} \/>/);
  assert.match(app, /sheet === "boxinfo" && doc/);
  assert.match(app, /<InfoSheet/);
  assert.match(app, /setInfoScope\(\{ kind, id, name \}\); setSheet\("boxinfo"\)/);
});
