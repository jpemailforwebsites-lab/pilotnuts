import assert from "node:assert/strict";
import test from "node:test";
import { mapBudgetGroups } from "./budget.ts";
import { activeVarietals } from "./doc.ts";
import { displayAcres, planAcres } from "./math.ts";
import { nextStrip, soilFact, testChips, theoryLine } from "./plan-basis.ts";
import { makeBlockSample } from "./sample.ts";
import { freshVarietal } from "./season.ts";
import { blankField } from "./doc.ts";
import { applyOp } from "./ops.ts";
import type { FieldDoc, Op } from "./types.ts";

function step(doc: FieldDoc | null, op: Op): FieldDoc {
  const next = applyOp(doc, op);
  if (!next.ok) throw new Error(`${op.type}: ${next.reason}`);
  return next.doc;
}

function block(): FieldDoc {
  const seed = blankField({
    id: "f", name: "Block", rows: 2, vinesPerRow: 2, vineFt: 6, rowFt: 10, headlandFt: 0,
    lat: 34, lon: -120, elevationFt: 100, weatherZip: "93446", timezone: "America/Los_Angeles", property: "Ranch", now: "2026-06-01T12:00:00.000Z",
  });
  seed.acresOverride = 1.82;
  let doc = step(null, { id: "create", fieldId: "f", type: "field.create", doc: seed, baseVersion: 0 });
  doc = step(doc, {
    id: "va", fieldId: "f", type: "varietal.create", baseVersion: 0,
    varietal: freshVarietal({ id: "cab", name: "Cabernet", color: "#7a1f2b" }),
    cells: [{ r: 1, v: 1, before: "" }, { r: 1, v: 2, before: "" }],
  });
  for (let i = 0; i < doc.states.length; i += 1) if (doc.states[i] !== "black") doc.states[i] = "live";
  return doc;
}

test("theory line: whole field and Cabernet acres match Data, and a complete line has no gaps", () => {
  const doc = makeBlockSample("2026-11-08T12:00:00.000Z");
  const whole = theoryLine(doc, "field", 2026);
  assert.equal(whole.acres, planAcres(doc));
  assert.equal(displayAcres(doc).acres, 1.82);
  assert.equal(whole.acres, displayAcres(doc).acres);
  const cab = activeVarietals(doc).find((item) => item.name === "Cabernet");
  assert.ok(cab);
  const line = theoryLine(doc, cab!.id, 2026);
  const dataAcres = mapBudgetGroups(doc).find((group) => group.id === `varietal:${cab!.id}`)?.acres ?? 0;
  assert.equal(line.acres, dataAcres);
  assert.ok(line.acres > 0);
  assert.equal(line.cropLabel, "Wine grapes");
  assert.ok(line.stage);
  assert.deepEqual(line.missing, []);
});

test("a new block with no saved stage starts at Dormant", () => {
  const line = theoryLine(block(), "cab", 2026);
  assert.equal(line.cropLabel, "Wine grapes");
  assert.ok(line.acres > 0);
  assert.equal(line.stage, "Dormant");
  assert.equal(line.stageDots, undefined);
  assert.deepEqual(line.missing, []);
});

test("sends count only this season's records in scope", () => {
  const doc = block();
  const cab = doc.varietals.find((item) => item.id === "cab")!;
  doc.varietals = [{ ...cab, stage: { name: "Bloom", season: 2026, setAt: "2026-05-01T00:00:00.000Z", setBy: "user" } }];
  doc.fertilizers = [
    { id: "this", date: "2026-05-01", product: "Compost", lbNPerAcre: 10, varietalId: "", note: "", nutrients: { N: 1 } },
    { id: "old", date: "2024-05-01", product: "Compost", lbNPerAcre: 10, varietalId: "", note: "", nutrients: { N: 9 } },
    { id: "cab-only", date: "2026-06-01", product: "Gypsum", lbNPerAcre: 0, varietalId: "cab", note: "", nutrients: { Ca: 1 } },
  ];
  doc.sprays = [
    { id: "other", date: "2026-06-02", time: "06:00", product: "Kelp", target: "", phiDays: 0, reiHours: 0, varietalId: "merlot", note: "", nutrients: { K: 1 } },
  ];
  const field = theoryLine(doc, "field", 2026);
  const varietal = theoryLine(doc, "cab", 2026);
  assert.deepEqual(field.missing, []);
  assert.equal(field.stage, "Bloom");
  assert.equal(field.sends, 3);
  assert.equal(varietal.sends, 2);
  assert.deepEqual(varietal.missing, []);
});

const quiet = { soilRetestYears: null };

test("chips on a field with no reports: missing soil, yield, and petiole; vigor is due once Bloom is reached", () => {
  const doc = block();
  doc.varietals = doc.varietals.map((item) => ({ ...item, stage: { name: "Bloom", season: 2026, setAt: "2026-05-01T00:00:00.000Z", setBy: "user" } }));
  const chips = testChips(doc, "field", 2026, quiet);
  assert.equal(chips.find((chip) => chip.id === "soil")?.state, "missing");
  const yieldChip = chips.find((chip) => chip.id === "yield");
  assert.equal(yieldChip?.name, "Yield 2025");
  assert.equal(yieldChip?.state, "missing");
  assert.equal(yieldChip?.sub, "not saved");
  assert.equal(chips.find((chip) => chip.id === "petiole")?.sub, "at bloom");
  assert.equal(chips.find((chip) => chip.id === "vigor")?.state, "due");
  assert.equal(chips.find((chip) => chip.id === "vigor")?.sub, "1 due");
  assert.deepEqual(nextStrip({
    scopeId: "field",
    vigor: [{ id: "cab", name: "Cabernet", state: "missing" }],
    theoryMissing: theoryLine(doc, "field", 2026).missing,
    soil: "missing",
  }), { action: "Add", label: "Soil" });
});

test("a 2023 soil report is done and stays done while retest years are unset", () => {
  const doc = block();
  doc.soils = [{ id: "s", date: "2023-10-01", kind: "soil", varietalId: "", lab: "Valley", note: "" }];
  const open = testChips(doc, "field", 2026, quiet).find((chip) => chip.id === "soil");
  assert.equal(open?.state, "done");
  assert.equal(open?.sub, "2023");
  const fact = soilFact(doc, "field", 2026, quiet);
  assert.equal(fact.seasonsOld, 3);
  assert.equal(fact.state, "done");
  assert.equal(testChips(doc, "field", 2026, { soilRetestYears: 3 }).find((chip) => chip.id === "soil")?.state, "stale");
  assert.equal(testChips(doc, "field", 2026, { soilRetestYears: 4 }).find((chip) => chip.id === "soil")?.state, "done");
  const fromLab = soilFact(doc, "cab", 2026, {
    soilRetestYears: null,
    labReports: [{ scopeId: "field", kind: "soil", date: "2023-10-02", depth: "0 to 12 in", results: [{ nutrient: "P", value: "12" }, { nutrient: "K", value: "40" }, { nutrient: "Ca", value: "800" }], texture: "Sandy loam" }],
  });
  assert.equal(fromLab.state, "done");
  assert.deepEqual(fromLab.nutrients, ["P", "K", "Ca"]);
  assert.equal(fromLab.texture, "Sandy loam");
  assert.equal(fromLab.textureFrom, "lab");
  assert.equal(fromLab.values, 3);
});

test("yield is the previous season only, and a southern field follows seasonOf", () => {
  const doc = block();
  doc.lat = 34;
  doc.harvests = [
    { id: "a", date: "2025-09-01", varietalId: "cab", tons: 2, plantedAcres: 0.3, plantedVines: 10 },
    { id: "b", date: "2025-09-02", varietalId: "mer", tons: 1.5, plantedAcres: 0.3, plantedVines: 10 },
    { id: "c", date: "2025-10-01", varietalId: "", tons: 0.5, plantedAcres: 1, plantedVines: 20 },
    { id: "d", date: "2026-09-01", varietalId: "cab", tons: 9, plantedAcres: 0.3, plantedVines: 10 },
  ];
  assert.equal(testChips(doc, "field", 2026, quiet).find((chip) => chip.id === "yield")?.sub, "4 t");
  assert.equal(testChips(doc, "cab", 2026, quiet).find((chip) => chip.id === "yield")?.sub, "2 t");
  assert.equal(testChips(doc, "missing", 2026, quiet).find((chip) => chip.id === "yield")?.sub, "not saved");
  doc.lat = -35;
  doc.harvests = [
    { id: "sh1", date: "2026-03-01", varietalId: "", tons: 1.25, plantedAcres: 1, plantedVines: 1 },
    { id: "sh2", date: "2026-08-01", varietalId: "", tons: 9, plantedAcres: 1, plantedVines: 1 },
  ];
  assert.equal(testChips(doc, "field", 2026, quiet).find((chip) => chip.id === "yield")?.sub, "1.25 t");
});

test("petiole is this season, bloom or veraison when named, otherwise the sample date", () => {
  const doc = block();
  assert.equal(testChips(doc, "cab", 2026, quiet).find((chip) => chip.id === "petiole")?.sub, "at bloom");
  assert.equal(testChips(doc, "cab", 2026, {
    soilRetestYears: null,
    labReports: [{ scopeId: "cab", kind: "tissue", tissue: "petiole", date: "2026-05-20", timing: "bloom" }],
  }).find((chip) => chip.id === "petiole")?.sub, "Bloom");
  assert.equal(testChips(doc, "cab", 2026, {
    soilRetestYears: null,
    labReports: [{ scopeId: "field", kind: "tissue", tissue: "blade", date: "2026-07-01", timing: "" }],
  }).find((chip) => chip.id === "petiole")?.sub, "Jul 1");
  assert.equal(testChips(doc, "cab", 2026, {
    soilRetestYears: null,
    labReports: [{ scopeId: "cab", kind: "tissue", tissue: "petiole", date: "2024-05-01", timing: "veraison" }],
  }).find((chip) => chip.id === "petiole")?.state, "missing");
  doc.soils = [{ id: "p", date: "2026-06-02", kind: "petiole", varietalId: "cab", lab: "", note: "" }];
  assert.equal(testChips(doc, "cab", 2026, quiet).find((chip) => chip.id === "petiole")?.state, "done");
});

test("the next strip is vigor, then theory, then soil, and it hides when nothing is open", () => {
  assert.deepEqual(nextStrip({
    scopeId: "field",
    vigor: [{ id: "cab", name: "Cabernet", state: "due" }, { id: "mer", name: "Merlot", state: "due" }],
    theoryMissing: ["stage"],
    soil: "missing",
  }), { action: "Rate", label: "Vigor · Cabernet" });
  assert.deepEqual(nextStrip({
    scopeId: "mer",
    vigor: [{ id: "cab", name: "Cabernet", state: "due" }, { id: "mer", name: "Merlot", state: "missing" }],
    theoryMissing: ["acres"],
    soil: "missing",
  }), { action: "Fix", label: "Theory · acres" });
  assert.equal(nextStrip({
    scopeId: "cab",
    vigor: [{ id: "cab", name: "Cabernet", state: "missing" }],
    theoryMissing: [],
    soil: "done",
  }), null);
});
