import assert from "node:assert/strict";
import test from "node:test";
import { budgetBlocks, reportQuery } from "./data-reports.ts";
import { blankField } from "./doc.ts";
import { appliedAcreRate, seasonScopeFigures } from "./nutrient-ledger.ts";
import { appliedElemental, buildApplicationRecords, formatPlanShown, nutrientEffect, scopeSummary, seasonTable } from "./season-plan.ts";
import { wentToShares } from "./send-record.ts";
import { freshVarietal } from "./season.ts";
import type { FieldDoc } from "./types.ts";

function field(acres: number): FieldDoc {
  const doc = blankField({
    id: "f", name: "Block", rows: 2, vinesPerRow: 2, vineFt: 6, rowFt: 10, headlandFt: 0,
    lat: 33.4, lon: -112, weatherZip: "85001", now: "2026-06-01T12:00:00.000Z",
  });
  doc.acresOverride = acres;
  return doc;
}

test("whole-field send writes one log per varietal at the same lb/ac", () => {
  const doc = field(0.475);
  doc.states = ["live", "live", "live", "live"];
  doc.varietalIds = ["cab", "cab", "mer", "mer"];
  doc.varietals = [
    freshVarietal({ id: "cab", name: "QA Cab", color: "#7a1f2b", use: "wine" }),
    freshVarietal({ id: "mer", name: "QA Merlot", color: "#5a2a44", use: "wine" }),
  ];
  const effect = nutrientEffect({
    form: "dry", unit: "lb", amount: 2.5, density: null, analysis: { N: 12 }, pkBasis: "elemental", route: "soil",
  });
  assert.equal(effect.nutrients.N, 0.3);
  const built = buildApplicationRecords({
    eventId: "evt-whole",
    doc,
    route: "soil",
    date: "2026-05-01",
    varietalIds: [],
    lines: [{ id: "l", productId: "mix", product: "QA Mix 12-4-8", nutrients: effect.nutrients, containers: 1, quantity: 2.5, reiHours: 0, phiDays: 0 }],
  });
  assert.equal(built.ok, true);
  if (!built.ok) return;
  assert.equal(built.fertilizers.length, 2);
  const rate = 0.3 / 0.475;
  assert.equal(built.fertilizers[0]?.lbNPerAcre, built.fertilizers[1]?.lbNPerAcre);
  assert.equal(built.fertilizers[0]?.lbNPerAcre, Math.round(rate * 100) / 100);
  assert.deepEqual(built.fertilizers.map((row) => row.varietalId).sort(), ["cab", "mer"]);
  const cab = built.fertilizers.find((row) => row.varietalId === "cab")!;
  const mer = built.fertilizers.find((row) => row.varietalId === "mer")!;
  const cabAcres = scopeSummary(doc, "cab").acres;
  const merAcres = scopeSummary(doc, "mer").acres;
  assert.ok(Math.abs((cab.nutrients?.N ?? 0) - 0.3 * cabAcres / 0.475) < 1e-9);
  assert.ok(Math.abs((mer.nutrients?.N ?? 0) + (cab.nutrients?.N ?? 0) - 0.3) < 1e-9);
  const saved = { ...doc, fertilizers: built.fertilizers };
  const shown = formatPlanShown(rate, "N");
  assert.equal(shown, "0.63");
  for (const id of ["field", "cab", "mer"] as const) {
    const got = appliedAcreRate(saved, "soil", id, "N", 2026).rate;
    assert.ok(got != null && Math.abs(got - rate) < 1e-6, `${id} apply ${got}`);
    const acres = scopeSummary(saved, id).acres;
    const lb = appliedElemental(saved, id, "N", 2026).lb;
    assert.ok(Math.abs(lb / acres - rate) < 1e-6, `${id} plan ${lb}`);
    const row = seasonTable(saved, id, 2026).find((item) => item.nutrient === "N")!;
    assert.equal(formatPlanShown(row.appliedLb / acres, "N"), shown);
    const figures = seasonScopeFigures(saved, "soil", id, 2026, row.plannedLb, row.plan.lbPerAc, "N");
    assert.equal(formatPlanShown(figures.applied, "N"), shown);
  }
  const blocks = budgetBlocks(reportQuery({ doc: saved, scopeId: "field", season: 2026, today: "2026-06-01" }));
  assert.deepEqual(blocks.map((block) => block.id), ["cab", "mer"]);
  for (const block of blocks) assert.equal(block.rows.find((row) => row.nutrient === "N")!.applied, shown);

  const bare = field(0.48);
  const one = buildApplicationRecords({
    eventId: "evt-bare",
    doc: bare,
    route: "soil",
    date: "2026-05-01",
    varietalIds: [],
    lines: [{ id: "l", productId: "mix", product: "QA Mix", nutrients: { N: 0.3 }, containers: 1, reiHours: 0, phiDays: 0 }],
  });
  assert.equal(one.ok, true);
  if (!one.ok) return;
  assert.equal(one.fertilizers.length, 1);
  assert.equal(one.fertilizers[0]?.varietalId, "");
  assert.ok(Math.abs((one.fertilizers[0]?.nutrients?.N ?? 0) - 0.3) < 1e-9);
});

test("whole-field send: unequal varietal acres get the same lb/ac", () => {
  const doc = blankField({
    id: "f", name: "Block", rows: 5, vinesPerRow: 19, vineFt: 6, rowFt: 10, headlandFt: 0,
    lat: 33.4, lon: -112, weatherZip: "85001", now: "2026-06-01T12:00:00.000Z",
  });
  doc.acresOverride = 0.475;
  doc.states = Array.from({ length: 95 }, () => "live" as const);
  doc.varietalIds = Array.from({ length: 95 }, (_, index) => (index < 8 ? "cab" : index < 32 ? "zin" : ""));
  doc.varietals = [
    freshVarietal({ id: "cab", name: "QA Cab", color: "#7a1f2b", use: "wine" }),
    freshVarietal({ id: "zin", name: "QA Zin", color: "#5a2a44", use: "wine" }),
  ];
  const cabAcres = scopeSummary(doc, "cab").acres;
  const zinAcres = scopeSummary(doc, "zin").acres;
  assert.ok(Math.abs(cabAcres - 0.04) < 1e-9, `cab ${cabAcres}`);
  assert.ok(Math.abs(zinAcres - 0.12) < 1e-9, `zin ${zinAcres}`);
  const effect = nutrientEffect({
    form: "dry", unit: "lb", amount: 2.5, density: null, analysis: { N: 12 }, pkBasis: "elemental", route: "soil",
  });
  assert.equal(effect.nutrients.N, 0.3);
  const built = buildApplicationRecords({
    eventId: "evt-uneven",
    doc,
    route: "soil",
    date: "2026-05-01",
    varietalIds: [],
    lines: [{ id: "l", productId: "mix", product: "QA Mix 12-4-8", nutrients: effect.nutrients, containers: 1, quantity: 2.5, reiHours: 0, phiDays: 0 }],
  });
  assert.equal(built.ok, true);
  if (!built.ok) return;
  assert.equal(built.fertilizers.length, 2);
  const total = cabAcres + zinAcres;
  const rate = 0.3 / total;
  const cab = built.fertilizers.find((row) => row.varietalId === "cab")!;
  const zin = built.fertilizers.find((row) => row.varietalId === "zin")!;
  assert.equal(cab.lbNPerAcre, zin.lbNPerAcre);
  assert.equal(cab.lbNPerAcre, Math.round(rate * 100) / 100);
  assert.ok(Math.abs((cab.nutrients?.N ?? 0) + (zin.nutrients?.N ?? 0) - 0.3) < 1e-9);
  assert.ok(Math.abs((cab.nutrients?.N ?? 0) / cabAcres - rate) < 1e-6);
  assert.ok(Math.abs((zin.nutrients?.N ?? 0) / zinAcres - rate) < 1e-6);
  const saved = { ...doc, fertilizers: built.fertilizers };
  const shown = formatPlanShown(rate, "N");
  assert.equal(shown, "1.9");
  for (const id of ["field", "cab", "zin"] as const) {
    const got = appliedAcreRate(saved, "soil", id, "N", 2026).rate;
    assert.ok(got != null && Math.abs(got - rate) < 1e-6, `${id} apply ${got}`);
    assert.equal(formatPlanShown(got, "N"), shown);
    const acres = scopeSummary(saved, id).acres;
    if (id !== "field") {
      const lb = appliedElemental(saved, id, "N", 2026).lb;
      assert.ok(Math.abs(lb / acres - rate) < 1e-6, `${id} plan ${lb}`);
      const row = seasonTable(saved, id, 2026).find((item) => item.nutrient === "N")!;
      assert.equal(formatPlanShown(row.appliedLb / acres, "N"), shown);
    }
    const row = seasonTable(saved, id === "field" ? "cab" : id, 2026).find((item) => item.nutrient === "N")!;
    const figures = seasonScopeFigures(saved, "soil", id, 2026, row.plannedLb, row.plan.lbPerAc, "N");
    assert.equal(formatPlanShown(figures.applied, "N"), shown, `${id} apply line`);
  }
  const blocks = budgetBlocks(reportQuery({ doc: saved, scopeId: "field", season: 2026, today: "2026-06-01" }));
  assert.deepEqual(blocks.map((block) => block.id), ["cab", "zin"]);
  for (const block of blocks) assert.equal(block.rows.find((row) => row.nutrient === "N")!.applied, shown);
  const went = wentToShares(saved, saved.fertilizers);
  const cabWent = went.shares.find((share) => share.name === "QA Cab")!;
  const zinWent = went.shares.find((share) => share.name === "QA Zin")!;
  assert.equal(cabWent.percent, 25);
  assert.equal(zinWent.percent, 75);
  assert.notEqual(cabWent.percent, zinWent.percent);
});
