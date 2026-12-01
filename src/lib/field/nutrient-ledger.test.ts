import assert from "node:assert/strict";
import test from "node:test";
import { blankField } from "./doc.ts";
import { appliedRead, appliedReadScope, drawsForBottle, formatLedgerAmount, formatMass, seasonAcreLines } from "./nutrient-ledger.ts";
import { seasonTable } from "./season-plan.ts";
import type { FieldDoc } from "./types.ts";

function block(acres: number): FieldDoc {
  const doc = blankField({
    id: "t", name: "Test", rows: 1, vinesPerRow: 1, vineFt: 5, rowFt: 6, headlandFt: 0,
    lat: 33.4, lon: -112, elevationFt: 1000, weatherZip: "85001", timezone: "America/Phoenix", property: "", now: "2026-11-08T12:00:00.000Z",
  });
  doc.acresOverride = acres;
  return doc;
}

test("today's audited field: plan N is 10 lb/ac, not the old 30 lb cap", () => {
  const doc = block(0.331);
  const rows = seasonTable(doc, "field", 2026);
  const n = rows.find((row) => row.nutrient === "N")!;
  assert.equal(Math.round((n.plannedLb ?? 0) * 100) / 100, 3.31);
  assert.equal(Math.round((n.uptakeLb ?? 0) * 100) / 100, 3.97);
  const line = seasonAcreLines(doc, "soil", "field", 2026).find((row) => row.nutrient === "N")!;
  assert.equal(formatMass(line.planned, "lb"), "10");
  assert.equal(line.plannedTotal, n.plannedLb);
  const p = seasonAcreLines(doc, "soil", "field", 2026).find((row) => row.nutrient === "P")!;
  assert.equal(formatMass(p.planned, "lb"), "—"); // QF-6: no guessed yield
});

test("a whole-field send counts once and is not copied onto a varietal", () => {
  const doc = block(1);
  doc.fertilizers = [{
    id: "compost", date: "2026-05-01", product: "Compost", lbNPerAcre: 10, varietalId: "", note: "",
    nutrients: { N: 10 },
  }];
  doc.sprays = [{
    id: "old", date: "2024-05-01", product: "Kelp", target: "", phiDays: 0, reiHours: 0, varietalId: "", note: "",
    nutrients: { K: 22.7 }, time: "06:00",
  }];
  const fieldN = appliedRead(doc, "soil", "field", "N", 2026);
  const varietalN = appliedRead(doc, "soil", "cab", "N", 2026);
  assert.equal(fieldN.amount, 10);
  assert.equal(fieldN.unknown, false);
  assert.equal(varietalN.amount, 0);
  assert.equal(varietalN.unknown, false);
  const prior = appliedRead(doc, "foliar", "field", "K", 2026);
  assert.equal(prior.amount, 0);
  assert.equal(prior.unknown, false);
});

test("stored shares are summed once per record id, and 0.05 does not display as 0.1", () => {
  const doc = block(1);
  doc.fertilizers = [
    {
      id: "a", date: "2026-05-01", product: "Urea", lbNPerAcre: 0, varietalId: "", note: "",
      nutrients: { N: 0.05 },
      allocations: [{ varietalId: "cab", share: 0.25 }, { varietalId: "mer", share: 0.75 }],
    },
    {
      id: "a", date: "2026-05-01", product: "Urea", lbNPerAcre: 0, varietalId: "", note: "",
      nutrients: { N: 99 },
    },
  ];
  const field = appliedRead(doc, "soil", "field", "N", 2026);
  const cab = appliedReadScope(doc, "soil", ["cab"], "N", 2026);
  assert.equal(field.amount, 0.05);
  assert.equal(cab.amount, 0.0125);
  assert.equal(cab.unknown, false);
  assert.equal(formatLedgerAmount(0.05), "0.05");
  assert.notEqual(formatLedgerAmount(0.05), "0.1");
  assert.equal(formatLedgerAmount(22.7), "22.7");
  assert.equal(formatMass(0.004, "g"), "0.004");
  assert.notEqual(formatMass(0.004, "g"), "0.0");
});

test("a gypsum row does not erase compost nitrogen, and compost does not erase a stored calcium share", () => {
  const doc = block(1);
  doc.fertilizers = [
    {
      id: "compost", date: "2026-05-01", product: "Compost", lbNPerAcre: 10, varietalId: "", note: "",
      nutrients: { N: 18.2 },
    },
    {
      id: "gyp-cab", date: "2026-06-01", product: "Gypsum", lbNPerAcre: 0, varietalId: "cab", note: "",
      nutrients: { Ca: 0.014, S: 0.011 },
      allocations: [{ varietalId: "cab", share: 1 }],
    },
  ];
  const fieldN = appliedRead(doc, "soil", "field", "N", 2026);
  assert.equal(fieldN.amount, 18.2);
  assert.equal(fieldN.unknown, false);
  const cabN = appliedRead(doc, "soil", "cab", "N", 2026);
  assert.equal(cabN.amount, 0);
  assert.equal(cabN.unknown, false);
  const cabCa = appliedRead(doc, "soil", "cab", "Ca", 2026);
  assert.equal(cabCa.amount, 0.014);
  assert.equal(cabCa.unknown, false);
  const otherCa = appliedRead(doc, "soil", "mer", "Ca", 2026);
  assert.equal(otherCa.amount, 0);
  assert.equal(otherCa.unknown, false);
});

test("bottle draws come from the application records", () => {
  const doc = block(1);
  doc.name = "Block";
  doc.sprays = [{
    id: "k", date: "2026-11-07", product: "Kelp extract", target: "Spray", phiDays: 0, reiHours: 0, varietalId: "", note: "Sample",
    nutrients: { K: 22.7 }, bottleId: "kelp", containers: 0.18, time: "06:00",
  }];
  const draws = drawsForBottle([doc], "kelp");
  assert.equal(draws.length, 1);
  assert.equal(draws[0]?.title, "Kelp extract");
  assert.match(draws[0]?.delta ?? "", /0\.18/);
  assert.equal(drawsForBottle([doc], "other").length, 0);
});
