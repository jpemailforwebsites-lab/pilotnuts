import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { blankField, checkFieldShape, edgesFromCounts, fullEdge, normalizeDoc } from "./doc.ts";
import { fieldAcres, planAcres } from "./math.ts";
import { fitScale } from "./map-view.ts";
import { applyOp } from "./ops.ts";
import { makeBlockSample } from "./sample.ts";
import { freshVarietal } from "./season.ts";
import { seasonTable } from "./season-plan.ts";
import type { Edge, FieldDoc } from "./types.ts";

function read(path: string): string {
  return readFileSync(new URL(path, import.meta.url), "utf8");
}

const COUNTS = [40, 38, 34, 34, 36, 38, 40, 40, 40, 40, 40, 40, 38, 36, 36, 34, 32, 30, 28, 28];

function base(extra: { rows: number; vinesPerRow: number; rowCounts?: number[] }): FieldDoc {
  return blankField({
    id: "f",
    name: "Example Block",
    vineFt: 6,
    rowFt: 10,
    headlandFt: 0,
    lat: null,
    lon: null,
    weatherZip: null,
    elevationFt: null,
    now: "2026-11-13T12:00:00.000Z",
    ...extra,
  });
}

test("the new field wizard is 3 steps and step 1 is name, station, and ZIP", () => {
  const sheet = read("../../components/field/new-field-sheet.tsx");
  const dots = sheet.slice(sheet.indexOf('className="nf-dots"'), sheet.indexOf("</span>", sheet.indexOf('className="nf-dots"')));
  assert.equal(dots.match(/<i /g)?.length, 3);
  const step1 = sheet.slice(sheet.indexOf('data-step="name"'), sheet.indexOf('data-step="layout"'));
  assert.match(step1, /aria-label="Name"/);
  assert.match(step1, /StationEditor/);
  assert.match(step1, /aria-label="ZIP"/);
  assert.match(step1, /Either one can wait\. Set it later in Field setup\./);
  assert.doesNotMatch(step1, /Newly planted/);
  assert.doesNotMatch(step1, /Number of rows|Vine spacing|GridPreview/);
  assert.match(sheet, /disabled=\{!nameOk\}/);
  assert.match(sheet, /Name must be 1 to 60 characters\./);
  assert.match(sheet, /A field already uses that name\./);
  assert.match(sheet, /ZIP is 5 digits\./);
  assert.match(sheet, /placeholder="e\.g\. 85001"/);
  assert.match(sheet, /heads-up only/);
  assert.match(sheet, /kind: "azmet"/);
  assert.match(sheet, /kind: "asos"/);
  assert.match(sheet, /kind: "grid"/);
  assert.match(sheet, /elevationFt: null/);
  assert.doesNotMatch(sheet, /Elevation|setElevation/);
  assert.doesNotMatch(sheet, /AZMET_STATIONS/);
  assert.match(sheet, /setStep\("4a"\)/);
  assert.match(sheet, /Rows uneven\? Count each row/);
  assert.match(sheet, /setStep\("4b"\)/);
  assert.match(sheet, /Number of rows and your longest row\. Short rows are fixed after\./);
  assert.match(sheet, /Shorter rows\? Move row ends once the field is made\./);
  assert.match(sheet, /Same as above/);
  assert.match(sheet, /\+ Add row/);
  assert.match(sheet, /Remove last row/);
  assert.match(sheet, /Each row is 1 to 120 vines\./);
  assert.match(sheet, /fieldAcres\(/);
  assert.doesNotMatch(sheet, /\bWalk\b|\bGPS\b|gps|Load sample field/);
  const badZip = (zip: string) => zip.trim() !== "" && !/^\d{5}$/.test(zip.trim());
  assert.equal(badZip("8500"), true);
  assert.equal(badZip(""), false);
  assert.equal(badZip("85001"), false);
});

test("quick rows still builds a full rectangle, and count each row is those edges", () => {
  const quick = base({ rows: 20, vinesPerRow: 40 });
  assert.equal(quick.rows, 20);
  assert.equal(quick.vinesPerRow, 40);
  assert.equal(quick.elevationFt, null);
  assert.equal(quick.weatherZip, null);
  assert.deepEqual(quick.weatherPoint, { kind: "grid" });
  assert.equal(quick.states.length, 800);
  assert.ok(quick.states.every((state) => state === "vacant"));
  assert.equal("rowCounts" in quick, false);
  for (const edge of quick.edges) assert.deepEqual(edge, fullEdge(40));
  const even = base({ rows: 20, vinesPerRow: 40, rowCounts: Array.from({ length: 20 }, () => 40) });
  assert.deepEqual(even.edges, quick.edges);
  assert.equal(even.states.length, quick.states.length);
  const uneven = base({ rows: 20, vinesPerRow: 40, rowCounts: COUNTS });
  assert.equal(uneven.rows, 20);
  assert.equal(uneven.vinesPerRow, 40);
  assert.equal(COUNTS.reduce((sum, count) => sum + count, 0), 722);
  uneven.edges.forEach((edge, index) => {
    assert.deepEqual(edge, { start: 1, end: COUNTS[index], startLocked: false, endLocked: false });
  });
  assert.equal(fieldAcres(uneven).toFixed(2), "0.99");
  assert.equal(checkFieldShape(uneven).ok, true);
  const moved = applyOp(quick, {
    id: "e",
    fieldId: quick.id,
    type: "edges",
    baseVersion: 0,
    rows: COUNTS.map((end, index) => ({
      row: index + 1,
      before: quick.edges[index] as Edge,
      after: { ...(quick.edges[index] as Edge), end },
    })),
  });
  assert.equal(moved.ok, true);
  if (!moved.ok) return;
  assert.deepEqual(moved.doc.edges, uneven.edges);
  assert.equal(fieldAcres(moved.doc).toFixed(2), fieldAcres(uneven).toFixed(2));
  const wide = applyOp(uneven, {
    id: "out",
    fieldId: uneven.id,
    type: "edges",
    baseVersion: 0,
    rows: [{ row: 3, before: uneven.edges[2] as Edge, after: { ...(uneven.edges[2] as Edge), end: 40 } }],
  });
  assert.equal(wide.ok, true);
  if (!wide.ok) return;
  assert.equal(wide.doc.edges[2]?.end, 40);
  const back = applyOp(wide.doc, {
    id: "back",
    fieldId: uneven.id,
    type: "edges",
    baseVersion: 0,
    rows: [{ row: 3, before: wide.doc.edges[2] as Edge, after: { ...(wide.doc.edges[2] as Edge), end: 34 } }],
  });
  assert.equal(back.ok, true);
  if (!back.ok) return;
  assert.deepEqual(back.doc.edges[2], uneven.edges[2]);
  assert.equal(fitScale(390, 700, uneven.vinesPerRow, uneven.rows), fitScale(390, 700, quick.vinesPerRow, quick.rows));
  assert.equal(edgesFromCounts(20, 40, undefined).length, 20);
  assert.deepEqual(edgesFromCounts(2, 4, [1]), [fullEdge(4), fullEdge(4)]);
});

test("an uneven field keeps its edges through create and a second session", () => {
  const made = base({ rows: 20, vinesPerRow: 40, rowCounts: COUNTS });
  const created = applyOp(null, { id: "c", fieldId: made.id, type: "field.create", doc: made, baseVersion: 0 });
  assert.equal(created.ok, true);
  if (!created.ok) return;
  const again = normalizeDoc(JSON.parse(JSON.stringify(created.doc)) as FieldDoc);
  assert.deepEqual(again.edges, made.edges);
  assert.equal(again.rows, 20);
  assert.equal(again.vinesPerRow, 40);
  const sample = makeBlockSample("2026-11-13T12:00:00.000Z");
  assert.equal(checkFieldShape(sample).ok, true);
  assert.equal(sample.rows > 0, true);
});

test("no field, tips, the first varietal card, block age, and the default tag", () => {
  const app = read("../../components/field/field-app.tsx");
  const focus = read("../../components/field/focus.tsx");
  const card = read("../../components/field/no-field-card.tsx");
  const tips = read("../../components/field/tips-sheet.tsx");
  const book = read("../../components/field/book-pages.tsx");
  const plan = read("../../components/field/plan-screen.tsx");
  const css = read("../../season-ui.css");
  const map = read("../../components/field/map-canvas.tsx");
  for (const source of [app, focus, card]) {
    assert.doesNotMatch(source, /Load sample field/);
    assert.doesNotMatch(source, /Sample data, saved on this phone\./);
  }
  assert.match(card, /No field yet/);
  assert.match(card, /Start by mapping your rows\./);
  assert.match(card, /\+ New field/);
  assert.match(card, /aria-label="New field tips"/);
  assert.match(card, /useState\(false\)/);
  assert.doesNotMatch(card, /useEffect|localStorage/);
  assert.match(app, /fieldsReady === "no"/);
  assert.match(app, /Opening saved field/);
  assert.match(focus, /savedField === "no"/);
  assert.match(focus, /<OnboardingScreen/);
  assert.match(tips, /Number of rows and your longest row\. Best for a square block\./);
  assert.match(tips, /Rows uneven\? Type the vines in each row instead\./);
  assert.match(tips, /Fix them on the map with <b>Move row ends<\/b>\./);
  assert.match(tips, /footer=\{<button type="button" className="btn btn-ghost btn-lg" onClick=\{onClose\}>Back<\/button>\}/);
  assert.doesNotMatch(tips, /localStorage|setItem/);
  assert.match(app, /Mark the vines, then save them as a varietal\./);
  assert.match(app, /\+ New varietal/);
  assert.match(app, /!vine && !trayPanel && !areaEdit && tool !== "walk" && sheet == null && popover == null/);
  assert.match(app, /book\.editor && doc\.varietals\.every/);
  const hint = app.slice(app.indexOf('className="nf-first"'), app.indexOf("nf-first-btn") + 40);
  assert.doesNotMatch(hint, /mapRef|fit\(|reveal\(|frame\(/);
  assert.match(css, /\.nf-first \{ position: absolute;/);
  assert.match(map, /fitScale\(width, height, doc\.vinesPerRow, doc\.rows\)/);
  const varietal = book.slice(book.indexOf("export function NewVarietalScreen"), book.indexOf("export function", book.indexOf("export function NewVarietalScreen") + 10));
  assert.match(varietal, /placeholder="Optional"/);
  assert.match(varietal, /Block age/);
  assert.match(varietal, /ageFromPlantedYear\(plantedYear\(year, seasonYear\), seasonYear\)/);
  assert.doesNotMatch(varietal, /Newly planted fields start at Year 1/);
  assert.doesNotMatch(varietal, /newPlanting/);
  assert.doesNotMatch(varietal, /Clone/);
  assert.match(plan, /estimate \? <em className="sp-default">default<\/em>/);
  assert.doesNotMatch(plan, /Crop says · starter"/);
  const sample = makeBlockSample("2026-11-13T12:00:00.000Z");
  const sampleN = seasonTable(sample, "field", 2026).find((row) => row.nutrient === "N");
  assert.equal(sampleN?.plan.source, "estimate");
  assert.equal(sampleN?.plan.basis, "Crop says · starter 10 lb/ac");
  assert.ok(sampleN && Math.abs((sampleN.plan.lbPerAc ?? 0) - 10) < 1e-6);
  assert.ok(sampleN && Math.abs((sampleN.plannedLb ?? 0) - 10 * planAcres(sample)) < 1e-6);
  const wine = base({ rows: 20, vinesPerRow: 40 });
  wine.lat = 34;
  wine.varietals = [freshVarietal({ id: "sy", name: "Syrah", color: "#c46a2b" })];
  wine.varietalIds = wine.varietalIds.map(() => "sy");
  const rows = seasonTable(wine, "sy", 2026);
  const n = rows.find((row) => row.nutrient === "N");
  const p = rows.find((row) => row.nutrient === "P");
  const k = rows.find((row) => row.nutrient === "K");
  assert.equal(n?.plan.source, "estimate");
  assert.equal(p?.plan.source, "estimate");
  assert.equal(k?.plan.source, "estimate");
  assert.ok(n && Math.abs((n.plan.lbPerAc ?? 0) - 10) < 1e-6);
  assert.equal(p?.plan.lbPerAc, null); // QF-6: no guessed 3 t/ac (was 1.8)
  assert.equal(k?.plan.lbPerAc, null); // QF-6: no guessed 3 t/ac (was 18)
  assert.equal(n?.plan.basis, "Crop says · starter 10 lb/ac");
  assert.equal(k?.plan.basis, "Crop says · fruit upkeep");
});
