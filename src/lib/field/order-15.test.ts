import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { reportCountLine, reportList, reportQuery } from "./data-reports.ts";
import { blankField, stateAt } from "./doc.ts";
import { applyOp } from "./ops.ts";
import { newestFieldMark, touchMarkUndo, type MarkUndoSnap } from "../sync/local.ts";
import type { FieldDoc, Op } from "./types.ts";

function read(path: string): string {
  return readFileSync(new URL(path, import.meta.url), "utf8");
}

function tiny(id: string, name: string): FieldDoc {
  return blankField({
    id,
    name,
    rows: 1,
    vinesPerRow: 4,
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

function step(doc: FieldDoc, op: Op): FieldDoc {
  const next = applyOp(doc, op);
  if (!next.ok) throw new Error(next.reason);
  return next.doc;
}

test("Data tab from a thresholds route opens the Data hub", () => {
  const app = read("../../components/field/field-app.tsx");
  const navAt = app.indexOf('aria-label="Sections"');
  const nav = app.slice(navAt, app.indexOf("syncOpen", navAt));
  assert.ok(nav.includes('if (item.id === "data")'));
  const dataBranch = nav.slice(nav.indexOf('if (item.id === "data")'));
  assert.match(dataBranch, /setDataView\("list"\)/);
  assert.match(dataBranch, /setHoldRoute\(false\)/);
  assert.match(dataBranch, /setOpenRoute\(\{ name: "hub" \}\)/);
  assert.doesNotMatch(nav, /if \(tab === item\.id\) return/);

  const cover = app.slice(app.indexOf('className="fs-cover"'), app.indexOf('className="fs-cover"') + 1400);
  assert.match(cover, /setOpenRoute\(\{ name: "thresholds", back: "field" \}\)/);
  assert.match(cover, /setHoldRoute\(true\)/);

  const focus = read("../../components/field/focus.tsx");
  assert.match(focus, /return route\.back === "field" \? \{ name: "fieldedit", from: route\.data \? "data" : undefined \} : \{ name: "weather" \}/);
  assert.match(focus, /setRoute\(props\.openRoute\)/);
  assert.match(focus, /back: route\.back === "field" \? "‹ Field" : "‹ Weather"/);
});

test("an empty Flags page says No flag walks once", () => {
  const doc = tiny("r4", "R4 Test");
  const query = reportQuery({ doc, scopeId: "field", season: 2026, today: "2026-11-15" });
  const line = reportList(query).find((row) => row.id === "flags")?.line;
  assert.equal(line, "No flag walks");
  assert.equal(reportCountLine("flags", line), "");
  assert.equal(reportCountLine("issues", "None this season"), "");
  assert.equal(reportCountLine("issues", "2 open"), "2 open");
  assert.equal(reportCountLine("flags", "1 walk · 2 vines"), "1 walk · 2 vines");

  const view = read("../../components/field/data-reports.tsx");
  const flags = view.slice(view.indexOf("function Flags"), view.indexOf("function Issues"));
  const issues = view.slice(view.indexOf("function Issues"), view.indexOf("function Labor"));
  assert.equal(flags.split("No flag walks").length - 1, 1);
  assert.match(flags, /return empty\("No flag walks"\)/);
  assert.equal(issues.split("None this season").length - 1, 1);
  assert.match(issues, /return empty\("None this season"\)/);
  assert.match(view, /const countLine = id === "flags" && tagFilter\.length > 0/);
  assert.match(view, /reportCountLine\("flags", flagCountLine\(filterFlagCards\(flagCards\(query\), tagFilter\)\)\)/);
  assert.match(view, /: id && current \? reportCountLine\(id, current\.line\) : ""/);
  assert.match(view, /\{countLine \? <p className="rp-count">\{countLine\}<\/p> : null\}/);
  assert.match(view, /<summary>Archived<\/summary>/);
});

test("the field list scrolls and the menu rows do not shrink", () => {
  const css = read("../../styles.css");
  const list = css.slice(css.indexOf(".fv-fieldlist {"), css.indexOf(".fv-pop.is-fields .fv-newfield"));
  assert.match(list, /flex: 1 1 auto/);
  assert.match(list, /min-height: 0/);
  assert.match(list, /max-height: none/);
  assert.match(list, /overflow-y: auto/);
  assert.match(list, /touch-action: pan-y/);
  assert.match(css, /\.fv-pop\.is-fields \.fv-newfield,\s*\.fv-pop\.is-fields \.menu-row \{\s*flex-shrink: 0;\s*\}/);
  assert.match(css, /max-height: calc\(100dvh - 52px - var\(--tabbar-h\) - 64px - env\(safe-area-inset-bottom, 0px\)\)/);
  const head = css.split("\n").slice(0, 1986).join("\n") + "\n";
  assert.equal(head.includes(".fv-fieldlist {"), false);
});

test("undo mark restores only the open field", () => {
  const a0 = tiny("r6", "R6 Test");
  const b0 = tiny("r5", "R5 Test");
  const paintedA = step(a0, {
    id: "pa",
    clientId: "pa",
    fieldId: a0.id,
    type: "paint",
    baseVersion: a0.version,
    season: 2026,
    cells: [{ r: 1, v: 1, before: "vacant", state: "live" }],
  });
  const paintedB = step(b0, {
    id: "pb",
    clientId: "pb",
    fieldId: b0.id,
    type: "paint",
    baseVersion: b0.version,
    season: 2026,
    cells: [{ r: 1, v: 1, before: "vacant", state: "dead" }],
  });
  assert.equal(stateAt(paintedA, 1, 1), "live");
  assert.equal(stateAt(paintedB, 1, 1), "dead");
  const snapA: MarkUndoSnap = { id: "sa", fieldId: a0.id, count: 1, cells: [{ r: 1, v: 1, state: "vacant" }] };
  const snapB: MarkUndoSnap = { id: "sb", fieldId: b0.id, count: 1, cells: [{ r: 1, v: 1, state: "vacant" }] };
  const stack = [snapA, snapB];
  const snap = newestFieldMark(stack, a0.id);
  assert.equal(snap?.id, "sa");
  assert.notEqual(snap?.id, stack[stack.length - 1]?.id);
  const restored = step(paintedA, {
    id: "ua",
    clientId: "ua",
    fieldId: paintedA.id,
    type: "paint",
    baseVersion: paintedA.version,
    season: 2026,
    proofKind: "undo",
    cells: [{ r: 1, v: 1, state: "vacant", before: stateAt(paintedA, 1, 1) }],
  });
  const rest = touchMarkUndo(stack, { dropId: snap!.id });
  assert.equal(stateAt(restored, 1, 1), "vacant");
  assert.equal(stateAt(paintedB, 1, 1), "dead");
  assert.deepEqual(rest.map((item) => item.id), ["sb"]);
  assert.equal(newestFieldMark(rest, b0.id)?.id, "sb");
  assert.equal(newestFieldMark(rest, a0.id), undefined);

  const book = read("../../components/field/use-book.ts");
  const undo = book.slice(book.indexOf("const undoMark = useCallback"), book.indexOf("const signOutAndWipe"));
  assert.match(undo, /useCallback\(\(fieldId: string, season\?: number\)/);
  assert.match(undo, /newestFieldMark\(stack, fieldId\)/);
  assert.match(undo, /dropId: snap\.id/);
  assert.equal(undo.includes("publish("), false);
  assert.equal(undo.includes("setMarkUndo"), false);
  const app = read("../../components/field/field-app.tsx");
  assert.match(app, /book\.undoMark\(doc\.id, currentFieldSeason\(/);
  assert.match(app, /newestFieldMark\(book\.markUndo, doc\.id\)/);
});
