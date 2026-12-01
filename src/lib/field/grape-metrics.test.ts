// Supported grape-metric checks. Synthetic masses are not fertilizer recommendations.
import test from "node:test";
import assert from "node:assert/strict";
import {
  BLOCKERS,
  EXPORT_LB_PER_TON,
  GRAMS_PER_LB,
  PROVISIONAL_YIELD_TONS_PER_ACRE,
  account,
  bloomDiagnostic,
  bookApplicationNotes,
  evaluateAllowance,
  expectedYield,
  exportLbPerAcre,
  harvestedExportLb,
  historicalTonsPerAcre,
  irrigationNitrateLb,
  massForAreas,
  nitrogenGuide,
  nutrientViews,
  previousHarvestOffer,
  roundLb,
  scopeOf,
  soilTissueConflict,
  toElementalLb,
  type ApplicationEvent,
  type GrapeContext,
  type HarvestEvidence,
} from "./grape-metrics.ts";

const inScope: GrapeContext = {
  purpose: "wine",
  region: "california",
  bearing: "bearing",
  system: "field-soil",
  irrigation: "drip",
  cultivar: "Cabernet",
  rootstock: "1103P",
  soilTexture: "sand",
  guideSoil: "sandy",
};

function massEvent(partial: Partial<ApplicationEvent> & Pick<ApplicationEvent, "id" | "quantity">): ApplicationEvent {
  return {
    nutrient: "N",
    route: "soil",
    date: "2026-05-01",
    season: 2026,
    scopeId: "field",
    allocation: [{ areaId: "field", share: 1 }],
    ...partial,
  };
}

test("blockers stay unresolved and name the five gates", () => {
  assert.deepEqual(BLOCKERS.map((row) => row.id), ["n-working-value", "soil-tissue-response", "stage-allocation", "credit-policy", "applicability"]);
});

test("provisional 3 ton export is the literature coefficient times yield, not an allowance", () => {
  assert.equal(PROVISIONAL_YIELD_TONS_PER_ACRE, 3);
  assert.equal(exportLbPerAcre("N", 3), 8.7);
  assert.equal(exportLbPerAcre("P", 3), 1.68);
  assert.equal(exportLbPerAcre("K", 3), 14.7);
  assert.equal(exportLbPerAcre("Ca", 3), 3);
  assert.equal(exportLbPerAcre("Mg", 3), 0.6);
  assert.equal(exportLbPerAcre("S", 3), null);
  assert.equal(exportLbPerAcre("Zn", 3), null);
  const views = nutrientViews({
    ctx: inScope,
    vigor: null,
    enteredTonsPerAcre: null,
    acceptedHistoryTonsPerAcre: null,
    acres: 1,
    areaId: "field",
    season: 2026,
    soilEvents: [],
    petiole: null,
    soilHigh: {},
  });
  const sulfur = views.find((row) => row.nutrient === "S")!;
  assert.equal(sulfur.figure, "—");
  assert.equal(sulfur.role, "Unsupported");
  assert.match(sulfur.lines.join(" "), /not zero/i);
  const nitrogen = views.find((row) => row.nutrient === "N")!;
  assert.notEqual(nitrogen.figure, "8.7");
  assert.match(nitrogen.lines.join(" "), /not added to this guide/);
});

test("synthetic export uses the new yield once and does not change the nitrogen guide", () => {
  assert.equal(roundLb(10 * 3), 30);
  assert.equal(roundLb(10 * 5), 50);
  assert.notEqual(roundLb(10 * 5), 80);
  const first = nitrogenGuide({ inScope: true, irrigation: "drip", vigor: "weak", guideSoil: "sandy" });
  const second = nitrogenGuide({ inScope: true, irrigation: "drip", vigor: "weak", guideSoil: "sandy" });
  assert.deepEqual(second, first);
  assert.equal(first.candidate, 35);
  assert.equal(first.allowanceLbPerAcre, null);
});

test("entered yield replaces the provisional figure; history waits for acceptance", () => {
  assert.equal(expectedYield({ inScope: true, enteredTonsPerAcre: 5, acceptedHistoryTonsPerAcre: 4 }).tonsPerAcre, 5);
  assert.equal(expectedYield({ inScope: true, enteredTonsPerAcre: null, acceptedHistoryTonsPerAcre: null }).source, "provisional");
  const past: HarvestEvidence = {
    id: "h1",
    weightLb: 6000,
    status: "estimate",
    date: "2025-09-01",
    season: 2025,
    scopeId: "block",
    harvestedAcres: 2,
    partial: false,
  };
  assert.equal(historicalTonsPerAcre(past, "block"), 1.5);
  assert.equal(historicalTonsPerAcre(past, "other"), null);
  assert.equal(historicalTonsPerAcre({ ...past, harvestedAcres: null }, "block"), null);
  const offer = previousHarvestOffer(past, "block", 2026);
  assert.equal(offer.offer, true);
  assert.equal(offer.tonsPerAcre, 1.5);
  const ignored = expectedYield({ inScope: true, enteredTonsPerAcre: null, acceptedHistoryTonsPerAcre: null });
  assert.equal(ignored.tonsPerAcre, 3);
  const accepted = expectedYield({ inScope: true, enteredTonsPerAcre: null, acceptedHistoryTonsPerAcre: offer.tonsPerAcre });
  assert.equal(accepted.source, "accepted-history");
  assert.match(accepted.note, /estimate/i);
});

test("partial and current harvests are export reports, not next year's yield", () => {
  const current: HarvestEvidence = {
    id: "now",
    weightLb: 4000,
    status: "measurement",
    date: "2026-09-01",
    season: 2026,
    scopeId: "block",
    harvestedAcres: 2,
    partial: true,
  };
  assert.equal(previousHarvestOffer(current, "block", 2026).offer, false);
  assert.equal(previousHarvestOffer({ ...current, partial: false }, "block", 2026).offer, false);
  assert.equal(harvestedExportLb("K", 2000), 4.9);
  assert.equal(harvestedExportLb("S", 2000), null);
});

test("out-of-scope systems do not inherit the wine-grape figures", () => {
  for (const ctx of [
    { ...inScope, purpose: "table" as const },
    { ...inScope, purpose: "raisin" as const },
    { ...inScope, bearing: "establishing" as const },
    { ...inScope, system: "substrate" as const },
    { ...inScope, region: "unmatched" as const },
    { ...inScope, region: "unrecorded" as const },
  ]) {
    assert.equal(scopeOf(ctx).inScope, false);
    const view = nutrientViews({
      ctx,
      vigor: "medium",
      enteredTonsPerAcre: 9.5,
      acceptedHistoryTonsPerAcre: null,
      acres: 1,
      areaId: "field",
      season: 2026,
      soilEvents: [],
      petiole: null,
      soilHigh: {},
    })[0]!;
    assert.equal(view.figure, "—");
    assert.equal(view.role, "Out of scope");
  }
});

test("nitrogen candidates stay inactive and furrow does not receive 18 or 35", () => {
  const medium = nitrogenGuide({ inScope: true, irrigation: "drip", vigor: "medium", guideSoil: "medium-fine" });
  assert.equal(medium.published, "10–25");
  assert.equal(medium.candidate, null);
  assert.equal(medium.allowanceLbPerAcre, null);
  const weak = nitrogenGuide({ inScope: true, irrigation: "drip", vigor: "weak", guideSoil: "sandy" });
  assert.equal(weak.published, "30–40");
  assert.equal(weak.candidate, 35);
  assert.equal(weak.allowanceLbPerAcre, null);
  assert.equal(nitrogenGuide({ inScope: true, irrigation: "drip", vigor: null, guideSoil: "medium-fine" }).allowanceLbPerAcre, null);
  assert.equal(nitrogenGuide({ inScope: true, irrigation: "drip", vigor: "medium", guideSoil: "unrecorded" }).published, null);
  assert.equal(nitrogenGuide({ inScope: true, irrigation: "drip", vigor: "medium", guideSoil: "sandy" }).published, null);
  const furrow = nitrogenGuide({ inScope: true, irrigation: "furrow", vigor: "medium", guideSoil: "medium-fine" });
  assert.equal(furrow.published, "20–40");
  assert.equal(furrow.candidate, null);
  assert.equal(nitrogenGuide({ inScope: true, irrigation: "furrow", vigor: "weak", guideSoil: "sandy" }).candidate, null);
  const vigorous = nitrogenGuide({ inScope: true, irrigation: "drip", vigor: "vigorous", guideSoil: "unrecorded" });
  assert.equal(vigorous.allowanceLbPerAcre, 0);
  assert.match(vigorous.note, /personal communication/i);
});

test("bloom bands flag boundaries and do not change a rate", () => {
  assert.equal(bloomDiagnostic({ analyte: "nitrate-n", value: 349, window: "bloom", unit: "ppm" }).band, "Deficient");
  assert.equal(bloomDiagnostic({ analyte: "nitrate-n", value: 350, window: "bloom", unit: "ppm" }).band, "Questionable");
  assert.equal(bloomDiagnostic({ analyte: "nitrate-n", value: 500, window: "bloom", unit: "ppm" }).ambiguous, true);
  assert.equal(bloomDiagnostic({ analyte: "nitrate-n", value: 800, window: "bloom", unit: "ppm" }).band, "Adequate");
  assert.equal(bloomDiagnostic({ analyte: "nitrate-n", value: 1200, window: "bloom", unit: "ppm" }).ambiguous, true);
  assert.equal(bloomDiagnostic({ analyte: "nitrate-n", value: 1500, window: "bloom", unit: "ppm" }).unclassified, true);
  assert.match(bloomDiagnostic({ analyte: "nitrate-n", value: 1500, window: "bloom", unit: "ppm" }).next, /no N needed this season/i);
  assert.equal(bloomDiagnostic({ analyte: "nitrate-n", value: 2000, window: "bloom", unit: "ppm" }).unclassified, true);
  const excessive = bloomDiagnostic({ analyte: "nitrate-n", value: 2001, window: "bloom", unit: "ppm" });
  assert.equal(excessive.band, "Excessive");
  assert.equal(excessive.dosingChange, null);
  assert.match(excessive.next, /no N needed this season/i);
  assert.equal(bloomDiagnostic({ analyte: "nitrate-n", value: 100, window: "veraison", unit: "ppm" }).band, null);
  assert.equal(bloomDiagnostic({ analyte: "total-n", value: 100, window: "bloom", unit: "ppm" }).band, null);
  assert.equal(bloomDiagnostic({ analyte: "P", value: 0.15, window: "bloom", unit: "percent" }).ambiguous, true);
  assert.equal(bloomDiagnostic({ analyte: "K", value: 1.5, window: "bloom", unit: "percent" }).ambiguous, true);
  assert.equal(bloomDiagnostic({ analyte: "P", value: 0.09, window: "bloom", unit: "percent" }).band, "Deficient");
  assert.match(soilTissueConflict(true, true) ?? "", /No fertilizer increase/);
  assert.equal(soilTissueConflict(true, false), null);
});

test("method evidence can replace the base; diagnostic-only and withdrawn evidence fall back", () => {
  const first = evaluateAllowance(100, [{ id: "d", kind: "diagnostic-only", value: 1, status: "active" }]);
  assert.equal(first.allowance, 100);
  const next = evaluateAllowance(100, [{ id: "m", kind: "synthetic-method", value: 80, status: "active" }]);
  assert.equal(next.allowance, 80);
  assert.equal(next.fallback, 100);
  const again = evaluateAllowance(100, [
    { id: "m", kind: "synthetic-method", value: 80, status: "corrected", replacesId: null },
    { id: "m2", kind: "synthetic-method", value: 70, status: "active", replacesId: "m" },
  ]);
  assert.equal(again.allowance, 70);
  const withdrawn = evaluateAllowance(100, [{ id: "m", kind: "synthetic-method", value: 80, status: "withdrawn" }]);
  assert.equal(withdrawn.allowance, 100);
  assert.equal(withdrawn.fallback, 100);
});

test("oxide conversion is one step and grams use 453.59237", () => {
  assert.equal(toElementalLb(1, "P2O5"), 0.437);
  assert.equal(toElementalLb(1, "K2O"), 0.830);
  assert.equal(toElementalLb(1, "unknown"), null);
  assert.equal(GRAMS_PER_LB, 453.59237);
  assert.equal(roundLb(1 * GRAMS_PER_LB), 453.59);
});

test("B100/A30, revised B80, B20, and valid B0", () => {
  const applied = massEvent({ id: "a", quantity: { kind: "mass", lb: 30, basis: "elemental" } });
  const row = (allowance: number | null) => account([applied], { allowanceLb: allowance, season: 2026, areaId: "field" });
  const open = row(100);
  assert.equal(open.comparison.available && open.comparison.remaining, 70);
  assert.equal(open.comparison.available && open.comparison.over, 0);
  const revised = row(80);
  assert.equal(revised.comparison.available && revised.comparison.remaining, 50);
  const tight = row(20);
  assert.equal(tight.comparison.available && tight.comparison.remaining, 0);
  assert.equal(tight.comparison.available && tight.comparison.over, 10);
  const zero = row(0);
  assert.equal(zero.comparison.available && zero.comparison.remaining, 0);
  assert.equal(zero.comparison.available && zero.comparison.over, 30);
  const unknown = row(null);
  assert.equal(unknown.comparison.available, false);
  assert.equal(unknown.knownAppliedLb, 30);
});

test("unknown basis keeps the known subtotal and blocks comparison", () => {
  const result = account([
    massEvent({ id: "known", quantity: { kind: "mass", lb: 30, basis: "elemental" } }),
    massEvent({ id: "gap", quantity: { kind: "volume", gallons: 10, densityLbPerGal: null, basis: "elemental" } }),
  ], { allowanceLb: 100, season: 2026, areaId: "field" });
  assert.equal(result.knownAppliedLb, 30);
  assert.equal(result.comparison.available, false);
  assert.ok(result.unresolvedIds.includes("gap"));
});

test("replaying an id adds nothing; a linked reversal keeps both rows", () => {
  const original = massEvent({ id: "a", quantity: { kind: "mass", lb: 30, basis: "elemental" } });
  const replay = account([original, { ...original }], { allowanceLb: 100, season: 2026, areaId: "field" });
  assert.equal(replay.eligibleLb, 30);
  const reversal = massEvent({ id: "rev", quantity: { kind: "mass", lb: -10, basis: "elemental" }, reversalOf: "a" });
  const corrected = account([original, reversal], { allowanceLb: 100, season: 2026, areaId: "field" });
  assert.equal(corrected.eligibleLb, 20);
  assert.equal(corrected.events.length, 2);
  assert.equal(corrected.events[0], original);
});

test("allocation is once across disjoint areas and overlap cannot double", () => {
  const allocation = [{ areaId: "a", share: 0.4 }, { areaId: "b", share: 0.6 }];
  assert.equal(massForAreas(30, allocation, ["a"]), 12);
  assert.equal(massForAreas(30, allocation, ["b"]), 18);
  assert.equal((massForAreas(30, allocation, ["a"]) ?? 0) + (massForAreas(30, allocation, ["b"]) ?? 0), 30);
  assert.equal(massForAreas(30, allocation, ["a", "b"]), 30);
  assert.equal(massForAreas(30, [{ areaId: "a", share: 1 }, { areaId: "b", share: 1 }], ["a", "b"]), null);
});

test("foliar is separate and a duplicate id is not added", () => {
  const result = account([
    massEvent({ id: "soil", quantity: { kind: "mass", lb: 30, basis: "elemental" } }),
    massEvent({ id: "leaf", route: "foliar", quantity: { kind: "mass", lb: 4, basis: "elemental" } }),
    massEvent({ id: "copy", duplicateOf: "soil", quantity: { kind: "mass", lb: 30, basis: "elemental" } }),
  ], { allowanceLb: 100, season: 2026, areaId: "field" });
  assert.equal(result.eligibleLb, 30);
  assert.equal(result.foliarLb, 4);
  assert.equal(result.allRoutesLb, 34);
  assert.equal(result.comparison.available, false);
});

test("season boundaries skip another year and flag an undated row", () => {
  const result = account([
    massEvent({ id: "this", date: "2026-01-15", quantity: { kind: "mass", lb: 10, basis: "elemental" } }),
    massEvent({ id: "last", date: "2025-12-31", season: 2025, quantity: { kind: "mass", lb: 99, basis: "elemental" } }),
    massEvent({ id: "none", date: null, season: null, quantity: { kind: "mass", lb: 5, basis: "elemental" } }),
  ], { allowanceLb: 100, season: 2026, areaId: "field", lat: 36 });
  assert.equal(result.eligibleLb, 10);
  assert.equal(result.comparison.available, false);
  assert.ok(result.unresolvedIds.includes("none"));
});

test("recalculation does not mutate application events", () => {
  const events = [massEvent({ id: "a", quantity: { kind: "mass", lb: 30, basis: "elemental" } })];
  const snapshot = events.map((event) => ({ ...event, quantity: { ...event.quantity }, allocation: event.allocation.map((row) => ({ ...row })) }));
  account(events, { allowanceLb: 100, season: 2026, areaId: "field" });
  account(events, { allowanceLb: 80, season: 2026, areaId: "field" });
  assert.deepEqual(events, snapshot);
  assert.equal(events[0].id, "a");
});

test("irrigation nitrate mass is not a credit", () => {
  const row = irrigationNitrateLb(10, 1000);
  assert.ok(row.suppliedLb > 0);
  assert.equal(row.creditable, false);
});

test("book records without a basis are not called exact", () => {
  assert.match(bookApplicationNotes([{ id: "f", date: "2026-01-01", product: "Urea", lbNPerAcre: 10, varietalId: "", note: "" }], []), /not exact/);
});

test("export coefficients match the provisional fresh-fruit table", () => {
  assert.deepEqual(EXPORT_LB_PER_TON, { N: 2.9, P: 0.56, K: 4.9, Ca: 1, Mg: 0.2 });
});
