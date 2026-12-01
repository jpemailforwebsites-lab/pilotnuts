import assert from "node:assert/strict";
import test from "node:test";
import { SHARED_CAPS, sharedRow, type Nutrient } from "./budget.ts";
import { GRAPE_RAIL, paceOf } from "./rail.ts";
import { classifySoil } from "./soil-class.ts";
import { blankField } from "./doc.ts";
import { GRAMS_PER_LB } from "./grape-metrics.ts";
import { appliedAcreRate, seasonScopeFigures } from "./nutrient-ledger.ts";
import { type LabReport } from "./plan-evidence.ts";
import { allocateSend } from "../stock/fefo.ts";
import { onHand, openingCounted } from "../stock/ledger.ts";
import { timelineRows } from "./timeline.ts";
import type { FieldDoc } from "./types.ts";
import {
  PACE,
  UPTAKE_LB_PER_AC,
  appliedElemental,
  buildApplicationRecords,
  classesFromReports,
  firmFor,
  foliarSentLine,
  nutrientEffect,
  paceBars,
  planFact,
  planQuietLine,
  seasonTable,
  vineUseLine,
} from "./season-plan.ts";
import { foliarWindow } from "./foliar-windows.ts";

const TAP = "Newest leaves yellow between green veins. Lab iron numbers aren't used.";
const QUIET_DOSE = "Vine use is a reference, not a dose.";
const QUIET_LABEL = "A Low petiole or leaf reading turns this into the label rate for your product.";
const QUIET_BOTH = `${QUIET_DOSE} ${QUIET_LABEL}`;

function fact(nutrient: Nutrient, level: "Low" | "Fine" | "High" | null = null, from: "tissue" | "soil" | null = null) {
  return planFact({ nutrient, crop: "wine", own: null, level, from, yieldTons: 4, yieldLabel: "2025" });
}

function block(): FieldDoc {
  const doc = blankField({
    id: "r4", name: "R4 Test", rows: 4, vinesPerRow: 20, vineFt: 6, rowFt: 10, headlandFt: 0,
    lat: 33.9, lon: -112.1, weatherZip: "85340", now: "2026-11-15T12:00:00.000Z",
  });
  doc.acresOverride = 2;
  return doc;
}

function report(partial: Partial<LabReport> & Pick<LabReport, "kind" | "results">): LabReport {
  return {
    id: "r", fieldId: "r4", scopeId: "field", tissue: "petiole", timing: "bloom",
    date: "2026-05-04", lab: "Lab", method: "DTPA", depth: "0-12 in",
    fileName: "", fileData: "", savedAt: "2026-05-04T00:00:00.000Z",
    ...partial,
  };
}

test("U1 iron unfold is a visual cue, not a rate", () => {
  assert.equal(PACE.Fe.tap, TAP);
  assert.equal(PACE.Fe.lash, null);
  const plain = fact("Fe");
  const low = fact("Fe", "Low", "tissue");
  assert.equal(plain.sentence, "Crop says: no iron rate.");
  assert.equal(plain.basis, "Skip");
  assert.equal(low.basis, "No sourced rate");
  assert.equal(low.sentence, "No sourced iron rate. Use the product label, or set your own.");
  assert.equal(low.lbPerAc, 0);
  for (const row of [plain, low]) {
    assert.equal(row.sentence.includes("Tests do not judge iron here"), false);
    assert.equal(row.sentence.includes("No uptake study for iron yet"), false);
    assert.equal(row.lbPerAc, 0);
    assert.equal(row.would.some((line) => line.label === "Low tissue"), false);
    assert.equal(row.basis.includes("label rate"), false);
  }
  assert.equal(vineUseLine("Fe"), "no vine-use figure");
  assert.equal(firmFor("Fe").includes("petiole"), false);
  assert.deepEqual(firmFor("Fe"), ["soil", "yield"]);
  assert.equal(planQuietLine("Fe").includes("Low petiole"), false);
  assert.equal(planQuietLine("Fe"), QUIET_DOSE);
});

test("U2 other nutrients keep their sentences, would-rows, firm lists, and quiet line", () => {
  assert.equal(fact("N").sentence, "Crop says: put back the nitrogen the fruit carries away.");
  assert.equal(fact("N").lbPerAc, 11.2);
  assert.deepEqual(fact("N").would, [
    { label: "Fine petiole", text: "fruit removal, 2.8 lb N per ton" },
    { label: "High test", text: "0" },
    { label: "Low petiole", text: "the higher of starter 10 or fruit removal" },
  ]);
  assert.deepEqual(firmFor("N"), ["soil", "yield"]);
  assert.equal(planQuietLine("N"), QUIET_DOSE);

  assert.equal(fact("P").sentence, "Crop says: put back the phosphorus the fruit carries away.");
  assert.deepEqual(fact("P").would, [
    { label: "Low petiole", text: "15 lb/ac · WSU range 15–20" },
    { label: "High test", text: "0" },
  ]);
  assert.deepEqual(firmFor("P"), ["soil", "yield"]);
  assert.equal(planQuietLine("P"), QUIET_DOSE);

  assert.equal(fact("K").sentence, "Crop says: put back the potassium the fruit carries away.");
  assert.deepEqual(fact("K").would, [
    { label: "Low petiole", text: "100 lb/ac · WSU range 100–150" },
    { label: "High test", text: "0 · extra K raises wine pH" },
  ]);
  assert.deepEqual(firmFor("K"), ["petiole", "soil", "yield"]);
  assert.equal(planQuietLine("K"), QUIET_DOSE);

  const lowTissue = [{ label: "Low tissue", text: "no number · product label rate, or set my own" }];
  assert.equal(fact("Zn").sentence, "Crop says: zinc is added only when a tissue test reads Low.");
  assert.deepEqual(fact("Zn").would, lowTissue);
  assert.deepEqual(firmFor("Zn"), ["petiole", "soil", "yield"]);
  assert.equal(planQuietLine("Zn"), QUIET_BOTH);
  assert.equal(fact("Zn", "Low", "tissue").basis, "Petiole says Low · neutral Zn 4.5 lb/ac");
  assert.equal(fact("Zn", "Low", "tissue").lbPerAc, 4.5);
  assert.equal(fact("Zn", "Low", "soil").lbPerAc, 4.5);

  assert.equal(fact("Mn").sentence, "Crop says: manganese is added only when a tissue test reads Low.");
  assert.deepEqual(fact("Mn").would, lowTissue);
  assert.deepEqual(firmFor("Mn"), ["petiole", "soil", "yield"]);
  assert.equal(planQuietLine("Mn"), QUIET_BOTH);

  assert.equal(fact("Cu").sentence, "Crop says: copper is added only when a tissue test reads Low.");
  assert.deepEqual(fact("Cu").would, lowTissue);
  assert.deepEqual(firmFor("Cu"), ["petiole", "soil", "yield"]);
  assert.equal(planQuietLine("Cu"), QUIET_BOTH);

  assert.equal(fact("B").sentence, "Boron is added only when a petiole reads Low.");
  assert.deepEqual(fact("B").would, [
    { label: "Low petiole", text: "1 lb B/ac · 16 oz/ac" },
    { label: "High test", text: "0" },
  ]);
  assert.deepEqual(firmFor("B"), ["petiole", "soil", "yield"]);
  assert.equal(planQuietLine("B"), QUIET_BOTH);
});

test("U3 an iron send is recorded and does not move Plan iron", () => {
  const doc = block();
  const foliar = nutrientEffect({
    form: "dry", unit: "lb", amount: 2, density: null, analysis: { Fe: 20 }, pkBasis: "elemental", route: "foliar",
  });
  assert.ok((foliar.nutrients.Fe ?? 0) > 0);
  assert.equal(foliar.unresolved.length, 0);
  const sprayed = buildApplicationRecords({
    eventId: "fe-spray",
    doc,
    route: "foliar",
    date: "2026-06-02",
    varietalIds: [],
    lines: [{ id: "line", productId: "leaf-iron", product: "Leaf iron", nutrients: foliar.nutrients, containers: 2, reiHours: 4, phiDays: 0 }],
  });
  assert.equal(sprayed.ok, true);
  if (!sprayed.ok) return;
  doc.sprays = sprayed.sprays;
  const opening = openingCounted("leaf-iron", 10, "lb");
  const drawn = allocateSend("leaf-iron", 2, "lb", "fe-spray", [], [opening]);
  assert.equal(drawn.short, 0);
  assert.equal(onHand([opening, ...drawn.movements], "leaf-iron"), 8);
  assert.equal(timelineRows(doc, "field", 2026).some((row) => row.type === "send" && row.title === "Leaf iron"), true);
  assert.match(foliarSentLine(doc, "field", 2026, "Fe") ?? "", /^Foliar · /);

  const fe = () => seasonTable(doc, "field", 2026).find((row) => row.nutrient === "Fe")!;
  assert.equal(fe().plannedLb, 0);
  assert.equal(fe().appliedLb, 0);
  assert.equal(fe().leftLb, 0);
  assert.equal(fe().overLb, null);
  assert.deepEqual(seasonScopeFigures(doc, "soil", "field", 2026, fe().plannedLb, fe().plan.lbPerAc, "Fe"), {
    planned: 0, applied: 0, left: 0, over: null,
  });
  assert.equal(appliedAcreRate(doc, "foliar", "field", "Fe", 2026).rate, 0);
  assert.equal(appliedElemental(doc, "field", "Fe", 2026).lb, 0);

  const mix = nutrientEffect({
    form: "dry", unit: "lb", amount: 10, density: null, analysis: { Fe: 5, N: 10, Zn: 2 }, pkBasis: "elemental", route: "soil",
  });
  assert.ok((mix.nutrients.Fe ?? 0) > 0);
  assert.ok((mix.nutrients.N ?? 0) > 0);
  assert.ok((mix.nutrients.Zn ?? 0) > 0);
  const soiled = buildApplicationRecords({
    eventId: "fe-soil",
    doc,
    route: "soil",
    date: "2026-04-02",
    varietalIds: [],
    lines: [{ id: "mix", productId: "mix", product: "Soil mix", nutrients: mix.nutrients, containers: 1, reiHours: 0, phiDays: 0 }],
  });
  assert.equal(soiled.ok, true);
  if (!soiled.ok) return;
  doc.fertilizers = soiled.fertilizers;
  assert.equal(timelineRows(doc, "field", 2026).some((row) => row.type === "send" && row.title === "Soil mix"), true);
  assert.equal(fe().plannedLb, 0);
  assert.equal(fe().appliedLb, 0);
  assert.equal(fe().leftLb, 0);
  assert.equal(fe().overLb, null);
  assert.equal(appliedAcreRate(doc, "soil", "field", "Fe", 2026).rate, 0);
  assert.equal(appliedElemental(doc, "field", "N", 2026).lb, mix.nutrients.N);
  assert.equal(appliedElemental(doc, "field", "Zn", 2026).lb, mix.nutrients.Zn);
  assert.ok((appliedAcreRate(doc, "soil", "field", "Zn", 2026).rate ?? 0) > 0);
  const shared = sharedRow({
    nutrient: "Fe",
    pace: paceOf(GRAPE_RAIL, "Set", "Fe"),
    annual: 5,
    acres: 2,
    soilLb: mix.nutrients.Fe ?? 0,
    foliarG: foliar.nutrients.Fe ?? 0,
  });
  assert.equal(SHARED_CAPS.Fe, undefined);
  assert.equal(shared.cap, null);
  assert.equal(shared.expected, null);
  assert.equal(paceBars("Fe"), null);
  assert.ok((foliar.nutrients.Fe ?? 0) > GRAMS_PER_LB / 100);
});

test("U4 iron uptake, pace, and lab class stay empty", () => {
  assert.equal(UPTAKE_LB_PER_AC.Fe, null);
  assert.equal(paceBars("Fe"), null);
  const soil = classifySoil({ nutrient: "Fe", value: 4, unit: "ppm", method: "DTPA" });
  assert.equal(soil.level, null);
  if (soil.level !== null) return;
  assert.equal(soil.reason, "excluded");
  const rows = classesFromReports([
    report({ kind: "tissue", results: [{ nutrient: "Fe", value: "40", unit: "ppm" }] }),
    report({ id: "soil", kind: "soil", timing: "", results: [{ nutrient: "Fe", value: "8", unit: "ppm", method: "DTPA" }] }),
    report({ id: "zn", kind: "tissue", results: [{ nutrient: "Zn", value: "10", unit: "ppm" }] }),
  ], 2026, 33.9);
  assert.equal(rows.find((row) => row.nutrient === "Fe")?.level, "Low");
  assert.equal(rows.find((row) => row.nutrient === "Fe")?.from, "soil");
  assert.equal(rows.find((row) => row.nutrient === "Zn")?.level, "Low");
  assert.equal(foliarWindow("Fe", "Shoot")?.state, "Open");
  assert.equal(foliarWindow("Fe", "Set")?.state, "Open");
  assert.equal(foliarWindow("Fe", "Dormant")?.state, "Avoid");
  assert.equal(foliarWindow("Fe", "Bloom")?.state, "Caution");
});
