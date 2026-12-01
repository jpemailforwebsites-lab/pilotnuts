import assert from "node:assert/strict";
import test from "node:test";
import { blankField } from "./doc.ts";
import { saveJarDraft, saveReport, type LabReport } from "./plan-evidence.ts";
import { saveSeasonTarget, seasonTable, planSoilWarnings, soilPicture } from "./season-plan.ts";
import { classifySoil, depthFeet, isChlorideProduct, nitrateLbPerAc, SOIL_BANDS, soilPpm } from "./soil-class.ts";
import type { Nutrient } from "./budget.ts";

function memory() {
  const store = new Map<string, string>();
  const localStorage = {
    getItem: (key: string) => (store.has(key) ? store.get(key)! : null),
    setItem: (key: string, value: string) => { store.set(key, String(value)); },
    removeItem: (key: string) => { store.delete(key); },
    clear: () => { store.clear(); },
    key: (index: number) => [...store.keys()][index] ?? null,
    get length() { return store.size; },
  };
  Object.defineProperty(globalThis, "localStorage", { value: localStorage, configurable: true });
  Object.defineProperty(globalThis, "window", {
    value: { localStorage, dispatchEvent: () => true },
    configurable: true,
  });
}

function field(): ReturnType<typeof blankField> {
  const doc = blankField({
    id: "f", name: "Block", rows: 1, vinesPerRow: 1, vineFt: 6, rowFt: 10, headlandFt: 0,
    lat: 33.4, lon: -112, weatherZip: "85001", now: "2026-11-08T12:00:00.000Z",
  });
  doc.acresOverride = 1.82;
  return doc;
}

function soil(results: LabReport["results"], extra: Partial<LabReport> = {}): LabReport {
  return {
    id: extra.id ?? "soil-1",
    fieldId: "f",
    scopeId: "field",
    kind: "soil",
    tissue: "",
    date: "2026-03-01",
    lab: "Lab",
    method: "",
    depth: "",
    fileName: "",
    fileData: "",
    results,
    savedAt: "2026-03-01T00:00:00.000Z",
    ...extra,
  };
}

function texture() {
  saveJarDraft({
    fieldId: "f",
    scopeId: "field",
    unit: "cm",
    sand: "60",
    silt: "25",
    clay: "15",
    note: "",
    started: "2026-03-02",
    clear: true,
    status: "saved",
    texture: "Sandy loam",
    sandPct: 60,
    siltPct: 25,
    clayPct: 15,
    savedAt: "2026-03-02",
  });
}

function row(doc: ReturnType<typeof field>, nutrient: Nutrient) {
  return seasonTable(doc, "field", 2026).find((item) => item.nutrient === nutrient)!;
}

test("every soil cutoff is Low just below, Fine at the line, and High just above", () => {
  for (const band of SOIL_BANDS) {
    const method = band.method;
    const below = classifySoil({ nutrient: band.nutrient, value: band.low - 0.01, unit: "ppm", method });
    const atLow = classifySoil({ nutrient: band.nutrient, value: band.low, unit: "ppm", method });
    assert.equal(below.level, "Low", `${band.nutrient} ${method} below`);
    assert.equal(atLow.level, "Fine", `${band.nutrient} ${method} at low`);
    if (band.high == null) {
      const above = classifySoil({ nutrient: band.nutrient, value: band.low + 50, unit: "ppm", method });
      assert.equal(above.level, "Fine", `${band.nutrient} ${method} has no High`);
      continue;
    }
    const atHigh = classifySoil({ nutrient: band.nutrient, value: band.high, unit: "ppm", method });
    const above = classifySoil({ nutrient: band.nutrient, value: band.high + 0.01, unit: "mg/kg", method });
    assert.equal(atHigh.level, "Fine", `${band.nutrient} ${method} at high`);
    assert.equal(above.level, "High", `${band.nutrient} ${method} above`);
  }
});

test("meq/100g converts only K, Ca and Mg, and other units stay unmatched", () => {
  assert.equal(soilPpm("K", 1, "meq/100g"), 390);
  assert.equal(soilPpm("Ca", 1, "meq/100g"), 200);
  assert.equal(soilPpm("Mg", 1, "meq/100g"), 121);
  assert.equal(soilPpm("P", 1, "meq/100g"), null);
  assert.equal(classifySoil({ nutrient: "K", value: 60, unit: "lb/ac", method: "Ammonium acetate" }).level, null);
  assert.equal(classifySoil({ nutrient: "N", value: 2500, unit: "ppm", method: "KCl nitrate" }).level, "High");
  assert.equal(classifySoil({ nutrient: "Fe", value: 4, unit: "ppm", method: "DTPA" }).level, null);
  assert.equal(classifySoil({ nutrient: "P", value: 6, unit: "ppm", method: "Mehlich-3" }).level, null);
  assert.equal(classifySoil({ nutrient: "S", value: 8, unit: "ppm", method: "M-3" }).level, "Fine");
  assert.equal(classifySoil({ nutrient: "B", value: 0.3, unit: "ppm", method: "CaNO₃" }).level, "Low");
  assert.equal(classifySoil({ nutrient: "P", value: 6, unit: "ppm", method: "home kit" }).level, null);
  assert.equal(depthFeet("12 in"), 1);
  assert.equal(nitrateLbPerAc(5, 2, 1, null), 24.5);
  assert.equal(nitrateLbPerAc(5, 2, 1, 70), 28);
  assert.equal(isChlorideProduct("KCl 0-0-60"), true);
  assert.equal(isChlorideProduct("Kelp extract"), false);
});

test("a matched soil test moves Planned, and a missing texture holds Low and Fine", () => {
  memory();
  const doc = field();
  texture();
  saveReport(soil([{ nutrient: "K", value: "60", unit: "ppm" }], { method: "Ammonium acetate" }));
  let k = row(doc, "K").plan;
  assert.equal(k.lbPerAc, 80);
  assert.equal(k.basis, "Soil says Low · build-up");

  memory();
  texture();
  saveReport(soil([{ nutrient: "K", value: "300", unit: "ppm" }], { method: "Ammonium acetate" }));
  k = row(doc, "K").plan;
  assert.equal(k.lbPerAc, 0);
  assert.equal(k.basis, "Soil says high · ×0");

  memory();
  saveReport(soil([{ nutrient: "K", value: "300", unit: "ppm" }], { method: "Ammonium acetate" }));
  assert.equal(row(doc, "K").plan.lbPerAc, 0);
  memory();
  saveReport(soil([{ nutrient: "K", value: "60", unit: "ppm" }], { id: "low", method: "Ammonium acetate" }));
  k = row(doc, "K").plan;
  assert.equal(k.lbPerAc, 80); // oxide build-up to K 100, no yield
  assert.equal(k.basis, "Soil says Low · build-up");
});

test("Olsen phosphorus, Mehlich, magnesium, petiole and an own target", () => {
  memory();
  const doc = field();
  texture();
  saveReport(soil([{ nutrient: "P", value: "12", unit: "ppm" }], { method: "Olsen" }));
  assert.equal(row(doc, "P").plan.lbPerAc, 0);

  memory();
  texture();
  saveReport(soil([{ nutrient: "P", value: "6", unit: "ppm" }], { method: "Olsen" }));
  let p = row(doc, "P").plan;
  assert.equal(p.lbPerAc, null); // QF-6: no guessed 3 t/ac (was 1.8)
  assert.equal(p.basis, "Soil says enough · upkeep");

  memory();
  texture();
  saveReport(soil([{ nutrient: "P", value: "3", unit: "ppm" }], { method: "Olsen" }));
  p = row(doc, "P").plan;
  assert.equal(p.lbPerAc, 67.5);
  assert.equal(p.basis, "Soil says Low · build-up");

  memory();
  texture();
  saveReport(soil([{ nutrient: "P", value: "6", unit: "ppm" }], { method: "Mehlich-3" }));
  p = row(doc, "P").plan;
  assert.equal(p.lbPerAc, null); // QF-6
  assert.equal(p.basis, "Soil says · lab method not matched");

  memory();
  texture();
  saveReport(soil([{ nutrient: "Mg", value: "50", unit: "ppm" }], { method: "Ammonium acetate" }));
  let mg = row(doc, "Mg").plan;
  assert.equal(mg.lbPerAc, 0);
  assert.equal(mg.basis, "No sourced rate");

  memory();
  texture();
  saveReport(soil([{ nutrient: "Mg", value: "80", unit: "ppm" }], { method: "Ammonium acetate" }));
  mg = row(doc, "Mg").plan;
  assert.equal(mg.lbPerAc, null); // QF-6
  assert.equal(mg.basis, "Soil says enough · upkeep");

  memory();
  texture();
  saveReport(soil([{ nutrient: "K", value: "300", unit: "ppm" }], { method: "Ammonium acetate" }));
  saveReport(soil([
    { nutrient: "K", value: "0.8", unit: "%" },
  ], { id: "pet", kind: "tissue", tissue: "petiole", timing: "bloom", date: "2026-05-20", method: "" }));
  const pet = row(doc, "K").plan;
  assert.equal(pet.lbPerAc, 100);
  assert.equal(pet.from, "tissue");
  assert.equal(pet.basis, "Petiole says Low · 100 lb/ac");
  assert.notEqual(pet.sentence, "uptake problem, not supply");

  memory();
  texture();
  saveReport(soil([{ nutrient: "K", value: "300", unit: "ppm" }], { method: "Ammonium acetate" }));
  saveSeasonTarget("f", 2026, "field", "K", 25);
  const own = row(doc, "K").plan;
  assert.equal(own.lbPerAc, 25);
  assert.equal(own.basis, "Your target · Soil says high · your target still applies");
});

test("soil nitrogen, a home kit, chloride and nitrate do not invent a rate", () => {
  memory();
  const doc = field();
  texture();
  saveReport(soil([{ nutrient: "N", value: "2500", unit: "ppm" }], { method: "KCl nitrate" }));
  const n = row(doc, "N").plan;
  assert.equal(n.lbPerAc, 0);
  assert.equal(n.basis, "Soil says high");

  memory();
  texture();
  saveReport(soil([{ nutrient: "P", value: "3", unit: "ppm" }], { method: "home kit" }));
  const kit = row(doc, "P").plan;
  assert.equal(kit.lbPerAc, null); // QF-6: a kit does not invent a phosphorus rate (was 1.8)
  assert.equal(kit.basis, "Crop says · fruit upkeep");

  memory();
  texture();
  saveReport(soil([{ nutrient: "Cl", value: "30", unit: "ppm" }], { method: "" }));
  const k = row(doc, "K").plan;
  assert.equal(k.lbPerAc, null); // QF-6: chloride does not invent a potassium rate (was 18)
  assert.equal(k.basis, "Crop says · fruit upkeep");
  assert.equal(planSoilWarnings(doc, "field").includes("Salty soil · no chloride fertilizers"), false);

  memory();
  texture();
  saveReport(soil([{ nutrient: "Cl", value: "350", unit: "ppm" }], { method: "" }));
  assert.ok(planSoilWarnings(doc, "field").includes("Salty soil · no chloride fertilizers"));

  memory();
  saveReport(soil([
    { nutrient: "NO3-N", value: "5", unit: "ppm" },
    { nutrient: "NH4-N", value: "2", unit: "ppm" },
  ], { depth: "12 in", method: "KCl nitrate" }));
  const nitrate = row(doc, "N").plan;
  assert.equal(nitrate.lbPerAc, 10);
  assert.equal(nitrate.basis, "Crop says · starter 10 lb/ac");
  assert.equal(soilPicture(doc, "field").nitrate, "Soil nitrate about 24.5 lb/ac before bloom");
  assert.doesNotMatch(nitrate.basis, /Soil nitrate/);
});
