import assert from "node:assert/strict";
import test from "node:test";
import { blankField } from "./doc.ts";
import { makeBlockSample } from "./sample.ts";
import { freshVarietal } from "./season.ts";
import {
  filterTimeline,
  groupTimeline,
  timelineRows,
  timelineTotals,
  weekStart,
  type TimelineRow,
} from "./timeline.ts";
import type { FieldDoc, LaborEntry, Spray } from "./types.ts";
import { addDays } from "./water.ts";

const NOW = "2026-11-09T18:00:00.000Z";

function sample(): FieldDoc {
  return makeBlockSample(NOW);
}

function row(date: string, id = date): TimelineRow {
  return {
    id,
    date,
    type: "labor",
    scope: { id: "field", name: "Whole field", color: "#e0b84c" },
    title: id,
    sub: "",
    right: "1 h",
    ref: { kind: "labor", id },
    hours: 1,
  };
}

test("sample field lists each current-season record once on whole field", () => {
  const doc = sample();
  const season = 2026;
  const rows = timelineRows(doc, "field", season);
  const sends = rows.filter((item) => item.type === "send");
  const labor = rows.filter((item) => item.type === "labor");
  const issues = rows.filter((item) => item.type === "issue");
  assert.equal(sends.length, 2);
  assert.equal(labor.length, 2);
  assert.equal(issues.length, 1);
  assert.equal(rows.filter((item) => item.type === "test").length, 0);
  assert.equal(rows.filter((item) => item.type === "water").length, 0);
  assert.equal(rows.filter((item) => item.type === "harvest").length, 0);
  assert.equal(rows.filter((item) => item.type === "stage").length, 0);
  assert.equal(rows.length, 5);
  assert.deepEqual(sends.map((item) => item.title).sort(), ["Compost", "Kelp extract"]);
  assert.equal(new Set(sends.map((item) => item.id)).size, 2);
  const kelp = sends.find((item) => item.title === "Kelp extract")!;
  assert.equal(kelp.scope.name, "Whole field");
  assert.match(kelp.sub, /Foliar/);
  assert.match(kelp.sub, /6:00 am/);
  assert.equal(kelp.right, "K 8.1 g/ac");
  assert.doesNotMatch(kelp.sub, /est\. split/);
  assert.equal(timelineTotals(rows).sends, "2");
  assert.equal(timelineTotals(rows).hours, "5.5 h");
  assert.equal(timelineTotals(rows).gallons, "—");
  assert.equal(timelineTotals(rows).tons, "—");
  const onlyLabor = filterTimeline(rows, "labor");
  assert.equal(onlyLabor.length, 2);
  assert.ok(onlyLabor.every((item) => item.type === "labor"));
  const hours = Math.round(onlyLabor.reduce((sum, item) => sum + (item.hours ?? 0), 0) * 10) / 10;
  assert.equal(hours, 5.5);
  assert.equal(timelineTotals(rows).hours, "5.5 h");
});

test("a whole-field send is one row on the field and one on each varietal", () => {
  const doc = sample();
  const fieldSends = timelineRows(doc, "field", 2026).filter((item) => item.type === "send");
  assert.equal(fieldSends.length, 2);
  for (const varietal of doc.varietals) {
    const rows = timelineRows(doc, varietal.id, 2026);
    const sends = rows.filter((item) => item.type === "send");
    assert.equal(sends.length, 2, varietal.name);
    assert.equal(new Set(sends.map((item) => item.id)).size, 2);
    assert.match(sends[0]!.sub, /est\. split/);
    assert.match(sends[0]!.sub, /from Whole field send/);
    assert.equal(rows.filter((item) => item.title === "Set change").length, 0);
    assert.equal(rows.filter((item) => item.type === "issue").length, 0);
    assert.equal(rows.filter((item) => item.title === "Tucking").length, varietal.name === "Cabernet" ? 1 : 0);
  }
  const cab = doc.varietals[0]!.id;
  const kelp = doc.sprays[0]!;
  doc.sprays = doc.sprays.map((item) => item.id === kelp.id ? { ...item, eventId: "evt-kelp" } : item);
  doc.sprays.push({ ...kelp, id: "kelp-copy", varietalId: cab, eventId: "evt-kelp" });
  const again = timelineRows(doc, "field", 2026).filter((item) => item.title === "Kelp extract");
  assert.equal(again.length, 1);
  const onCab = timelineRows(doc, cab, 2026).filter((item) => item.title === "Kelp extract");
  assert.equal(onCab.length, 1);
});

test("stored shares stay on the varietal that has one, without an est. split", () => {
  const doc = blankField({
    id: "f", name: "Block", rows: 1, vinesPerRow: 1, vineFt: 6, rowFt: 10, headlandFt: 0,
    lat: null, lon: null, weatherZip: null, now: NOW,
  });
  doc.varietals = [
    freshVarietal({ id: "cab", name: "Cabernet", color: "#6e7f99" }),
    freshVarietal({ id: "mer", name: "Merlot", color: "#8d6d78" }),
  ];
  doc.fertilizers = [{
    id: "compost",
    date: "2026-06-01",
    product: "Compost",
    lbNPerAcre: 0,
    varietalId: "",
    note: "",
    eventId: "evt",
    allocations: [
      { varietalId: "cab", share: 0.4, acres: 1 },
      { varietalId: "mer", share: 0, acres: 0 },
    ],
  }];
  assert.equal(timelineRows(doc, "field", 2026).filter((item) => item.type === "send").length, 1);
  const cab = timelineRows(doc, "cab", 2026).find((item) => item.type === "send")!;
  assert.match(cab.sub, /from Whole field send/);
  assert.doesNotMatch(cab.sub, /est\. split/);
  assert.equal(timelineRows(doc, "mer", 2026).filter((item) => item.type === "send").length, 0);
  const own: Spray = {
    id: "sulfur",
    date: "2026-06-02",
    time: "",
    product: "Sulfur",
    target: "",
    phiDays: 0,
    reiHours: 0,
    varietalId: "cab",
    note: "",
  };
  doc.sprays = [own];
  assert.equal(timelineRows(doc, "field", 2026).filter((item) => item.title === "Sulfur").length, 1);
  assert.equal(timelineRows(doc, "cab", 2026).filter((item) => item.title === "Sulfur").length, 1);
  assert.equal(timelineRows(doc, "mer", 2026).filter((item) => item.title === "Sulfur").length, 0);
});

test("labor, tests, water, issues, harvest and stage follow scope", () => {
  const doc = sample();
  const cab = doc.varietals[0]!.id;
  const other = doc.varietals[1]!.id;
  const deleted: LaborEntry = { ...doc.labor[0]!, id: "gone", deletedAt: NOW, task: "Gone" };
  const old: LaborEntry = { ...doc.labor[0]!, id: "old", date: "2025-08-01", task: "Old tuck", hours: 9 };
  doc.labor = [...doc.labor, deleted, old];
  doc.soils = [{
    id: "test-1",
    date: "2026-08-01",
    kind: "petiole",
    varietalId: cab,
    lab: "",
    note: "",
    testId: "1",
    element: "N",
    method: "Lab",
    value: 2.1,
  }];
  doc.vigor = [{
    id: "vig",
    varietalId: cab,
    season: 2026,
    date: "2026-05-02",
    read: "bloom",
    vigor: "vigorous",
    tips: null,
    laterals: null,
    canopy: null,
    photos: [],
    note: "",
    savedAt: NOW,
  }];
  doc.runs = [
    { id: "skip", valveId: doc.valves[0]!.id, date: "2026-11-01", time: "05:00", minutes: 30, status: "skipped", note: "" },
    { id: "ran", valveId: doc.valves[0]!.id, date: "2026-10-28", time: "05:00", minutes: 190, status: "ran", note: "" },
  ];
  doc.harvests = [
    { id: "pick", date: "2026-10-08", varietalId: cab, tons: 0.6, plantedAcres: 1, plantedVines: 10, note: "" },
    { id: "block", date: "2026-10-09", varietalId: "", tons: 1, plantedAcres: 1.82, plantedVines: 20 },
  ];
  doc.seasonStages = [{ season: 2026, stage: "Post", setAt: "2026-10-20T12:00:00.000Z" }];
  doc.phenology = [{ id: "bb", varietalId: cab, kind: "budbreak", date: "2026-03-30", note: "" }];
  doc.varietals = doc.varietals.map((item) => item.id === cab ? { ...item, stage: { name: "Veraison", season: 2026, setAt: "2026-07-01T00:00:00.000Z", setBy: "user" as const } } : item);
  const reports = [{
    id: "lab1",
    fieldId: doc.id,
    scopeId: "field",
    kind: "soil" as const,
    tissue: "" as const,
    date: "2026-04-02",
    lab: "A",
    method: "",
    depth: "",
    fileName: "",
    fileData: "",
    results: [],
    savedAt: NOW,
  }];
  const jars = [{
    fieldId: doc.id,
    scopeId: cab,
    unit: "cm" as const,
    sand: "1",
    silt: "1",
    clay: "1",
    note: "",
    started: "2026-06-01",
    clear: true,
    status: "saved" as const,
    texture: "Loam",
    savedAt: "2026-06-02T00:00:00.000Z",
  }, {
    fieldId: doc.id,
    scopeId: "field",
    unit: "cm" as const,
    sand: "",
    silt: "",
    clay: "",
    note: "",
    started: "2026-06-01",
    clear: false,
    status: "waiting" as const,
  }];
  const field = timelineRows(doc, "field", 2026, { reports, jars });
  assert.equal(field.filter((item) => item.title === "Gone").length, 0);
  assert.equal(field.filter((item) => item.title === "Old tuck").length, 0);
  assert.equal(timelineRows(doc, "field", 2025).map((item) => item.title).join(), "Old tuck");
  const petiole = field.find((item) => item.title === "Petiole · N")!;
  assert.equal(petiole.right, "2.1");
  assert.equal(JSON.stringify(petiole).includes("enough"), false);
  const vigor = field.find((item) => item.id === "vigor:vig")!;
  assert.equal(vigor.title, "Vigor · Bloom");
  assert.equal(vigor.right, "Vigorous");
  assert.equal(JSON.stringify(vigor).includes("enough"), false);
  assert.equal(field.filter((item) => item.right === "Skipped").length, 1);
  assert.equal(field.find((item) => item.right === "Skipped")!.gallons, 0);
  const ran = field.find((item) => item.id === "water:ran")!;
  assert.match(ran.right, /gal/);
  assert.equal(ran.scope.name, "Cabernet");
  assert.match(ran.sub, /3 h 10 m/);
  assert.equal(timelineTotals(field).gallons === "—", false);
  assert.equal(timelineTotals([field.find((item) => item.right === "Skipped")!]).gallons, "0 gal");
  assert.equal(field.filter((item) => item.type === "harvest").length, 2);
  assert.equal(field.find((item) => item.id === "harvest:pick")!.right, "0.6 t");
  assert.equal(field.filter((item) => item.type === "stage").length, 3);
  assert.ok(field.filter((item) => item.type === "stage").every((item) => item.sub === "Set on Plan"));
  assert.equal(field.find((item) => item.title === "Stage to Post")!.right, "Post");
  assert.equal(field.find((item) => item.title === "Budbreak")!.right, "Mar 30");
  assert.equal(field.filter((item) => item.title.startsWith("Jar says")).length, 1);
  assert.equal(field.filter((item) => item.right === "Lab").length, 1);
  const cabRows = timelineRows(doc, cab, 2026, { reports, jars });
  assert.equal(cabRows.filter((item) => item.id === "water:ran").length, 1);
  assert.equal(cabRows.filter((item) => item.type === "harvest").map((item) => item.id).join(), "harvest:pick");
  assert.equal(cabRows.filter((item) => item.type === "stage").length, 2);
  assert.equal(cabRows.filter((item) => item.title === "Stage to Post").length, 0);
  assert.equal(cabRows.filter((item) => item.right === "Lab").length, 0);
  assert.equal(cabRows.filter((item) => item.title === "Jar says Loam").length, 1);
  const otherRows = timelineRows(doc, other, 2026, { reports, jars });
  assert.equal(otherRows.filter((item) => item.id === "water:ran" || item.id === "test:test-1" || item.title === "Jar says Loam").length, 0);
  assert.equal(otherRows.filter((item) => item.type === "send").length, 2);
});

test("weeks stay open for four weeks and older weeks fold by run", () => {
  const today = "2026-11-09";
  assert.equal(weekStart(today), "2026-11-09");
  const dates = ["2026-11-09", "2026-11-03", "2026-10-27", "2026-10-20", "2026-10-12", "2026-10-05", "2026-03-30"];
  let cursor = "2026-07-06";
  while (cursor <= "2026-09-14") {
    dates.push(cursor);
    cursor = addDays(cursor, 7);
  }
  const blocks = groupTimeline(dates.map((date) => row(date)), today);
  const weeks = blocks.filter((block) => block.kind === "week");
  const folds = blocks.filter((block) => block.kind === "fold");
  assert.deepEqual(weeks.map((block) => block.kind === "week" ? block.week.title : ""), [
    "THIS WEEK",
    "NOV 2 – 8",
    "OCT 26 – NOV 1",
    "OCT 19 – 25",
  ]);
  assert.equal(weeks[0] && weeks[0].kind === "week" ? weeks[0].week.aside : "", "Nov 9 – 15");
  assert.equal(folds.length, 3);
  assert.match(folds[0] && folds[0].kind === "fold" ? folds[0].fold.label : "", /^Oct · 2 entries$/);
  assert.match(folds[1] && folds[1].kind === "fold" ? folds[1].fold.label : "", /^Jul – Sep · \d+ entries$/);
  assert.equal(folds[2] && folds[2].kind === "fold" ? folds[2].fold.label : "", "Mar · 1 entry");
  const march = folds[2] && folds[2].kind === "fold" ? folds[2].fold.weeks : [];
  assert.equal(march.length, 1);
  assert.equal(march[0]?.title, "MAR 30 – APR 5");
  const jul = folds[1] && folds[1].kind === "fold" ? folds[1].fold : null;
  assert.ok(jul);
  assert.equal(jul.weeks.reduce((sum, week) => sum + week.rows.length, 0), jul.count);
  assert.equal(groupTimeline([], today).length, 0);
});
