import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { seasonOf } from "./budget.ts";
import { stageOf } from "./budget-stage.ts";
import { blankField, normalizeDoc } from "./doc.ts";
import { applyOp } from "./ops.ts";
import { testChips } from "./plan-basis.ts";
import { varietalDisplayStage } from "./phenology.ts";
import { freshVarietal } from "./season.ts";
import { seasonTable } from "./season-plan.ts";
import { makeBlockSample } from "./sample.ts";
import { fieldFromJson, fieldToJson } from "./csv.ts";
import { DEFAULT_SETTINGS, DEFAULT_VIGOR_PROMPT, type FieldDoc, type Op, type VigorRecord } from "./types.ts";
import { formatDay } from "./units.ts";
import {
  keepVigorPrompt,
  vigorCardLine,
  vigorClassLabel,
  vigorDue,
  vigorFollowSub,
  vigorOpen,
  vigorPromptOf,
  vigorQueueLine,
  vigorRecord,
  vigorScopeChip,
  vigorStatus,
  VIGOR_ADVANCE_CHIPS,
  vigorAdvancePayloads,
  vigorAdvancePick,
  vigorAdvanceRead,
} from "./vigor.ts";

function step(doc: FieldDoc | null, op: Op): FieldDoc {
  const next = applyOp(doc, op);
  if (!next.ok) throw new Error(`${op.type}: ${next.reason}`);
  return next.doc;
}

function block(lat: number | null = 34): FieldDoc {
  const seed = blankField({
    id: "f", name: "Block", rows: 2, vinesPerRow: 4, vineFt: 6, rowFt: 10, headlandFt: 0,
    lat, lon: -120, elevationFt: 100, weatherZip: "93446", timezone: "America/Los_Angeles", property: "Ranch", now: "2026-06-01T12:00:00.000Z",
  });
  let doc = step(null, { id: "create", fieldId: "f", type: "field.create", doc: seed, baseVersion: 0 });
  doc = step(doc, {
    id: "cab", fieldId: "f", type: "varietal.create", baseVersion: 0,
    varietal: freshVarietal({ id: "cab", name: "Cabernet", color: "#7a1f2b" }),
    cells: [{ r: 1, v: 1, before: "" }, { r: 1, v: 2, before: "" }],
  });
  doc = step(doc, {
    id: "psy", fieldId: "f", type: "varietal.create", baseVersion: 0,
    varietal: freshVarietal({ id: "psy", name: "Petite Syrah", color: "#5a2a44" }),
    cells: [{ r: 2, v: 1, before: "" }],
  });
  return doc;
}

function stage(doc: FieldDoc, id: string, name: string, season: number): FieldDoc {
  doc.varietals = doc.varietals.map((item) => item.id === id
    ? { ...item, stage: { name, season, setAt: "2026-05-01T00:00:00.000Z", setBy: "user" as const } }
    : item);
  return doc;
}

function budbreak(doc: FieldDoc, id: string, date: string): FieldDoc {
  return step(doc, {
    id: `pheno-${id}-${date}`,
    fieldId: doc.id,
    type: "pheno.upsert",
    baseVersion: doc.version,
    entry: { id: `bb-${id}-${date}`, varietalId: id, kind: "budbreak", date, note: "" },
  });
}

function record(partial: Partial<VigorRecord> & Pick<VigorRecord, "id" | "varietalId" | "read" | "vigor">): VigorRecord {
  return {
    season: 2026,
    date: "2026-05-20",
    tips: null,
    laterals: null,
    canopy: null,
    photos: [],
    note: "",
    savedAt: "2026-05-20T12:00:00.000Z",
    ...partial,
  };
}

const bloom = { vigorPrompt: DEFAULT_VIGOR_PROMPT };
const days = { vigorPrompt: { stage: "Bloom" as const, daysAfterBudbreak: 10, veraisonRead: false } };

test("no default day count is stored or invented", () => {
  assert.equal(DEFAULT_VIGOR_PROMPT.daysAfterBudbreak, null);
  assert.equal(DEFAULT_VIGOR_PROMPT.veraisonRead, false);
  assert.equal(vigorPromptOf(null).daysAfterBudbreak, null);
  assert.equal(vigorPromptOf({ vigorPrompt: { stage: "Bloom", daysAfterBudbreak: 14.5, veraisonRead: false } }).daysAfterBudbreak, null);
  assert.equal(vigorPromptOf({ vigorPrompt: { stage: "Bloom", daysAfterBudbreak: 400, veraisonRead: false } }).daysAfterBudbreak, null);
  assert.equal(vigorPromptOf({ vigorPrompt: { stage: "Bloom", daysAfterBudbreak: -1, veraisonRead: false } }).daysAfterBudbreak, null);
  assert.equal(vigorPromptOf({ vigorPrompt: { stage: "Bloom", daysAfterBudbreak: 0, veraisonRead: false } }).daysAfterBudbreak, 0);
  const src = ["vigor.ts", "types.ts"].map((path) => readFileSync(new URL(`./${path}`, import.meta.url), "utf8")).join("\n");
  assert.equal(/\bdaysAfterBudbreak:\s*\d/.test(src), false);
  assert.equal(vigorFollowSub(bloom), "at Bloom");
  assert.equal(vigorFollowSub(days), "10 days after each budbreak");
});

test("Bloom on the rail makes only that varietal due, and a budbreak date does nothing while days are empty", () => {
  let doc = stage(block(), "cab", "Bloom", 2026);
  doc = stage(doc, "psy", "Budbreak", 2026);
  doc = budbreak(doc, "cab", "2026-03-18");
  assert.equal(vigorDue(doc, "cab", 2026, bloom, "2026-03-19"), true);
  assert.equal(vigorDue(doc, "psy", 2026, bloom, "2026-05-20"), false);
  assert.equal(vigorStatus(doc, "cab", 2026, bloom, "2026-05-20").state, "due");
  assert.equal(vigorScopeChip(doc, "cab", 2026, bloom, "2026-05-20").sub, "due now");
  assert.equal(vigorScopeChip(doc, "field", 2026, bloom, "2026-05-20").sub, "1 due");
  assert.equal(vigorCardLine(doc, "cab", 2026, bloom, "2026-05-20"), "Cabernet · Bloom");
  assert.equal(vigorQueueLine(doc, "psy", 2026, bloom, "2026-05-20"), "at its bloom");
  assert.equal(vigorDue(doc, "cab", 2025, bloom, "2026-05-20"), false);
  doc = stage(doc, "cab", "Dormant", 2026);
  assert.equal(vigorDue(doc, "cab", 2026, bloom, "2026-05-20"), false);
});

test("a set day count is due on budbreak plus N, and a varietal with no date waits", () => {
  let doc = stage(block(), "cab", "Budbreak", 2026);
  doc = stage(doc, "psy", "Budbreak", 2026);
  doc = budbreak(doc, "cab", "2026-03-18");
  assert.equal(vigorDue(doc, "cab", 2026, days, "2026-03-27"), false);
  assert.equal(vigorDue(doc, "cab", 2026, days, "2026-03-28"), true);
  assert.equal(vigorDue(doc, "psy", 2026, days, "2026-06-01"), false);
  assert.equal(vigorQueueLine(doc, "psy", 2026, days, "2026-03-28"), "after its budbreak");
  assert.equal(vigorQueueLine(doc, "cab", 2026, days, "2026-03-25"), "in 3 days");
  assert.equal(vigorCardLine(doc, "cab", 2026, days, "2026-03-28"), `Cabernet · budbreak ${formatDay("2026-03-18")} · 10 days after`);
  const zero = { vigorPrompt: { stage: "Bloom" as const, daysAfterBudbreak: 0, veraisonRead: false } };
  assert.equal(vigorDue(doc, "cab", 2026, zero, "2026-03-18"), true);
  assert.equal(vigorDue(doc, "cab", 2026, zero, "2026-03-17"), false);
});

test("veraison is a second read and does not replace the bloom record", () => {
  let doc = stage(block(), "cab", "Veraison", 2026);
  const bloomRecord = record({ id: "b1", varietalId: "cab", read: "bloom", vigor: "medium" });
  doc = step(doc, { id: "u1", fieldId: "f", type: "vigor.upsert", baseVersion: 0, record: bloomRecord });
  assert.equal(vigorDue(doc, "cab", 2026, bloom, "2026-07-01"), false);
  const second = { vigorPrompt: { stage: "Bloom" as const, daysAfterBudbreak: null, veraisonRead: true } };
  assert.equal(vigorOpen(doc, "cab", 2026, second, "2026-07-01")?.read, "veraison");
  assert.equal(vigorCardLine(doc, "cab", 2026, second, "2026-07-01"), "Cabernet · Veraison");
  doc = step(doc, {
    id: "u2", fieldId: "f", type: "vigor.upsert", baseVersion: 0,
    record: record({ id: "v1", varietalId: "cab", read: "veraison", vigor: "vigorous", savedAt: "2026-07-02T00:00:00.000Z" }),
  });
  assert.equal(doc.vigor.length, 2);
  assert.equal(vigorRecord(doc, "cab", 2026, "bloom")?.vigor, "medium");
  assert.equal(vigorRecord(doc, "cab", 2026, "veraison")?.vigor, "vigorous");
  assert.equal(vigorStatus(doc, "cab", 2026, second, "2026-07-02").label, "Vigorous");
  assert.equal(vigorDue(doc, "cab", 2026, second, "2026-07-02"), false);
});

test("one record per varietal, season, and read; delete removes it; a photo does not move the table", () => {
  let doc = stage(block(), "cab", "Bloom", 2026);
  const before = seasonTable(doc, "cab", 2026);
  const fert = structuredClone(doc.fertilizers);
  const sprays = structuredClone(doc.sprays);
  const photo = "data:image/jpeg;base64,aaaa";
  doc = step(doc, {
    id: "u1", fieldId: "f", type: "vigor.upsert", baseVersion: 0,
    record: record({ id: "a", varietalId: "cab", read: "bloom", vigor: "vigorous", photos: [photo], tips: "growing" }),
  });
  doc = step(doc, {
    id: "u2", fieldId: "f", type: "vigor.upsert", baseVersion: 0,
    record: record({ id: "b", varietalId: "cab", read: "bloom", vigor: "medium", savedAt: "2026-05-21T00:00:00.000Z" }),
  });
  assert.equal(doc.vigor.length, 1);
  assert.equal(doc.vigor[0].id, "a");
  assert.equal(doc.vigor[0].vigor, "medium");
  assert.equal(vigorClassLabel(doc.vigor[0].vigor), "Medium");
  assert.equal(vigorScopeChip(doc, "cab", 2026, bloom, "2026-05-21").sub, "Medium");
  const after = seasonTable(doc, "cab", 2026);
  assert.deepEqual(after.filter((row) => row.nutrient !== "N"), before.filter((row) => row.nutrient !== "N"));
  const n = after.find((row) => row.nutrient === "N")!;
  assert.equal(n.plan.lbPerAc, 17.5);
  assert.equal(n.plan.basis, "Vigor says medium · 17.5 lb/ac");
  assert.equal(n.nHold, undefined);
  assert.deepEqual(doc.fertilizers, fert);
  assert.deepEqual(doc.sprays, sprays);
  doc = step(doc, { id: "del", fieldId: "f", type: "vigor.delete", baseVersion: 0, recordId: "a" });
  assert.deepEqual(doc.vigor, []);
  assert.equal(vigorDue(doc, "cab", 2026, bloom, "2026-05-21"), true);
});

test("season boundaries, including a southern July–June season, follow seasonOf", () => {
  let doc = stage(block(-35), "cab", "Bloom", 2026);
  assert.equal(seasonOf("2026-08-01", -35), 2026);
  assert.equal(seasonOf("2026-03-01", -35), 2025);
  assert.equal(vigorDue(doc, "cab", 2026, bloom, "2026-08-01"), true);
  assert.equal(vigorDue(doc, "cab", 2025, bloom, "2026-03-01"), false);
  doc = budbreak(doc, "cab", "2026-06-01");
  const timed = { vigorPrompt: { stage: "Bloom" as const, daysAfterBudbreak: 5, veraisonRead: false } };
  doc = stage(doc, "cab", "Budbreak", 2026);
  assert.equal(vigorDue(doc, "cab", 2026, timed, "2026-09-01"), false);
  doc = budbreak(doc, "cab", "2026-09-01");
  assert.equal(vigorDue(doc, "cab", 2026, timed, "2026-09-05"), false);
  assert.equal(vigorDue(doc, "cab", 2026, timed, "2026-09-06"), true);
});

test("an older doc with no vigor array loads as an empty list and round-trips", () => {
  const seed = blankField({
    id: "f", name: "Block", rows: 1, vinesPerRow: 1, vineFt: 6, rowFt: 10, headlandFt: 0,
    lat: 34, lon: -120, weatherZip: null, now: "2026-01-01T00:00:00.000Z",
  });
  const raw = { ...seed } as FieldDoc;
  delete (raw as { vigor?: unknown }).vigor;
  const loaded = normalizeDoc(raw);
  assert.deepEqual(loaded.vigor, []);
  const photo = normalizeDoc({
    ...seed,
    vigor: [
      { id: "ok", varietalId: "cab", season: 2026, date: "2026-05-01", read: "bloom", vigor: "weak", tips: "nope", laterals: null, canopy: null, photos: ["data:image/jpeg;base64,aa", "nope"], note: "n", savedAt: "2026-05-01T00:00:00.000Z" },
      { id: "bad", varietalId: "cab", season: 2026, date: "2026-05-02", read: "bloom", vigor: "tall", photos: [], note: "", savedAt: "2026-05-02T00:00:00.000Z" },
    ],
  } as unknown as FieldDoc);
  assert.equal(photo.vigor.length, 1);
  assert.equal(photo.vigor[0].vigor, "weak");
  assert.equal(photo.vigor[0].tips, null);
  assert.deepEqual(photo.vigor[0].photos, ["data:image/jpeg;base64,aa"]);
  const junk = normalizeDoc({
    ...seed,
    vigor: [
      { id: "ok", varietalId: "cab", season: 2026, date: "2026-05-01", read: "bloom", vigor: "weak", photos: [], note: "", savedAt: "2026-05-01T00:00:00.000Z" },
      { id: "later", varietalId: "cab", season: 2026, date: "2026-05-03", read: "bloom", vigor: "medium", photos: ["data:image/jpeg;base64,bb"], note: "", savedAt: "2026-05-03T00:00:00.000Z" },
    ],
  } as unknown as FieldDoc);
  assert.equal(junk.vigor.length, 1);
  assert.equal(junk.vigor[0].id, "ok");
  assert.equal(junk.vigor[0].vigor, "medium");
  assert.deepEqual(junk.vigor[0].photos, ["data:image/jpeg;base64,bb"]);
  const back = fieldFromJson(fieldToJson(junk), "2026-06-01T00:00:00.000Z");
  assert.equal(back.ok, true);
  if (back.ok) assert.equal(back.doc.vigor[0].vigor, "medium");
  const kept = keepVigorPrompt({ ...DEFAULT_SETTINGS, vigorPrompt: undefined }, {
    vigorPrompt: { stage: "Bloom", daysAfterBudbreak: 12, veraisonRead: true },
  });
  assert.equal(kept.vigorPrompt?.daysAfterBudbreak, 12);
  assert.equal(kept.vigorPrompt?.veraisonRead, true);
});

test("the whole-field chip counts due varietals, then done of total", () => {
  let doc = stage(block(), "cab", "Bloom", 2026);
  doc = stage(doc, "psy", "Budbreak", 2026);
  assert.equal(testChips(doc, "field", 2026, { soilRetestYears: null, today: "2026-05-20" }).find((chip) => chip.id === "vigor")?.sub, "1 due");
  assert.equal(testChips(doc, "psy", 2026, { soilRetestYears: null, today: "2026-05-20" }).find((chip) => chip.id === "vigor")?.sub, "not saved");
  doc = step(doc, {
    id: "u", fieldId: "f", type: "vigor.upsert", baseVersion: 0,
    record: record({ id: "a", varietalId: "cab", read: "bloom", vigor: "weak" }),
  });
  assert.equal(vigorScopeChip(doc, "field", 2026, bloom, "2026-05-20").sub, "1 of 2");
  doc = stage(doc, "psy", "Bloom", 2026);
  doc = step(doc, {
    id: "u2", fieldId: "f", type: "vigor.upsert", baseVersion: 0,
    record: record({ id: "b", varietalId: "psy", read: "bloom", vigor: "medium" }),
  });
  assert.equal(vigorScopeChip(doc, "field", 2026, bloom, "2026-05-20").sub, "2 of 2");
});

test("a stage Data shows is due when it was migrated or tagged with another season", () => {
  let doc = block();
  doc.varietals = doc.varietals.map((item) => item.id === "cab"
    ? { ...item, stage: { name: "Veraison", season: 2027, setAt: "2026-08-01T00:00:00.000Z", setBy: "migration" as const } }
    : item);
  assert.equal(stageOf(doc, "cab"), "Veraison");
  assert.equal(vigorDue(doc, "cab", 2026, bloom, "2026-11-09"), true);
  assert.equal(vigorScopeChip(doc, "cab", 2026, bloom, "2026-11-09").sub, "due now");
  doc.varietals = doc.varietals.map((item) => item.id === "cab"
    ? { ...item, stage: { name: "Veraison", season: 2024, setAt: "2024-08-01T00:00:00.000Z", setBy: "user" as const } }
    : item);
  assert.equal(stageOf(doc, "cab"), "Veraison");
  assert.equal(doc.varietals.find((item) => item.id === "cab")?.stage?.season, 2024);
  assert.equal(vigorDue(doc, "cab", 2026, bloom, "2026-11-09"), true);
  doc.varietals = doc.varietals.map((item) => item.id === "cab"
    ? { ...item, stage: { name: "Budbreak", season: 2024, setAt: "2024-03-01T00:00:00.000Z", setBy: "migration" as const } }
    : item);
  assert.equal(stageOf(doc, "cab"), "Budbreak");
  assert.equal(vigorDue(doc, "cab", 2026, bloom, "2026-11-09"), false);
});

test("the sample book Data shows past Bloom is due, and a day count still waits for budbreak", () => {
  const doc = makeBlockSample("2026-11-09T15:00:00.000Z");
  const today = "2026-11-09";
  const shown: Record<string, string> = { Cabernet: "Veraison", "Petite Syrah": "Lag", Carignan: "Set", "Petite Verdot": "Bloom" };
  const before = seasonTable(doc, "field", 2026);
  for (const item of doc.varietals) {
    assert.equal(item.stage, undefined, item.name);
    assert.equal(varietalDisplayStage(doc, item.id), shown[item.name], item.name);
    assert.equal(vigorDue(doc, item.id, 2026, bloom, today), true, item.name);
    assert.equal(vigorQueueLine(doc, item.id, 2026, bloom, today), "due now");
    assert.equal(vigorDue(doc, item.id, 2026, days, today), false, item.name);
  }
  const cab = doc.varietals.find((item) => item.name === "Cabernet")!;
  assert.equal(vigorScopeChip(doc, "field", 2026, bloom, today).sub, "4 due");
  assert.equal(vigorScopeChip(doc, cab.id, 2026, bloom, today).sub, "due now");
  assert.equal(vigorCardLine(doc, cab.id, 2026, bloom, today), "Cabernet · Bloom");
  assert.deepEqual(seasonTable(doc, "field", 2026), before);
});

function withBaby(doc: FieldDoc): FieldDoc {
  doc = step(doc, {
    id: "yng", fieldId: "f", type: "varietal.create", baseVersion: doc.version,
    varietal: freshVarietal({ id: "yng", name: "Young Merlot", color: "#3a5a8a" }),
    cells: [{ r: 2, v: 2, before: "" }],
  });
  doc.varietals = doc.varietals.map((item) => item.id === "yng" ? { ...item, ageClass: { cls: "baby1" as const, from: 2026 } } : item);
  return doc;
}

function upsertAll(doc: FieldDoc, rows: VigorRecord[], tag: string): FieldDoc {
  for (const row of rows) {
    doc = step(doc, { id: `adv-${tag}-${row.varietalId}`, fieldId: doc.id, type: "vigor.upsert", baseVersion: doc.version, record: row });
  }
  return doc;
}

test("Advance chips map Low / Adequate / High to weak / medium / vigorous", () => {
  assert.deepEqual(VIGOR_ADVANCE_CHIPS.map((chip) => [chip.label, chip.vigor]), [["Low", "weak"], ["Adequate", "medium"], ["High", "vigorous"]]);
});

test("Advance chips show for Bloom, and for Veraison only when the second read is on", () => {
  assert.equal(vigorAdvanceRead("Bloom", bloom), "bloom");
  assert.equal(vigorAdvanceRead("Veraison", bloom), null);
  assert.equal(vigorAdvanceRead("Veraison", { vigorPrompt: { ...DEFAULT_VIGOR_PROMPT, veraisonRead: true } }), "veraison");
  for (const name of ["Dormant", "Budbreak", "Shoot", "Set", "Lag", "Harvest", "Post"]) assert.equal(vigorAdvanceRead(name, bloom), null);
  assert.equal(vigorAdvanceRead(null, bloom), null);
});

test("a scored Advance writes one row per mature varietal, once", () => {
  const doc0 = withBaby(block());
  assert.deepEqual(vigorAdvancePayloads(doc0, 2026, "bloom", null, "2026-05-20"), []);
  const first = vigorAdvancePayloads(doc0, 2026, "bloom", "vigorous", "2026-05-20", "2026-05-20T12:00:00.000Z");
  assert.deepEqual(first.map((row) => row.varietalId).sort(), ["cab", "psy"]);
  for (const row of first) {
    assert.equal(row.vigor, "vigorous");
    assert.equal(row.read, "bloom");
    assert.equal(row.season, 2026);
    assert.equal(row.date, "2026-05-20");
  }
  const doc1 = upsertAll(doc0, first, "1");
  assert.equal(doc1.vigor.length, 2);
  assert.equal(vigorAdvancePick(doc1, 2026, "bloom"), "vigorous");
  assert.deepEqual(vigorAdvancePayloads(doc1, 2026, "bloom", "vigorous", "2026-05-21"), []);
  const again = vigorAdvancePayloads(doc0, 2026, "bloom", "vigorous", "2026-05-20");
  const doc2 = upsertAll(doc1, again, "2");
  assert.equal(doc2.vigor.length, 2);
  const changed = vigorAdvancePayloads(doc2, 2026, "bloom", "medium", "2026-05-22");
  assert.equal(changed.length, 2);
  const doc3 = upsertAll(doc2, changed, "3");
  assert.equal(doc3.vigor.length, 2);
  assert.deepEqual(doc3.vigor.map((row) => row.vigor), ["medium", "medium"]);
  assert.deepEqual(doc3.vigor.map((row) => row.id).sort(), doc2.vigor.map((row) => row.id).sort());
  assert.equal(doc3.vigor.some((row) => row.varietalId === "yng"), false);
});

test("an Advance score keeps the stored row's id, date, quick checks, photos and note", () => {
  let doc = block();
  doc = upsertAll(doc, [record({ id: "v-cab", varietalId: "cab", read: "bloom", vigor: "medium", date: "2026-05-18", tips: "growing", photos: ["data:image/jpeg;base64,abc"], note: "east rows" })], "seed");
  const rows = vigorAdvancePayloads(doc, 2026, "bloom", "weak", "2026-05-20");
  const cab = rows.find((row) => row.varietalId === "cab")!;
  assert.equal(cab.id, "v-cab");
  assert.equal(cab.vigor, "weak");
  assert.equal(cab.date, "2026-05-18");
  assert.equal(cab.tips, "growing");
  assert.deepEqual(cab.photos, ["data:image/jpeg;base64,abc"]);
  assert.equal(cab.note, "east rows");
});

test("Advance prefill only when every mature varietal shares a class", () => {
  let doc = block();
  assert.equal(vigorAdvancePick(doc, 2026, "bloom"), null);
  doc = upsertAll(doc, [record({ id: "a", varietalId: "cab", read: "bloom", vigor: "weak" })], "a");
  assert.equal(vigorAdvancePick(doc, 2026, "bloom"), null);
  doc = upsertAll(doc, [record({ id: "b", varietalId: "psy", read: "bloom", vigor: "vigorous" })], "b");
  assert.equal(vigorAdvancePick(doc, 2026, "bloom"), null);
});

test("a High pick on one varietal writes that varietal and not the other", () => {
  const doc = block();
  const rows = vigorAdvancePayloads(doc, 2026, "bloom", "vigorous", "2026-05-20", "2026-05-20T12:00:00.000Z", "cab");
  assert.deepEqual(rows.map((row) => row.varietalId), ["cab"]);
  assert.equal(rows[0]?.vigor, "vigorous");
  const saved = upsertAll(doc, rows, "scope");
  assert.equal(saved.vigor.length, 1);
  assert.equal(saved.vigor[0]?.varietalId, "cab");
  assert.equal(vigorAdvancePick(saved, 2026, "bloom", "cab"), "vigorous");
  assert.equal(vigorAdvancePick(saved, 2026, "bloom"), null);
});

test("missing vigor card sub is 'not saved', never a phenology stage name", () => {
  let doc = stage(block(), "cab", "Dormant", 2026);
  doc = stage(doc, "psy", "Budbreak", 2026);
  assert.equal(vigorStatus(doc, "cab", 2026, bloom, "2026-05-20").state, "missing");
  assert.equal(vigorScopeChip(doc, "cab", 2026, bloom, "2026-05-20").sub, "not saved");
  assert.equal(vigorScopeChip(doc, "psy", 2026, bloom, "2026-05-20").sub, "not saved");
  assert.equal(vigorScopeChip(doc, "field", 2026, bloom, "2026-05-20").sub, "not saved");
  assert.notEqual(vigorScopeChip(doc, "cab", 2026, bloom, "2026-05-20").sub, "Dormant");
  assert.notEqual(vigorScopeChip(doc, "field", 2026, bloom, "2026-05-20").sub, "Budbreak");
});

