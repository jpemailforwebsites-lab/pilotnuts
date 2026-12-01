import assert from "node:assert/strict";
import test from "node:test";
import { blankField } from "./doc.ts";
import { BUILD_DEFAULTS } from "./build.ts";
import { applyOp, isDuplicateOp } from "./ops.ts";
import { freshVarietal } from "./season.ts";
import { DEFAULT_THRESHOLDS, DEFAULT_WATER, type FieldDoc, type Op } from "./types.ts";
import { emptyWeatherBook } from "./weather.ts";

const seen = new Set<Op["type"]>();

function step(doc: FieldDoc | null, op: Op): FieldDoc {
  seen.add(op.type);
  const next = applyOp(doc, op);
  if (!next.ok) throw new Error(`${op.type}: ${next.reason}`);
  return next.doc;
}

test("every edit type applies on the phone with no network", () => {
  const seed = blankField({
    id: "f",
    name: "North",
    rows: 2,
    vinesPerRow: 2,
    vineFt: 6,
    rowFt: 10,
    headlandFt: 12,
    lat: 33.4,
    lon: -112,
    elevationFt: 1000,
    weatherZip: "85001",
    timezone: "America/Phoenix",
    property: "Home ranch",
    now: "2026-03-01T12:00:00.000Z",
  });
  let doc = step(null, { id: "create", fieldId: "f", type: "field.create", doc: seed, baseVersion: 0 });
  doc = step(doc, { id: "meta", fieldId: "f", type: "field.meta", baseVersion: 0, patch: { name: "North block", property: "Home ranch" } });
  doc = step(doc, { id: "expand", fieldId: "f", type: "field.expand", baseVersion: 0, top: 0, bottom: 0, start: 0, end: 1 });
  doc = step(doc, {
    id: "paint",
    fieldId: "f",
    type: "paint",
    baseVersion: 0,
    cells: [{ r: 1, v: 1, state: "live", before: "vacant" }],
  });
  doc = step(doc, {
    id: "edges",
    fieldId: "f",
    type: "edges",
    baseVersion: 0,
    rows: [{ row: 2, before: doc.edges[1], after: { ...doc.edges[1], end: doc.vinesPerRow - 1 } }],
  });
  doc = step(doc, {
    id: "valve",
    fieldId: "f",
    type: "valve.create",
    baseVersion: 0,
    valve: { id: "v", name: "Set 1", color: "#7d9a78", notes: "", deletedAt: null, settings: [{ emitters: 1, gph: 0.5, from: "2026-01-01" }] },
    cells: [{ r: 1, v: 1, before: "" }],
  });
  const varietal = freshVarietal({ id: "g", name: "Grenache", color: "#6e7f99" });
  doc = step(doc, { id: "var", fieldId: "f", type: "varietal.create", baseVersion: 0, varietal, cells: [{ r: 1, v: 2, before: "" }] });
  doc = step(doc, { id: "assign", fieldId: "f", type: "assign", kind: "varietal", targetId: "g", baseVersion: 0, cells: [{ r: 1, v: 1, before: "" }] });
  doc = step(doc, { id: "crop", fieldId: "f", type: "crop.assign", cropId: "grape", varietalId: null, baseVersion: 0, cells: [{ r: 1, v: 1, beforeCrop: "", beforeVarietal: "g" }] });
  doc = step(doc, { id: "vpatch", fieldId: "f", type: "valve.patch", valveId: "v", baseVersion: 0, name: "Set A" });
  doc = step(doc, {
    id: "run",
    fieldId: "f",
    type: "run.upsert",
    baseVersion: 0,
    run: { id: "run1", valveId: "v", date: "2026-06-01", time: "05:30", minutes: 60, status: "ran", note: "" },
  });
  doc = step(doc, { id: "rundel", fieldId: "f", type: "run.delete", baseVersion: 0, runId: "run1" });
  doc = step(doc, {
    id: "sched",
    fieldId: "f",
    type: "schedule.upsert",
    baseVersion: 0,
    schedule: {
      id: "sch",
      valveId: "v",
      monthFrom: 5,
      monthTo: 9,
      mode: "weekdays",
      weekdays: [1],
      everyN: 1,
      anchor: "2026-05-04",
      startTime: "05:00",
      minutes: 60,
      active: true,
      reason: "",
    },
  });
  doc = step(doc, { id: "schdel", fieldId: "f", type: "schedule.delete", baseVersion: 0, scheduleId: "sch" });
  doc = step(doc, {
    id: "maint",
    fieldId: "f",
    type: "maint.add",
    baseVersion: 0,
    entry: { id: "m", valveId: "v", date: "2026-06-02", kind: "emitter", note: "Replaced" },
  });
  doc = step(doc, { id: "maintdel", fieldId: "f", type: "maint.delete", baseVersion: 0, entryId: "m" });
  doc = step(doc, {
    id: "labor",
    fieldId: "f",
    type: "labor.upsert",
    baseVersion: 0,
    entry: { id: "lab", date: "2026-06-03", task: "Tucking", crew: 2, workers: "Ana", hours: 4, category: "canopy" },
  });
  doc = step(doc, { id: "labdel", fieldId: "f", type: "labor.delete", baseVersion: 0, entryId: "lab" });
  const project = {
    id: "p1",
    name: "Nets",
    category: "pest" as const,
    targetHours: 16,
    varietalId: null,
    valveId: null,
    notes: "",
    status: "active" as const,
    createdAt: "2026-10-01T00:00:00.000Z",
    updatedAt: "2026-10-01T00:00:00.000Z",
    deletedAt: null,
  };
  doc = step(doc, { id: "proj", fieldId: "f", type: "project.upsert", baseVersion: 0, project });
  doc = step(doc, { id: "projadd", fieldId: "f", type: "project.add", baseVersion: 0, project: { ...project, id: "p2", name: "Pruning", category: "canopy" } });
  doc = step(doc, { id: "projup", fieldId: "f", type: "project.update", baseVersion: 0, project: { ...project, notes: "R1-18" } });
  doc = step(doc, {
    id: "laboradd",
    fieldId: "f",
    type: "labor.add",
    baseVersion: 0,
    entry: { id: "lab2", date: "2026-06-04", task: "Netting", crew: 1, workers: "", hours: 2, category: "pest", projectId: "p1", projectName: "Nets" },
  });
  doc = step(doc, {
    id: "laborup",
    fieldId: "f",
    type: "labor.update",
    baseVersion: 0,
    entry: { id: "lab2", date: "2026-06-04", task: "Netting", crew: 1, workers: "", hours: 3, category: "pest", projectId: "p1", projectName: "Nets" },
  });
  doc = step(doc, {
    id: "bulk",
    fieldId: "f",
    type: "labor.bulkAdd",
    baseVersion: 0,
    entries: [{ id: "lab3", date: "2026-06-05", task: "Mow", crew: 1, workers: "", hours: 1, category: "field", projectName: "Mowing" }],
  });
  doc = step(doc, { id: "projdel", fieldId: "f", type: "project.delete", baseVersion: 0, projectId: "p2" });
  doc = step(doc, {
    id: "spray",
    fieldId: "f",
    type: "spray.upsert",
    baseVersion: 0,
    spray: { id: "sp", date: "2026-05-01", time: "06:00", product: "Sulfur", target: "Mildew", phiDays: 7, reiHours: 24, varietalId: "", note: "" },
  });
  doc = step(doc, { id: "spraydel", fieldId: "f", type: "spray.delete", baseVersion: 0, sprayId: "sp" });
  doc = step(doc, { id: "water", fieldId: "f", type: "water.prefs", baseVersion: 0, prefs: doc.water });
  const book = emptyWeatherBook();
  doc = step(doc, {
    id: "wx",
    fieldId: "f",
    type: "weather.prefs",
    baseVersion: 0,
    gddMode: book.gddMode,
    gddModified: false,
    budBreak: null,
    stageMode: "auto",
    thresholds: { ...DEFAULT_THRESHOLDS },
    winklerContext: "Site note",
  });
  doc = step(doc, {
    id: "manual",
    fieldId: "f",
    type: "weather.manual",
    baseVersion: 0,
    entry: { date: "2026-06-01", rainIn: 0.1, lowF: 55, hail: false, windMph: 4, note: "" },
  });
  doc = step(doc, { id: "manualdel", fieldId: "f", type: "weather.manual.delete", baseVersion: 0, date: "2026-06-01" });
  doc = step(doc, { id: "frost", fieldId: "f", type: "weather.frost", baseVersion: 0, note: { id: "fr", date: "2026-03-02", note: "32" } });
  doc = step(doc, { id: "point", fieldId: "f", type: "weather.point", baseVersion: 0, point: { kind: "grid" } });
  doc = step(doc, { id: "vpatch2", fieldId: "f", type: "varietal.patch", baseVersion: 0, varietal: { ...doc.varietals[0], notes: "Hill" } });
  doc = step(doc, {
    id: "pheno",
    fieldId: "f",
    type: "pheno.upsert",
    baseVersion: 0,
    entry: { id: "ph", varietalId: "g", kind: "bloom", date: "2026-05-01", note: "" },
  });
  doc = step(doc, { id: "phenodel", fieldId: "f", type: "pheno.delete", baseVersion: 0, entryId: "ph" });
  doc = step(doc, {
    id: "ripe",
    fieldId: "f",
    type: "ripeness.upsert",
    baseVersion: 0,
    sample: { id: "s", date: "2026-08-01", varietalId: "g", brixTenths: 210, ph: 3.4, ta: 6, berries: 100, method: "Random" },
  });
  doc = step(doc, { id: "ripedel", fieldId: "f", type: "ripeness.delete", baseVersion: 0, sampleId: "s" });
  doc = step(doc, {
    id: "pick",
    fieldId: "f",
    type: "harvest.upsert",
    baseVersion: 0,
    record: { id: "h", date: "2026-09-01", varietalId: "g", tons: 1, plantedAcres: 1, plantedVines: 1 },
  });
  doc = step(doc, { id: "pickdel", fieldId: "f", type: "harvest.delete", baseVersion: 0, recordId: "h" });
  doc = step(doc, {
    id: "scout",
    fieldId: "f",
    type: "scout.upsert",
    baseVersion: 0,
    log: {
      id: "log",
      kind: "watch",
      date: "2026-06-04",
      scope: "field",
      varietalId: "",
      valveId: "",
      cells: [],
      note: "Walked",
      photos: [],
      pest: "",
      pestOther: "",
      severityMode: "",
      incidencePct: null,
      severityPct: null,
      scale: null,
      replant: "",
    },
  });
  doc = step(doc, { id: "scoutdel", fieldId: "f", type: "scout.delete", baseVersion: 0, logId: "log" });
  doc = step(doc, {
    id: "soil",
    fieldId: "f",
    type: "soil.upsert",
    baseVersion: 0,
    entry: { id: "soil", date: "2026-04-01", kind: "soil", varietalId: "", lab: "Lab", note: "" },
  });
  doc = step(doc, { id: "soildel", fieldId: "f", type: "soil.delete", baseVersion: 0, entryId: "soil" });
  doc = step(doc, {
    id: "fert",
    fieldId: "f",
    type: "fert.upsert",
    baseVersion: 0,
    entry: { id: "fert", date: "2026-04-02", product: "Urea", lbNPerAcre: 20, varietalId: "", note: "" },
  });
  doc = step(doc, { id: "fertdel", fieldId: "f", type: "fert.delete", baseVersion: 0, entryId: "fert" });
  doc = step(doc, {
    id: "water",
    fieldId: "f",
    type: "waterTest.upsert",
    baseVersion: 0,
    test: {
      id: "wt",
      date: "2026-05-02",
      sourceType: "well",
      sourceName: "Well 4",
      nitratePpm: 10,
      nitrateUnits: "NO3-N",
      ph: 7.2,
    },
  });
  assert.equal(doc.waterTests?.[0]?.ph, 7.2);
  doc = step(doc, { id: "waterdel", fieldId: "f", type: "waterTest.delete", baseVersion: 0, testId: "wt" });
  assert.equal(doc.waterTests, undefined);
  doc = step(doc, {
    id: "vigor",
    fieldId: "f",
    type: "vigor.upsert",
    baseVersion: 0,
    record: {
      id: "vg",
      varietalId: "g",
      season: 2026,
      date: "2026-05-20",
      read: "bloom",
      vigor: "medium",
      tips: null,
      laterals: null,
      canopy: null,
      photos: [],
      note: "",
      savedAt: "2026-05-20T00:00:00.000Z",
    },
  });
  doc = step(doc, { id: "vigordel", fieldId: "f", type: "vigor.delete", baseVersion: 0, recordId: "vg" });
  doc = step(doc, { id: "stage", fieldId: "f", type: "stage.set", baseVersion: 0, season: 2026, stage: "Bloom", setAt: "2026-05-01T00:00:00.000Z" });
  assert.equal(doc.seasonStages?.[0]?.stage, "Bloom");
  assert.equal(doc.seasonView, 2026);
  doc = step(doc, { id: "seasonview", fieldId: "f", type: "season.view", baseVersion: 0, season: 2027 });
  assert.equal(doc.seasonView, 2027);
  assert.equal(doc.seasonStages?.[0]?.stage, "Bloom");
  doc = step(doc, { id: "posts", fieldId: "f", type: "field.posts", baseVersion: 0, posts: { show: true, every: 4, primary: true } });
  doc = step(doc, { id: "build", fieldId: "f", type: "field.build", baseVersion: 0, build: BUILD_DEFAULTS });
  doc = step(doc, {
    id: "warn",
    fieldId: "f",
    type: "weather.warn",
    baseVersion: 0,
    warn: { v: 1, level: "normal", hazards: { frost: true, heat: true, wind: true, storms: true, rain: true, smoke: true }, adjust: {} },
  });
  doc = step(doc, { id: "ent", fieldId: "f", type: "entity.delete", kind: "varietal", entityId: "g", baseVersion: 0 });
  doc = step(doc, { id: "replace", fieldId: "f", type: "field.replace", baseVersion: 0, doc: { ...doc, name: "North block" } });
  doc = step(doc, { id: "del", fieldId: "f", type: "field.delete", baseVersion: 0 });
  doc = step(doc, { id: "restore", fieldId: "f", type: "field.restore", baseVersion: 0 });
  doc = step(doc, { id: "del2", fieldId: "f", type: "field.delete", baseVersion: 0 });
  doc = step(doc, { id: "purge", fieldId: "f", type: "field.purge", baseVersion: 0 });
  assert.equal(doc.purgedAt != null, true);
  assert.equal(doc.water.efficiency, DEFAULT_WATER.efficiency);
  const required = {
    "field.create": true,
    "field.meta": true,
    "field.delete": true,
    "field.purge": true,
    "field.restore": true,
    "field.expand": true,
    "field.replace": true,
    "field.posts": true,
    "field.build": true,
    paint: true,
    edges: true,
    "valve.create": true,
    "varietal.create": true,
    assign: true,
    "crop.assign": true,
    "entity.delete": true,
    "valve.patch": true,
    "run.upsert": true,
    "run.delete": true,
    "schedule.upsert": true,
    "schedule.delete": true,
    "maint.add": true,
    "maint.delete": true,
    "labor.upsert": true,
    "labor.add": true,
    "labor.update": true,
    "labor.delete": true,
    "labor.bulkAdd": true,
    "project.upsert": true,
    "project.add": true,
    "project.update": true,
    "project.delete": true,
    "spray.upsert": true,
    "spray.delete": true,
    "water.prefs": true,
    "weather.prefs": true,
    "weather.warn": true,
    "weather.manual": true,
    "weather.manual.delete": true,
    "weather.frost": true,
    "weather.point": true,
    "varietal.patch": true,
    "pheno.upsert": true,
    "pheno.delete": true,
    "ripeness.upsert": true,
    "ripeness.delete": true,
    "harvest.upsert": true,
    "harvest.delete": true,
    "scout.upsert": true,
    "scout.delete": true,
    "soil.upsert": true,
    "soil.delete": true,
    "fert.upsert": true,
    "fert.delete": true,
    "vigor.upsert": true,
    "vigor.delete": true,
    "waterTest.upsert": true,
    "waterTest.delete": true,
    "stage.set": true,
    "season.view": true,
  } satisfies Record<Op["type"], true>;
  for (const type of Object.keys(required) as Op["type"][]) {
    assert.equal(seen.has(type), true, type);
  }
});

test("a repeat hours save and a repeat mark are ignored", () => {
  const entry = { id: "lab", date: "2026-06-03", task: "Tucking", crew: 1, workers: "", hours: 2.4, category: "canopy" as const, varietalId: "", valveId: "", note: "" };
  const first: Op = { id: "op-1", clientId: "lab", fieldId: "f", type: "labor.upsert", baseVersion: 0, entry };
  const again: Op = { id: "op-2", clientId: "lab", fieldId: "f", type: "labor.upsert", baseVersion: 0, entry: { ...entry } };
  const edited: Op = { id: "op-3", clientId: "lab", fieldId: "f", type: "labor.upsert", baseVersion: 0, entry: { ...entry, hours: 3 } };
  assert.equal(isDuplicateOp(again, [first]), true);
  assert.equal(isDuplicateOp(edited, [first]), false);
  const mark: Op = { id: "m1", clientId: "m1", fieldId: "f", type: "paint", baseVersion: 0, cells: [{ r: 1, v: 1, state: "dead", before: "live" }] };
  const markAgain: Op = { id: "m2", clientId: "m1", fieldId: "f", type: "paint", baseVersion: 0, cells: [{ r: 1, v: 1, state: "dead", before: "live" }] };
  assert.equal(isDuplicateOp(markAgain, [mark]), true);
});
