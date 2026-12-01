import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { blankField } from "./doc.ts";
import { applyOp } from "./ops.ts";
import { freshVarietal } from "./season.ts";
import type { FieldDoc, ScoutLog, Valve, WaterRun } from "./types.ts";
import { planWaterBounds } from "./water.ts";
import { formatDay } from "./units.ts";
import {
  blockYearOf,
  flagCardCopy,
  monthYearLabel,
  openIssueKeys,
  plantedIsoAt,
  reportTitle,
  vineHistory,
  vineIssueLog,
  vineReportCards,
  vineWaterSummary,
} from "./vine-tray.ts";

function field(): FieldDoc {
  const doc = blankField({
    id: "f", name: "Tray", rows: 2, vinesPerRow: 2, vineFt: 6, rowFt: 10, headlandFt: 0,
    lat: 34, lon: -112, elevationFt: 1000, weatherZip: "85001", timezone: "America/Phoenix", property: "Ranch", now: "2026-11-12T00:00:00.000Z",
  });
  const cab = freshVarietal({ id: "cab", name: "Cabernet", color: "#6e7f99" });
  cab.yearPlanted = 2019;
  doc.varietals = [cab];
  doc.varietalIds = ["cab", "cab", "", ""];
  const valve: Valve = { id: "v2", name: "Valve 2", color: "#9caf88", notes: "", deletedAt: null, settings: [] };
  doc.valves = [valve];
  doc.valveIds = ["", "v2", "", ""];
  return doc;
}

test("replant history names the stored date and the block year, and an original vine matches the block", () => {
  assert.equal(monthYearLabel("2024-04-20"), "Apr 2024");
  const replant = vineHistory("2024-04-20", 2019);
  assert.equal(replant.kind, "replant");
  assert.equal(replant.title, "Replanted");
  assert.equal(replant.line, `${formatDay("2024-04-20")} · Replaced dead 2019 vine`);
  const original = vineHistory("", 2019);
  assert.equal(original.kind, "original");
  if (original.kind !== "original") return;
  assert.equal(original.title, "Original block planting");
  assert.equal(original.line, "2019 · Same as Block");
  assert.equal(original.body, "This vine's history matches the block.");
  assert.equal(vineHistory("", null).kind, "original");
  const doc = field();
  doc.plantedDate = { "1": "2024-04-20" };
  assert.equal(plantedIsoAt(doc, 1, 2), "2024-04-20");
  assert.equal(plantedIsoAt(doc, 1, 1), "");
  assert.equal(blockYearOf(doc, "cab"), 2019);
  assert.equal(blockYearOf(doc, ""), null);
});

test("a tray issue is pinned to the vine and only open issues mark the map", () => {
  const log = vineIssueLog({
    id: "i1",
    title: "Trunk damage",
    note: "Dripper slow on the downhill side.",
    date: "2026-11-09",
    row: 1,
    vine: 2,
    varietalId: "ps",
    valveId: "v2",
  });
  assert.equal(log.rowNum, 1);
  assert.equal(log.vineNum, 2);
  assert.deepEqual(log.cells, [{ r: 1, v: 2 }]);
  assert.equal(log.resolvedAt, null);
  assert.equal(log.title, "Trunk damage");
  const doc = field();
  const saved = applyOp(doc, { id: "op", fieldId: doc.id, type: "scout.upsert", baseVersion: doc.version, log });
  assert.equal(saved.ok, true);
  if (!saved.ok) return;
  assert.equal(openIssueKeys(saved.doc).includes("1:2"), true);
  const resolved: ScoutLog = { ...log, resolvedAt: "2026-11-12T00:00:00.000Z" };
  const closed = applyOp(saved.doc, { id: "op2", fieldId: doc.id, type: "scout.upsert", baseVersion: saved.doc.version, log: resolved });
  assert.equal(closed.ok, true);
  if (!closed.ok) return;
  assert.equal(openIssueKeys(closed.doc).includes("1:2"), false);
  const walk = vineIssueLog({ id: "w", title: "Pierces", note: "", date: "2026-11-12", row: 1, vine: 1, varietalId: "", valveId: "" });
  walk.pestOther = "flag_walk";
  walk.pest = "flag_walk";
  walk.title = "";
  walk.kind = "event";
  const flagged = applyOp(closed.doc, { id: "op3", fieldId: doc.id, type: "scout.upsert", baseVersion: closed.doc.version, log: { ...walk, cells: [{ r: 1, v: 1 }], note: "Pierces" } });
  assert.equal(flagged.ok, true);
  if (!flagged.ok) return;
  assert.equal(openIssueKeys(flagged.doc).includes("1:1"), false);
  assert.equal(vineReportCards(flagged.doc, 1, 1)[0]?.name, "Pierces");
  assert.equal(reportTitle("Pierces"), "Pierces report");
  assert.equal(flagCardCopy("Pierces", "Nov 12", true).title, "Flagged in this report");
  assert.equal(flagCardCopy("Pierces", "Nov 12", true).body, "Pierces · Nov 12. Flags show only while this report is open.");
  assert.equal(flagCardCopy("Pierces", "Nov 12", false).title, "Not in this report");
});

test("water totals follow the plan season and skip amounts", () => {
  const bounds = planWaterBounds(2027, "2026-11-12", "01-01");
  const runs: WaterRun[] = [
    { id: "a", valveId: "v2", date: "2026-11-01", time: "08:00", minutes: 30, status: "ran", note: "", planSeason: 2027 },
    { id: "b", valveId: "v2", date: "2026-08-01", time: "08:00", minutes: 20, status: "ran", note: "" },
    { id: "c", valveId: "other", date: "2027-06-01", time: "08:00", minutes: 10, status: "ran", note: "", planSeason: 2027 },
  ];
  const summary = vineWaterSummary(runs, 2027, bounds.start, bounds.end, "v2");
  assert.equal(summary.count, 1);
  assert.equal(summary.last, "2026-11-01");
  assert.equal(vineWaterSummary(runs, 2027, bounds.start, bounds.end, "").count, 0);
  const tray = readFileSync(new URL("../../components/field/vine-tray.tsx", import.meta.url), "utf8");
  const app = readFileSync(new URL("../../components/field/field-app.tsx", import.meta.url), "utf8");
  const map = readFileSync(new URL("../../components/field/map-canvas.tsx", import.meta.url), "utf8");
  assert.match(tray, /Log a run/);
  assert.match(tray, /This vine is watered with/);
  assert.match(tray, /Resolve clears the yellow circle on the map/);
  assert.match(tray, /Included in:/);
  assert.doesNotMatch(tray, /Example · no agronomic amounts shown/);
  assert.doesNotMatch(tray, /gal|gph|oz\/vine/i);
  assert.match(app, /<VineTray/);
  assert.doesNotMatch(app, /<VineSheet/);
  assert.match(app, /Viewing report:/);
  assert.match(app, /setTrayPanel\(null\)/);
  assert.match(map, /paintFlagGlyph/);
  assert.match(map, /openIssueKeys/);
  assert.doesNotMatch(map, /#ff8a3d/);
});
