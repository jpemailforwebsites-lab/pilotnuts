import assert from "node:assert/strict";
import test from "node:test";
import { blankField } from "./doc.ts";
import { pickId, pickOn, seasonPicks, seasonTons } from "./harvest-picks.ts";
import { applyOp } from "./ops.ts";
import { deleteReport, labContentKey, labDuplicateOf, labEditUnchanged, reportsFor, saveReport, type LabReport, type LabResult } from "./plan-evidence.ts";
import { freshVarietal } from "./season.ts";
import { buildSnapshotPayload } from "./snapshot-payload.ts";
import type { FieldDoc, HarvestRecord, Op, RipenessSample } from "./types.ts";

const store = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", {
  configurable: true,
  value: {
    getItem: (key: string) => (store.has(key) ? store.get(key)! : null),
    setItem: (key: string, value: string) => { store.set(key, String(value)); },
    removeItem: (key: string) => { store.delete(key); },
    clear: () => { store.clear(); },
    key: (index: number) => [...store.keys()][index] ?? null,
    get length() { return store.size; },
  },
});

const KEY = "fv.plan.evidence.v1";

function mergedFlag(result: ReturnType<typeof saveReport>): boolean {
  return result.ok ? result.merged : false;
}
const F = "5e6fd41f-d5b6-4be9-9471-cda2bb29bff3";
const LAT = 34;

function rawReports(): LabReport[] {
  return (JSON.parse(store.get(KEY) ?? "{\"reports\":[]}") as { reports: LabReport[] }).reports;
}

// Stress-test lab values (stress/plan.md, UC petiole table).
const L2: LabResult[] = [
  { nutrient: "K", value: "0.8", unit: "%" },
  { nutrient: "P", value: "0.20", unit: "%" },
  { nutrient: "Mg", value: "0.45", unit: "%" },
  { nutrient: "B", value: "20", unit: "ppm" },
  { nutrient: "Zn", value: "12", unit: "ppm" },
  { nutrient: "Mn", value: "50", unit: "ppm" },
];
const L3: LabResult[] = [
  { nutrient: "K", value: "1.2", unit: "%" },
  { nutrient: "P", value: "0.18", unit: "%" },
];
const L5: LabResult[] = [
  { nutrient: "K", value: "1.8", unit: "%" },
  { nutrient: "P", value: "0.20", unit: "%" },
  { nutrient: "Mg", value: "0.45", unit: "%" },
  { nutrient: "B", value: "40", unit: "ppm" },
  { nutrient: "Zn", value: "30", unit: "ppm" },
  { nutrient: "Mn", value: "50", unit: "ppm" },
];

function lab(id: string, over: Partial<LabReport> = {}, season: number | null = 2026): LabReport {
  const report: LabReport = {
    id,
    fieldId: F,
    scopeId: "field",
    kind: "tissue",
    tissue: "petiole",
    timing: "bloom",
    date: "2026-05-28",
    lab: "ST1 Petiole Bloom S1",
    method: "",
    depth: "",
    fileName: "",
    fileData: "",
    results: L2.map((row) => ({ ...row })),
    savedAt: "2026-11-17T20:00:00.000Z",
    ...over,
  };
  if (season != null) report.season = season;
  return report;
}

function withValue(results: LabResult[], nutrient: string, value: string): LabResult[] {
  return results.map((row) => (row.nutrient === nutrient ? { ...row, value } : { ...row }));
}

// Same fixture as stage-keys.test.ts vineyard()/step(), plus a Merlot varietal on row 2.
function step(doc: FieldDoc | null, op: Op): FieldDoc {
  const next = applyOp(doc, op);
  if (!next.ok) throw new Error(`${op.type}: ${next.reason}`);
  return next.doc;
}
function vineyard(): FieldDoc {
  const seed = blankField({
    id: F, name: "Block", rows: 2, vinesPerRow: 2, vineFt: 6, rowFt: 10, headlandFt: 0,
    lat: LAT, lon: -120, elevationFt: 100, weatherZip: "93446", timezone: "America/Los_Angeles", property: "Ranch", now: "2026-03-01T12:00:00.000Z",
  });
  seed.acresOverride = 0.65;
  let doc = step(null, { id: "create", fieldId: F, type: "field.create", doc: seed, baseVersion: 0 });
  doc = step(doc, {
    id: "va", fieldId: F, type: "varietal.create", baseVersion: doc.version,
    varietal: freshVarietal({ id: "cab", name: "Cabernet Sauvignon", color: "#7a1f2b" }),
    cells: [{ r: 1, v: 1, before: "" }, { r: 1, v: 2, before: "" }],
  });
  doc = step(doc, {
    id: "vb", fieldId: F, type: "varietal.create", baseVersion: doc.version,
    varietal: freshVarietal({ id: "mer", name: "Merlot", color: "#5b2a86" }),
    cells: [{ r: 2, v: 1, before: "" }, { r: 2, v: 2, before: "" }],
  });
  for (let i = 0; i < doc.states.length; i += 1) if (doc.states[i] !== "black") doc.states[i] = "live";
  return doc;
}

// What the harvest card's save() sends: same scope and date reuse the pick's id.
function savePick(doc: FieldDoc, scope: string, date: string, tons: number, brixTenths?: number): FieldDoc {
  const existing = pickOn(doc, scope, date);
  const record: HarvestRecord = {
    id: existing?.id ?? pickId(scope, date),
    date,
    varietalId: scope,
    tons,
    plantedAcres: existing ? existing.plantedAcres : 0.325,
    plantedVines: existing ? existing.plantedVines : 2,
    ...(brixTenths != null ? { brixTenths } : {}),
  };
  return step(doc, { id: `h-${scope}-${date}-${tons}-${brixTenths ?? ""}`, fieldId: F, type: "harvest.upsert", baseVersion: doc.version, record });
}

function saveJuice(doc: FieldDoc, pick: HarvestRecord, juice: { yan: number; ph: number; ta: number }): FieldDoc {
  const sample: RipenessSample = {
    id: `ripe-${pick.id}`,
    date: pick.date,
    varietalId: pick.varietalId,
    brixTenths: pick.brixTenths ?? null,
    ph: juice.ph,
    ta: juice.ta,
    berries: null,
    method: "harvest",
    yan: juice.yan,
  };
  return step(doc, { id: `r-${pick.id}`, fieldId: F, type: "ripeness.upsert", baseVersion: doc.version, sample });
}

test("identical lab re-save = 1, whatever the sample date", () => {
  store.clear();
  const first = saveReport(lab("l2-a"), LAT);
  assert.deepEqual(first, { ok: true, id: "l2-a", merged: false });
  const again = saveReport(lab("l2-b", { savedAt: "2026-11-17T21:00:00.000Z", date: "2026-05-29", results: withValue(L2, "P", "0.2") }), LAT);
  assert.deepEqual(again, { ok: true, id: "l2-a", merged: true });
  assert.equal(rawReports().length, 1);
  assert.equal(reportsFor(F, "field").length, 1);
});

test("a different value, season or timing is a different report", () => {
  store.clear();
  saveReport(lab("a"), LAT);
  assert.equal(mergedFlag(saveReport(lab("b", { results: withValue(L2, "K", "1.2") }), LAT)), false);
  assert.equal(reportsFor(F, "field").length, 2);
  store.clear();
  saveReport(lab("a"), LAT);
  assert.equal(mergedFlag(saveReport(lab("c", {}, 2027), LAT)), false);
  assert.equal(mergedFlag(saveReport(lab("d", { timing: "veraison" }), LAT)), false);
  assert.equal(reportsFor(F, "field").length, 3);
});

test("undo-restore after delete = 1", () => {
  store.clear();
  const report = lab("restore");
  saveReport(report, LAT);
  assert.equal(deleteReport("restore"), true);
  assert.equal(reportsFor(F, "field").length, 0);
  assert.equal(mergedFlag(saveReport(report, LAT)), false);
  assert.equal(reportsFor(F, "field").length, 1);
  assert.equal(rawReports().length, 1);
});

test("legacy duplicates collapse at read time and stay in storage", () => {
  store.clear();
  const older = lab("old", { savedAt: "2026-11-01T00:00:00.000Z" });
  const newer = lab("new", { savedAt: "2026-11-02T00:00:00.000Z" });
  store.set(KEY, JSON.stringify({ reports: [newer, older], jars: [] }));
  const visible = reportsFor(F, "field");
  assert.equal(visible.length, 1);
  assert.equal(visible[0]!.id, "old");
  assert.equal(rawReports().length, 2);
});

test("edit updates in place; a duplicate edit and a no-op edit write nothing", () => {
  store.clear();
  const original = lab("edit");
  saveReport(original, LAT);
  const edited: LabReport = { ...original, results: withValue(L2, "K", "0.9"), savedAt: "2026-11-17T22:00:00.000Z", editedAt: "2026-11-17T22:00:00.000Z" };
  assert.equal(labEditUnchanged(edited, original, LAT), false);
  assert.equal(labDuplicateOf(edited, LAT), null);
  assert.deepEqual(saveReport(edited, LAT), { ok: true, id: "edit", merged: false });
  assert.equal(rawReports().length, 1);
  const stored = reportsFor(F, "field")[0]!;
  assert.equal(stored.id, "edit");
  assert.equal(stored.results.find((row) => row.nutrient === "K")?.value, "0.9");
  assert.equal(stored.editedAt, "2026-11-17T22:00:00.000Z");

  // Edit it to match another saved report: the form's check names that report and nothing is written.
  saveReport(lab("other", { timing: "veraison", date: "2026-08-10", lab: "ST1 Petiole Veraison S1", results: L3.map((row) => ({ ...row })) }), LAT);
  const before = store.get(KEY);
  const clash: LabReport = { ...stored, timing: "veraison", results: L3.map((row) => ({ ...row })), savedAt: "2026-11-17T23:00:00.000Z" };
  assert.equal(labDuplicateOf(clash, LAT)?.id, "other");
  assert.deepEqual(saveReport(clash, LAT), { ok: true, id: "other", merged: true });
  assert.equal(store.get(KEY), before);

  // A no-op edit: same fields, only a new savedAt. The form skips the save, so savedAt stays.
  const noop: LabReport = { ...stored, results: stored.results.map((row) => ({ ...row, value: ` ${row.value} ` })), savedAt: "2026-11-18T00:00:00.000Z" };
  assert.equal(labEditUnchanged(noop, stored, LAT), true);
  assert.equal(labEditUnchanged({ ...noop, lab: "Renamed" }, stored, LAT), false);
  assert.equal(reportsFor(F, "field").find((row) => row.id === "edit")!.savedAt, stored.savedAt);
  assert.equal(labContentKey(noop, LAT), labContentKey(stored, LAT));
});

test("same-date pick re-save = 1", () => {
  let doc = vineyard();
  doc = savePick(doc, "cab", "2026-10-05", 7);
  doc = savePick(doc, "cab", "2026-10-05", 7, 235);
  assert.equal(doc.harvests.length, 1);
  assert.equal(doc.harvests[0]!.id, pickId("cab", "2026-10-05"));
  assert.equal(doc.harvests[0]!.brixTenths, 235);
  doc = savePick(doc, "cab", "2026-10-05", 7, 235);
  assert.equal(doc.harvests.length, 1);
});

test("a second pick date = 2, and season tons use Data's helper", () => {
  let doc = vineyard();
  doc = savePick(doc, "cab", "2026-10-05", 7);
  doc = savePick(doc, "cab", "2026-10-08", 7);
  assert.equal(doc.harvests.length, 2);
  const picks = seasonPicks(doc, "cab", 2026);
  assert.deepEqual(picks.map((row) => row.date), ["2026-10-05", "2026-10-08"]);
  assert.equal(seasonTons(doc, "cab", 2026), picks.reduce((sum, row) => sum + row.tons, 0));
});

test("whole-field snapshot harvest carries varietal picks", () => {
  let doc = vineyard();
  doc = savePick(doc, "cab", "2026-10-05", 7, 235);
  doc = saveJuice(doc, pickOn(doc, "cab", "2026-10-05")!, { yan: 160, ph: 3.45, ta: 6.5 });
  const one = buildSnapshotPayload(doc, null, 2026);
  assert.ok(one.harvest);
  assert.equal(one.harvest.tons, seasonTons(doc, "field", 2026));
  assert.equal(one.harvest.picks.length, 1);
  const sample = doc.ripeness.find((row) => row.id === `ripe-${pickId("cab", "2026-10-05")}`)!;
  assert.equal(one.harvest.brixTenths, 235);
  assert.equal(one.harvest.yan, sample.yan);
  assert.equal(one.harvest.ph, sample.ph);
  assert.equal(one.harvest.ta, sample.ta);

  doc = savePick(doc, "mer", "2026-10-08", 7);
  const two = buildSnapshotPayload(doc, null, 2026);
  assert.ok(two.harvest);
  assert.equal(two.harvest.tons, seasonTons(doc, "field", 2026));
  assert.equal(two.harvest.picks.length, 2);
  assert.deepEqual(two.harvest.picks.map((row) => row.varietalId), ["cab", "mer"]);
  assert.equal(two.harvest.picks[0]!.yan, sample.yan);
  assert.equal(two.harvest.brixTenths, null);
  assert.equal(two.harvest.yan, null);
  assert.equal(two.harvest.ph, null);
  assert.equal(two.harvest.ta, null);
  const keys = Object.keys(two);
  assert.equal(keys[keys.length - 1], "vigor");
  assert.equal(keys[keys.indexOf("labIds") + 1], "labs");
});

test("snapshot labs are this season's, newest by sample date, no duplicates", () => {
  store.clear();
  saveReport(lab("t26"), LAT);
  saveReport(lab("legacy", { timing: "veraison", date: "2026-08-10", lab: "ST1 Petiole Veraison S1", results: L3.map((row) => ({ ...row })) }, null), LAT);
  saveReport(lab("t27", { date: "2027-05-27", lab: "ST1 Petiole Bloom S2", results: L5.map((row) => ({ ...row })) }, 2027), LAT);
  const raw = rawReports();
  store.set(KEY, JSON.stringify({ reports: [...raw, { ...raw.find((row) => row.id === "t26")!, id: "t26-copy", savedAt: "2026-11-18T00:00:00.000Z" }], jars: [] }));
  const doc = vineyard();
  const s26 = buildSnapshotPayload(doc, null, 2026);
  assert.equal(s26.labIds.tissue, "legacy");
  assert.equal(s26.labIds.soil, null);
  assert.deepEqual(s26.labs.map((row) => row.id), ["t26", "legacy"]);
  const s27 = buildSnapshotPayload(doc, null, 2027);
  assert.equal(s27.labIds.tissue, "t27");
  assert.deepEqual(s27.labs.map((row) => row.id), ["t27"]);
});
