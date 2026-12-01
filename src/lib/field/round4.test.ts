import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { nutrientEffect } from "./season-plan.ts";
import { emptyDraft, readBottle } from "./stock.ts";
import { enteredDensityToLbPerGal } from "./liquid-density.ts";
import { formatDay } from "./units.ts";
import { savedFlagReports } from "./flag-walk.ts";
import type { ScoutLog } from "./types.ts";

function flag(id: string, note: string, date: string, cells: { r: number; v: number }[]): ScoutLog {
  return {
    id, kind: "event", date, scope: "vines", varietalId: "", valveId: "", cells, note, photos: [],
    pest: "flag_walk", pestOther: "flag_walk", severityMode: "", incidencePct: null, severityPct: null,
    scale: null, replant: "",
  };
}

test("a saved flag report can be listed and reopened without moving the map", () => {
  const rows = savedFlagReports([
    flag("old", "Pierces R4", "2026-11-12", [{ r: 1, v: 2 }, { r: 1, v: 3 }]),
    flag("new", "Later", "2026-11-13", [{ r: 2, v: 1 }]),
  ]);
  assert.deepEqual(rows.map((row) => row.name), ["Later", "Pierces R4"]);
  assert.equal(rows[1]?.count, 2);
  assert.equal(rows[1]?.date, "2026-11-12");
  const app = readFileSync(new URL("../../components/field/field-app.tsx", import.meta.url), "utf8");
  const tray = readFileSync(new URL("../../components/field/vine-tray.tsx", import.meta.url), "utf8");
  const book = readFileSync(new URL("../../components/field/book-pages.tsx", import.meta.url), "utf8");
  const open = app.slice(app.indexOf("const showReportOnMap"), app.indexOf("const openSavedReport"));
  assert.doesNotMatch(open, /mapRef|\.frame\(|\.fit\(|\.reveal\(/);
  const show = app.slice(app.indexOf("const showKeysOnMap"), app.indexOf("const openIssueFromBox"));
  const beforeFrame = show.slice(0, show.indexOf("window.setTimeout"));
  assert.match(beforeFrame, /opts\?\.flagTitle/);
  assert.match(beforeFrame, /return;/);
  assert.match(app, /savedFlagReports\(doc\.scouts\)/);
  assert.match(app, /New report/);
  assert.match(app, /onOpenReport/);
  assert.match(tray, /New report/);
  assert.match(tray, /onOpenReport/);
  assert.match(book, /flagTitle: rep\.name/);
  assert.match(book, />Reports</);
});

test("a liquid with no density does not count, and volume times density times percent does", () => {
  const missing = nutrientEffect({
    form: "liquid", unit: "gal", amount: 2, density: null, analysis: { N: 1, P: 1, K: 1 }, pkBasis: "elemental", route: "soil",
  });
  assert.deepEqual(missing.nutrients, {});
  assert.match(missing.unresolved[0] ?? "", /product density/);
  assert.match(missing.unresolved[0] ?? "", /Water is not assumed/);
  const counted = nutrientEffect({
    form: "liquid", unit: "gal", amount: 2, density: 10, analysis: { N: 5 }, pkBasis: "elemental", route: "soil",
  });
  assert.equal(counted.unresolved.length, 0);
  assert.equal(counted.nutrients.N, 1);
  const blank = emptyDraft();
  blank.name = "ZZTEST LIQUID";
  blank.form = "liquid";
  blank.unit = "gal";
  blank.size = "1";
  blank.density = "";
  const stored = readBottle(blank, "zz", "2026-11-13T00:00:00.000Z");
  assert.equal(stored.ok, true);
  if (!stored.ok) return;
  assert.equal(stored.bottle.density, null);
  assert.equal(enteredDensityToLbPerGal("", false), null);
  assert.equal(enteredDensityToLbPerGal("8.6", false), 8.6);
  assert.ok(Math.abs((enteredDensityToLbPerGal("1", true) ?? 0) - 8.345404) < 1e-6);
  const receive = readFileSync(new URL("../../components/stock/ReceiveSheet.tsx", import.meta.url), "utf8");
  const detail = readFileSync(new URL("../../components/stock/ProductLotsSheet.tsx", import.meta.url), "utf8");
  const apply = readFileSync(new URL("../../components/apply/ApplyComposer.tsx", import.meta.url), "utf8");
  assert.match(receive, /Weight per gallon/i);
  assert.match(detail, /Weight per gallon/);
  assert.match(apply, /aria-label="Weight per gallon"/);
  assert.match(apply, /product density/);
  assert.match(apply, /enteredDensityToLbPerGal/);
});

test("short dates use the day, and keep the year only when it is not this year", () => {
  assert.equal(formatDay("2026-11-13", 2026), "Nov 13");
  assert.equal(formatDay("2024-04-20", 2026), "Apr 20, 2024");
  assert.equal(formatDay("2026-11-13T15:00:00.000Z", 2026), "Nov 13");
});
