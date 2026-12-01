import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { clearApplyScope, readApplyScope, writeApplyScope } from "./apply-scope.ts";
import { withAge } from "./baby-block.ts";
import { blankField, normalizeDoc } from "./doc.ts";
import { applyOp } from "./ops.ts";
import { theoryLine } from "./plan-basis.ts";
import { fieldStage, matureAdvanceTarget, stageSetOp } from "./phenology.ts";
import { freshVarietal } from "./season.ts";
import { timelineRows, timelineTotals } from "./timeline.ts";
import type { FieldDoc, LaborEntry, Op, ScoutLog, Valve, WaterRun } from "./types.ts";
import { keptRunDraft } from "./water-form.ts";
import { planWaterBounds, runsForWaterSeason } from "./water.ts";

function read(path: string): string {
  return readFileSync(new URL(path, import.meta.url), "utf8");
}

function field(): FieldDoc {
  const doc = blankField({
    id: "f", name: "Stress", rows: 2, vinesPerRow: 2, vineFt: 6, rowFt: 10, headlandFt: 0,
    lat: 34, lon: -112, elevationFt: 1000, weatherZip: "85001", timezone: "America/Phoenix", property: "Ranch", now: "2026-11-12T18:00:00.000Z",
  });
  const valve: Valve = {
    id: "v1", name: "Valve 1", color: "#c4a574", notes: "", deletedAt: null,
    settings: [{ emitters: 2, gph: 0.5, from: "2020-01-01" }],
  };
  doc.valves = [valve];
  doc.seasonView = 2027;
  return doc;
}

function step(doc: FieldDoc, op: Op): FieldDoc {
  const next = applyOp(doc, op);
  if (!next.ok) throw new Error(`${op.type}: ${next.reason}`);
  return next.doc;
}

function hours(doc: FieldDoc, season: number): string {
  return timelineTotals(timelineRows(doc, "field", season)).hours;
}

function labor(id: string, date: string, amount: number, task = "Pruning"): LaborEntry {
  return { id, date, task, crew: 1, workers: "", hours: amount, category: "field", varietalId: "", valveId: "" };
}

function issue(id: string, date: string, title: string): ScoutLog {
  return {
    id,
    kind: "watch",
    date,
    scope: "field",
    varietalId: "",
    valveId: "",
    cells: [],
    note: title,
    photos: [],
    pest: "",
    pestOther: "",
    severityMode: "",
    incidencePct: null,
    severityPct: null,
    scale: null,
    replant: "",
    title,
  };
}

test("apply scope is remembered per field for the session", () => {
  clearApplyScope();
  assert.equal(readApplyScope("stress"), null);
  writeApplyScope("stress", { whole: false, picked: ["zin"] });
  writeApplyScope("other", { whole: true, picked: [] });
  assert.deepEqual(readApplyScope("stress"), { whole: false, picked: ["zin"] });
  assert.deepEqual(readApplyScope("other"), { whole: true, picked: [] });
  writeApplyScope("stress", { whole: false, picked: ["zin", "gren"] });
  assert.deepEqual(readApplyScope("stress")?.picked, ["zin", "gren"]);
  const apply = read("../../components/apply/ApplyComposer.tsx");
  assert.match(apply, /readApplyScope/);
  assert.match(apply, /writeApplyScope/);
  assert.match(apply, /Send to \$\{scopeNames\}/);
  assert.match(apply, /whole \? "Whole field"/);
  clearApplyScope();
});

test("new labor, issues, and water runs take the plan season, and older rows stay put", () => {
  let doc = field();
  const valve = doc.valves[0]!;
  doc = step(doc, { id: "p", fieldId: doc.id, type: "labor.upsert", baseVersion: doc.version, entry: labor("prune", "2026-11-12", 4, "Pruning Zin") });
  doc = step(doc, { id: "h", fieldId: doc.id, type: "labor.upsert", baseVersion: doc.version, entry: labor("home", "2026-11-12", 2, "Home plus") });
  doc = step(doc, { id: "dated", fieldId: doc.id, type: "labor.upsert", baseVersion: doc.version, entry: labor("march", "2027-03-01", 1, "March") });
  assert.equal(doc.labor.find((row) => row.id === "prune")?.planSeason, 2027);
  assert.equal(doc.labor.find((row) => row.id === "march")?.date, "2027-03-01");
  assert.equal(doc.labor.find((row) => row.id === "march")?.planSeason, 2027);
  assert.equal(hours(doc, 2027), "7 h");
  assert.equal(hours(doc, 2026), "—");

  const posted = issue("emitter", "2026-11-12", "Cleared emitter");
  doc = step(doc, { id: "issue", fieldId: doc.id, type: "scout.upsert", baseVersion: doc.version, log: posted });
  assert.equal(doc.scouts.find((row) => row.id === "emitter")?.planSeason, 2027);
  const stored = doc.scouts.find((row) => row.id === "emitter")!;
  const { planSeason: _drop, ...withoutStamp } = stored;
  doc = step(doc, {
    id: "resolve",
    fieldId: doc.id,
    type: "scout.upsert",
    baseVersion: doc.version,
    log: { ...withoutStamp, resolvedAt: "2026-11-12T20:00:00.000Z", resolvedNote: "Cleared emitter" },
  });
  assert.equal(doc.scouts.find((row) => row.id === "emitter")?.planSeason, 2027);
  const issues2027 = timelineRows(doc, "field", 2027).filter((row) => row.type === "issue");
  const issues2026 = timelineRows(doc, "field", 2026).filter((row) => row.type === "issue" && row.ref.kind === "issue" && row.ref.id === "emitter");
  assert.equal(issues2027.some((row) => row.ref.kind === "issue" && row.ref.id === "emitter" && row.resolved), true);
  assert.equal(issues2026.length, 0);

  const run: WaterRun = { id: "run-27", valveId: valve.id, date: "2026-11-12", time: "06:00", minutes: 60, status: "ran", note: "" };
  doc = step(doc, { id: "run", fieldId: doc.id, type: "run.upsert", baseVersion: doc.version, run });
  assert.equal(doc.runs.find((row) => row.id === "run-27")?.planSeason, 2027);
  const dated = { ...run, id: "run-march", date: "2027-03-01", minutes: 45 };
  doc = step(doc, { id: "run2", fieldId: doc.id, type: "run.upsert", baseVersion: doc.version, run: dated });
  assert.equal(doc.runs.find((row) => row.id === "run-march")?.date, "2027-03-01");
  assert.equal(doc.runs.find((row) => row.id === "run-march")?.planSeason, 2027);
  assert.equal(timelineRows(doc, "field", 2027).some((row) => row.id === "water:run-27"), true);
  assert.equal(timelineRows(doc, "field", 2026).some((row) => row.id === "water:run-27"), false);

  const old = labor("old", "2026-04-01", 3, "Old prune");
  doc = { ...doc, labor: [...doc.labor, old] };
  doc = step(doc, { id: "edit-old", fieldId: doc.id, type: "labor.upsert", baseVersion: doc.version, entry: { ...old, hours: 3.5 } });
  assert.equal(doc.labor.find((row) => row.id === "old")?.planSeason, undefined);
  assert.equal(timelineRows(doc, "field", 2026).some((row) => row.id === "labor:old"), true);
  assert.equal(timelineRows(doc, "field", 2027).some((row) => row.id === "labor:old"), false);

  const oldIssue = issue("old-issue", "2026-05-01", "Old leak");
  doc = { ...doc, scouts: [...doc.scouts, oldIssue] };
  doc = step(doc, {
    id: "resolve-old",
    fieldId: doc.id,
    type: "scout.upsert",
    baseVersion: doc.version,
    log: { ...oldIssue, resolvedAt: "2026-11-12T21:00:00.000Z", resolvedNote: "done" },
  });
  assert.equal(doc.scouts.find((row) => row.id === "old-issue")?.planSeason, undefined);
  assert.equal(timelineRows(doc, "field", 2026).some((row) => row.ref.kind === "issue" && row.ref.id === "old-issue"), true);
  assert.equal(timelineRows(doc, "field", 2027).some((row) => row.ref.kind === "issue" && row.ref.id === "old-issue"), false);

  const reloaded = normalizeDoc(JSON.parse(JSON.stringify(doc)));
  assert.equal(reloaded.labor.find((row) => row.id === "prune")?.planSeason, 2027);
  assert.equal(reloaded.labor.find((row) => row.id === "old")?.planSeason, undefined);
  assert.equal(reloaded.runs.find((row) => row.id === "run-27")?.planSeason, 2027);
  assert.equal(reloaded.scouts.find((row) => row.id === "emitter")?.planSeason, 2027);
  const junk = normalizeDoc({ ...reloaded, labor: [{ ...labor("junk", "2026-01-01", 1), planSeason: 12 as never }] });
  assert.equal(junk.labor.find((row) => row.id === "junk")?.planSeason, undefined);
});

test("every block at Post can advance to the next season's Dormant, and the baby rollover is unchanged", () => {
  assert.deepEqual(matureAdvanceTarget("Post", 2027), { stage: "Dormant", season: 2028 });
  assert.deepEqual(matureAdvanceTarget("Harvest", 2027), { stage: "Post", season: 2027 });
  assert.equal(matureAdvanceTarget("Dormant", 2027)?.season, 2027);
  let doc = field();
  doc = step(doc, stageSetOp(doc, 2027, "Post", "2027-10-01T00:00:00.000Z"));
  assert.equal(fieldStage(doc, 2027), "Post");
  assert.equal(fieldStage(doc, 2028), "Dormant");
  doc = step(doc, stageSetOp(doc, 2028, "Dormant", "2027-11-12T00:00:00.000Z"));
  assert.equal(doc.seasonView, 2028);
  assert.equal(fieldStage(doc, 2028), "Dormant");
  assert.equal(fieldStage(doc, 2027), "Post");
  const bar = read("../../components/field/stage-bar.tsx");
  assert.match(bar, /commitAt\(props\.season \+ 1, "Dormant"\)/);
  assert.match(bar, /Step back to/);
  assert.match(bar, /commitBaby/);
  assert.match(bar, /seasonViewOp/);
  assert.match(bar, /if \(forward\) setCard\(target\)/);
  assert.match(bar, /sp-stage-acts-line/);
});

test("plan header stage and send count follow the selected season and scope", () => {
  const doc = field();
  doc.seasonStages = [{ season: 2027, stage: "Post", setAt: "2027-10-01T00:00:00.000Z" }];
  const zin = freshVarietal({ id: "zin", name: "Zin Old", color: "#7a1f2b" });
  let gren = freshVarietal({ id: "gren", name: "Grenache Baby", color: "#6a8f4e" });
  gren = { ...withAge(gren, "baby1", 2027), blockStage: { season: 2027, stage: "Grow", setAt: "2027-06-01T00:00:00.000Z" } };
  doc.varietals = [zin, gren];
  doc.fertilizers = [
    { id: "z1", date: "2026-11-12", planSeason: 2027, product: "Urea", lbNPerAcre: 1, varietalId: "zin", note: "", eventId: "same" },
    { id: "z2", date: "2026-11-12", planSeason: 2027, product: "Urea", lbNPerAcre: 1, varietalId: "zin", note: "", eventId: "same" },
    { id: "g1", date: "2026-11-12", planSeason: 2027, product: "Kelp", lbNPerAcre: 0, varietalId: "gren", note: "" },
    { id: "old", date: "2026-05-01", product: "Compost", lbNPerAcre: 1, varietalId: "", note: "" },
    { id: "y28", date: "2028-04-01", planSeason: 2028, product: "Urea", lbNPerAcre: 1, varietalId: "zin", note: "" },
  ];
  const whole = theoryLine(doc, "field", 2027);
  assert.equal(whole.stage, null);
  assert.deepEqual(whole.stageDots?.map((dot) => dot.stage), ["Post", "Grow"]);
  assert.equal(theoryLine(doc, "zin", 2027).stage, "Post");
  assert.equal(theoryLine(doc, "gren", 2027).stage, "Grow");
  assert.equal(theoryLine(doc, "field", 2027).sends, 2);
  assert.equal(theoryLine(doc, "zin", 2027).sends, 1);
  assert.equal(theoryLine(doc, "gren", 2027).sends, 1);
  assert.equal(theoryLine(doc, "field", 2026).sends, 1);
  assert.equal(theoryLine(doc, "zin", 2028).sends, 1);
  assert.equal(theoryLine(doc, "field", 2027).sends, timelineRows(doc, "field", 2027).filter((row) => row.type === "send").length);
  assert.equal(theoryLine(doc, "field", 2026).sends, 1);
});

test("plan water sheet uses the selected season, and a saved form keeps valve and date", () => {
  assert.deepEqual(planWaterBounds(2026, "2026-11-12", "01-01"), { start: "2026-01-01", end: "2026-11-12" });
  assert.deepEqual(planWaterBounds(2027, "2026-11-12", "01-01"), { start: "2027-01-01", end: "2027-12-31" });
  const runs: WaterRun[] = [
    { id: "apr", valveId: "v1", date: "2027-04-01", time: "06:00", minutes: 60, status: "ran", note: "" },
    { id: "stamped", valveId: "v1", date: "2026-11-12", time: "06:00", minutes: 30, status: "ran", note: "", planSeason: 2027 },
    { id: "old", valveId: "v1", date: "2026-06-01", time: "06:00", minutes: 20, status: "ran", note: "" },
  ];
  const y2027 = planWaterBounds(2027, "2026-11-12", "01-01");
  const y2026 = planWaterBounds(2026, "2026-11-12", "01-01");
  assert.deepEqual(runsForWaterSeason(runs, 2027, y2027.start, y2027.end).map((run) => run.id).sort(), ["apr", "stamped"]);
  assert.deepEqual(runsForWaterSeason(runs, 2026, y2026.start, y2026.end).map((run) => run.id), ["old"]);
  const kept = keptRunDraft("v1", "2026-11-12");
  assert.equal(kept.valveId, "v1");
  assert.equal(kept.date, "2026-11-12");
  assert.equal(kept.minutes, "");
  assert.equal(kept.focus, "minutes");
  const panel = read("../../components/field/water-panel.tsx");
  assert.match(panel, /keptRunDraft\(valveId, date\)/);
  assert.match(panel, /minutesRef/);
  assert.match(panel, /planSeason/);
  assert.match(panel, /Pick a valve, a date, and whole minutes from 1 to 1440\./);
  assert.match(panel, /Season from \{formatDay\(season\)\} through \{formatDay\(through\)\}/);
  const home = read("../../components/field/water-home.tsx");
  assert.match(home, /planSeason=\{props\.season\}/);
});
