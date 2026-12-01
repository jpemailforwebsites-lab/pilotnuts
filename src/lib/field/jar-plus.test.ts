import assert from "node:assert/strict";
import test from "node:test";
import { textureClass } from "./conditioning.ts";
import { makeSample } from "./sample.ts";
import type { SoilBook, SoilTestResult } from "./soil-status.ts";
import { advanceRun, beginRun, conditioningPlan, finishRun, jarFlags, soilFacts } from "./soil-unit.ts";
import { grapePack } from "./crop-pack.ts";

const TODAY = "2026-11-02";

function empty(): SoilBook {
  return { readings: [], tests: [], notes: [], dismissed: [], labs: [], runs: [], results: [] };
}

function ready(book: SoilBook, fieldId: string) {
  const run = beginRun(book, fieldId, "", "jar", `${TODAY}T12:00:00.000Z`);
  advanceRun(book, run.id, `${TODAY}T12:00:00.000Z`);
  run.step = 2;
  run.status = "attention";
  return run;
}

function jar(fieldId: string, partial: Partial<SoilTestResult>): SoilTestResult {
  return {
    id: partial.id ?? "jar",
    fieldId,
    zoneId: "",
    test: "jar",
    date: TODAY,
    method: "Jar",
    sand: 40,
    silt: 40,
    clay: 20,
    texture: "Loam",
    ...partial,
  };
}

test("JAR-PLUS C6: Pick column maps the 12 USDA classes", () => {
  assert.equal(textureClass("Sand"), "sand");
  assert.equal(textureClass("Loamy sand"), "sand");
  assert.equal(textureClass("Sandy loam"), "loam");
  assert.equal(textureClass("Loam"), "loam");
  assert.equal(textureClass("Silt loam"), "loam");
  assert.equal(textureClass("Silt"), "silt");
  assert.equal(textureClass("Sandy clay loam"), "clay");
  assert.equal(textureClass("Clay loam"), "clay");
  assert.equal(textureClass("Silty clay loam"), "clay");
  assert.equal(textureClass("Sandy clay"), "clay");
  assert.equal(textureClass("Silty clay"), "clay");
  assert.equal(textureClass("Clay"), "clay");
  assert.equal(textureClass("Clayey"), null);
});

test("JAR-PLUS: jar EC and pH never feed the engine, and suspicion is not sodic", () => {
  const doc = makeSample();
  const book = empty();
  book.results = [jar(doc.id, {
    source: "1:1 cup",
    texture: "Sand",
    sand: 100,
    silt: 0,
    clay: 0,
    ec: 1.5,
    ph: 9.2,
    cloudy: true,
    dispersant: false,
    colorNote: "black + greasy/oily surface",
    sodicSuspect: true,
  })];
  const facts = soilFacts(doc, book, "", TODAY, []);
  assert.equal(facts.ec, null);
  assert.equal(facts.ph, null);
  assert.equal(facts.sodic, null);
  const flags = jarFlags(book, doc.id, "");
  assert.equal(flags.saltCheck, true);
  assert.equal(flags.sodicSuspect, true);
  assert.equal(flags.messages.includes("Salt check: send a saturated-paste test"), true);
  assert.equal(flags.messages.includes("Possible sodium problem. Send a lab sample for SAR/ESP."), true);
  const plan = conditioningPlan(facts);
  assert.equal(plan.locked, false);
  if (!plan.locked) assert.equal(plan.broadcast.some((item) => item.id === "gypsum"), false);
});

test("JAR-PLUS: salt tops use 1.3 for silt and sandy clay loam, and slurry is flag-only", () => {
  const doc = makeSample();
  const at = (texture: string, ec: number, source: "1:1 cup" | "jar-slurry" = "1:1 cup") => {
    const book = empty();
    book.results = [jar(doc.id, { texture, source, ec, ph: 7 })];
    return jarFlags(book, doc.id, "").saltCheck;
  };
  assert.equal(at("Silt", 1.3), false);
  assert.equal(at("Silt", 1.31), true);
  assert.equal(at("Sandy clay loam", 1.3), false);
  assert.equal(at("Sandy clay loam", 1.31), true);
  assert.equal(at("Clay", 1.4), false);
  assert.equal(at("Sand", 1.1), false);
  assert.equal(at("Sand", 0.2, "jar-slurry"), true);
  const quiet = empty();
  quiet.results = [jar(doc.id, { cloudy: true, dispersant: true, ph: 7, colorNote: "normal" })];
  assert.equal(jarFlags(quiet, doc.id, "").sodicSuspect, false);
});

test("JAR-PLUS: Kit fizz beats a newer Jar fizz; Jar decides only with no Kit", () => {
  const doc = makeSample();
  const book = empty();
  book.results = [
    jar(doc.id, { texture: "Loam" }),
    { id: "meter", fieldId: doc.id, zoneId: "", test: "ecph", date: "2026-10-01", method: "Meter", ec: 0.4, ph: 5 },
    { id: "kit-fizz", fieldId: doc.id, zoneId: "", test: "fizz", date: "2026-10-01", method: "Kit", positive: false },
    { id: "jar-fizz", fieldId: doc.id, zoneId: "", test: "fizz", date: TODAY, method: "Jar", positive: true },
    { id: "jar-ec", fieldId: doc.id, zoneId: "", test: "ecph", date: TODAY, method: "Jar", ec: 9, ph: 9.2 },
  ];
  const kitWins = soilFacts(doc, book, "", TODAY, []);
  assert.equal(kitWins.fizzPositive, false);
  assert.equal(kitWins.ph, 5);
  assert.equal(kitWins.ec, 0.4);
  const pack = { ...grapePack(doc.weatherZip), pH: { min: 6, max: 7.5 }, ec: { max: 2 }, sar: { sodic_min: 13 }, esp: { sodic_min: 15 }, om: { min: 1 }, cec: { min: 10 } };
  const withKit = conditioningPlan(kitWins, pack);
  assert.equal(withKit.locked, false);
  if (!withKit.locked) assert.equal(withKit.broadcast.some((item) => item.id === "lime"), true);

  const onlyJar = empty();
  onlyJar.results = [
    jar(doc.id, { texture: "Loam" }),
    { id: "meter", fieldId: doc.id, zoneId: "", test: "ecph", date: "2026-10-01", method: "Meter", ec: 0.4, ph: 5 },
    { id: "jar-fizz", fieldId: doc.id, zoneId: "", test: "fizz", date: TODAY, method: "Jar", positive: true },
  ];
  const jarOnly = soilFacts(doc, onlyJar, "", TODAY, []);
  assert.equal(jarOnly.fizzPositive, true);
  const blocked = conditioningPlan(jarOnly, pack);
  assert.equal(blocked.locked, false);
  if (!blocked.locked) assert.equal(blocked.broadcast.some((item) => item.id === "lime"), false);
});

test("JAR-PLUS: a jar save stores extras as info, logs them, and leaves the engine alone", () => {
  const doc = makeSample();
  const book = empty();
  const run = ready(book, doc.id);
  const error = finishRun(book, run.id, TODAY, {
    sand: 100,
    silt: 0,
    clay: 0,
    source: "1:1 cup",
    dispersant: false,
    water: "tap",
    tapEc: 0.2,
    ec: 3,
    ph: 9.2,
    cloudy: true,
    colorNote: "black + greasy/oily surface",
    fizz: true,
    fizzNote: "strong",
  });
  assert.equal(error, null);
  const saved = book.results ?? [];
  const row = saved.find((item) => item.test === "jar");
  const ecph = saved.find((item) => item.test === "ecph");
  const fizz = saved.find((item) => item.test === "fizz");
  assert.equal(row?.texture, "Sand");
  assert.equal(row?.method, "Jar");
  assert.equal(row?.ec, 2.8);
  assert.equal(row?.sodicSuspect, true);
  assert.equal(row?.ratio, "1:1 vol");
  assert.equal(ecph?.method, "Jar");
  assert.equal(ecph?.ec, 2.8);
  assert.equal(ecph?.ph, 9.2);
  assert.equal(fizz?.method, "Jar");
  assert.equal(fizz?.positive, true);
  assert.deepEqual(book.tests.map((item) => item.test).sort(), ["ecph", "fizz", "jar"]);
  for (const item of book.tests) {
    assert.match(item.note, /source 1:1 cup/);
    assert.match(item.note, /1:1 vol/);
    assert.match(item.note, new RegExp(item.test === "jar" ? row!.id : item.test === "ecph" ? ecph!.id : fizz!.id));
  }
  assert.match(book.tests.find((item) => item.test === "jar")?.note ?? "", /strong/);
  const facts = soilFacts(doc, book, "", TODAY, []);
  assert.equal(facts.ec, null);
  assert.equal(facts.ph, null);
  assert.equal(facts.fizzPositive, true);
  assert.equal(facts.sodic, null);
  const plan = conditioningPlan(facts);
  assert.equal(plan.locked, false);
  if (!plan.locked) assert.equal(plan.broadcast.some((item) => item.id === "gypsum"), false);

  const bare = empty();
  const bareRun = ready(bare, doc.id);
  assert.equal(finishRun(bare, bareRun.id, TODAY, { sand: 40, silt: 40, clay: 20 }), null);
  assert.equal(bare.results?.length, 1);
  assert.equal(bare.tests.length, 1);
  assert.match(bare.tests[0]?.note ?? "", /source —/);

  const missing = empty();
  const missingRun = ready(missing, doc.id);
  assert.equal(finishRun(missing, missingRun.id, TODAY, { sand: 40, silt: 40, clay: 20, ec: 1 }), "Pick a method for the extra readings.");
  assert.equal(missing.results?.length ?? 0, 0);

  const tds = empty();
  const tdsRun = ready(tds, doc.id);
  assert.equal(finishRun(tds, tdsRun.id, TODAY, { sand: 100, silt: 0, clay: 0, source: "1:1 cup", tdsPpm: 640, tdsFactor: 0.64 }), null);
  assert.equal(tds.results?.find((item) => item.test === "jar")?.ec, 1);
  assert.equal(soilFacts(doc, tds, "", TODAY, []).ec, null);
  const noted = empty();
  const notedRun = ready(noted, doc.id);
  assert.equal(finishRun(noted, notedRun.id, TODAY, { sand: 100, silt: 0, clay: 0, source: "jar-slurry", tdsPpm: 500 }), null);
  assert.equal(noted.results?.find((item) => item.test === "jar")?.ec, undefined);
  assert.match(noted.tests[0]?.note ?? "", /TDS 500 ppm \(no factor\)/);
});
