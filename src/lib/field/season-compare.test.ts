import assert from "node:assert/strict";
import test from "node:test";
import { blankField } from "./doc.ts";
import { appliedRead } from "./nutrient-ledger.ts";
import { formatShownNumber } from "./season-plan.ts";
import { formatPlanLb } from "./season-plan.ts";
import { freshVarietal } from "./season.ts";
import { seasonCompare } from "./season-compare.ts";
import { timelineRows, timelineTotals } from "./timeline.ts";
import type { FieldDoc, LaborEntry } from "./types.ts";

function field(): FieldDoc {
  const doc = blankField({
    id: "f", name: "Block", rows: 1, vinesPerRow: 1, vineFt: 6, rowFt: 10, headlandFt: 0,
    lat: null, lon: null, weatherZip: null, now: "2026-11-09T18:00:00.000Z",
  });
  doc.acresOverride = 2;
  doc.varietals = [
    freshVarietal({ id: "cab", name: "Cabernet", color: "#6e7f99" }),
    freshVarietal({ id: "mer", name: "Merlot", color: "#8d6d78" }),
  ];
  return doc;
}

function labor(date: string, hours: number, varietalId = ""): LaborEntry {
  return { id: `labor-${date}-${varietalId || "field"}`, date, task: "Tucking", crew: 1, workers: "", hours, varietalId };
}

test("applied matches the ledger, and a season with no sends is a dash", () => {
  const doc = field();
  doc.fertilizers = [{
    id: "compost", date: "2026-05-01", product: "Compost", lbNPerAcre: 0, varietalId: "", note: "",
    nutrients: { N: 18.2, K: 4 },
  }];
  doc.sprays = [{
    id: "kelp", date: "2026-06-01", product: "Kelp", target: "", phiDays: 0, reiHours: 0, varietalId: "", note: "",
    nutrients: { K: 17.7 }, time: "06:00",
  }];
  const view = seasonCompare({ doc, scopeId: "field", season: 2026, other: 2025 });
  const soilN = view.soil.find((row) => row.nutrient === "N")!;
  const foliarK = view.foliar.find((row) => row.nutrient === "K")!;
  assert.equal(soilN.left.text, formatPlanLb(appliedRead(doc, "soil", "field", "N", 2026).amount));
  assert.equal(soilN.left.text, "18.2");
  assert.equal(soilN.right.text, "—");
  assert.equal(soilN.change, "—");
  assert.equal(foliarK.left.text, formatShownNumber(appliedRead(doc, "foliar", "field", "K", 2026).amount));
  assert.equal(foliarK.right.text, "—");
  assert.equal(view.work.find((row) => row.label === "Sends")!.left, timelineTotals(timelineRows(doc, "field", 2026)).sends);
  assert.equal(view.work.find((row) => row.label === "Sends")!.right, "—");
  assert.equal(view.work.find((row) => row.label === "Sends")!.change, "—");
  assert.equal(view.brix, null);
  assert.equal(view.soil.some((row) => row.nutrient === "P"), false);
});

test("whole field equals varietals plus unassigned, including a stored share and an est. split", () => {
  const doc = field();
  doc.fertilizers = [{
    id: "split", date: "2026-05-01", product: "Compost", lbNPerAcre: 0, varietalId: "", note: "",
    nutrients: { N: 10 },
    allocations: [
      { varietalId: "cab", share: 0.5, nutrients: { N: 5 } },
      { varietalId: "mer", share: 0.3, nutrients: { N: 3 } },
      { varietalId: "", share: 0.2, nutrients: { N: 2 } },
    ],
  }, {
    id: "open", date: "2026-07-01", product: "Gypsum", lbNPerAcre: 0, varietalId: "", note: "",
    nutrients: { Ca: 8 },
  }];
  for (const nutrient of ["N", "Ca"] as const) {
    const fieldAmount = appliedRead(doc, "soil", "field", nutrient, 2026).amount;
    const parts = appliedRead(doc, "soil", "cab", nutrient, 2026).amount
      + appliedRead(doc, "soil", "mer", nutrient, 2026).amount
      + appliedRead(doc, "soil", "", nutrient, 2026).amount;
    assert.equal(Math.round(parts * 1000) / 1000, Math.round(fieldAmount * 1000) / 1000, nutrient);
  }
  const view = seasonCompare({ doc, scopeId: "cab", season: 2026, other: 2025 });
  assert.equal(view.soil.find((row) => row.nutrient === "N")!.left.text, formatPlanLb(appliedRead(doc, "soil", "cab", "N", 2026).amount));
  assert.equal(view.soil.find((row) => row.nutrient === "N")!.left.amount, 5);
});

test("change is this minus the other season, and a zero nutrient stays visible beside a value", () => {
  const doc = field();
  doc.fertilizers = [
    { id: "now", date: "2026-05-01", product: "Compost", lbNPerAcre: 0, varietalId: "cab", note: "", nutrients: { N: 12, P: 0 } },
    { id: "then", date: "2025-05-01", product: "Compost", lbNPerAcre: 0, varietalId: "cab", note: "", nutrients: { N: 21, P: 4.5 } },
  ];
  doc.labor = [labor("2026-06-01", 10, "cab"), labor("2025-06-01", 32, "cab")];
  const view = seasonCompare({ doc, labor: doc.labor, scopeId: "cab", season: 2026, other: 2025 });
  const n = view.soil.find((row) => row.nutrient === "N")!;
  const p = view.soil.find((row) => row.nutrient === "P")!;
  assert.equal(n.left.text, "12");
  assert.equal(n.right.text, "21");
  assert.equal(n.change, "-9");
  assert.equal(p.left.text, "0");
  assert.equal(p.right.text, "4.5");
  assert.equal(p.change, "-4.5");
  const hours = view.work.find((row) => row.label === "Labor")!;
  assert.equal(hours.left, "10 h");
  assert.equal(hours.right, "32 h");
  assert.equal(hours.change, "-22 h");
  const sends = view.work.find((row) => row.label === "Sends")!;
  assert.equal(sends.left, "1");
  assert.equal(sends.right, "1");
  assert.equal(sends.change, "0");
});

test("work and yield use the timeline and harvest records, and a whole-field pick is not added twice", () => {
  const doc = field();
  doc.harvests = [
    { id: "block", date: "2026-09-01", varietalId: "", tons: 5, plantedAcres: 2, plantedVines: 1 },
    { id: "cab", date: "2026-09-02", varietalId: "cab", tons: 9, plantedAcres: 1, plantedVines: 1 },
    { id: "cab-old", date: "2025-09-02", varietalId: "cab", tons: 2, plantedAcres: 1, plantedVines: 1 },
    { id: "mer-old", date: "2025-09-03", varietalId: "mer", tons: 1.5, plantedAcres: 1, plantedVines: 1 },
  ];
  const view = seasonCompare({ doc, scopeId: "field", season: 2026, other: 2025 });
  assert.equal(view.yield.left, "9 t");
  assert.equal(view.yield.right, "3.5 t");
  assert.equal(view.yield.change, "+5.5 t");
  const cab = view.yield.parts.find((part) => part.id === "cab")!;
  assert.equal(cab.left, "9");
  assert.equal(cab.right, "2");
  assert.equal(cab.change, "+7");
  const one = seasonCompare({ doc, scopeId: "cab", season: 2026, other: 2025 });
  assert.equal(one.yield.left, "9 t");
  assert.equal(one.yield.parts.length, 0);
  const rows = timelineRows(doc, "field", 2026);
  assert.equal(view.work.find((row) => row.label === "Water")!.left, timelineTotals(rows).gallons);
  assert.equal(view.work.find((row) => row.label === "Sends")!.left, timelineTotals(rows).sends);
});

test("brix at pick, avg shows only when a harvest stored brix", () => {
  const doc = field();
  assert.equal(seasonCompare({ doc, scopeId: "field", season: 2026, other: 2025 }).brix, null);
  doc.harvests = [
    { id: "cab", date: "2026-10-08", varietalId: "cab", tons: 2.1, plantedAcres: 1, plantedVines: 1, brixTenths: 246 },
    { id: "mer", date: "2026-10-14", varietalId: "mer", tons: 1.6, plantedAcres: 1, plantedVines: 1, brixTenths: 252 },
    { id: "old", date: "2025-10-01", varietalId: "cab", tons: 1, plantedAcres: 1, plantedVines: 1 },
  ];
  const view = seasonCompare({ doc, scopeId: "field", season: 2026, other: 2025 });
  assert.equal(view.brix?.label, "Brix at pick, avg");
  assert.equal(view.brix?.left, "24.9");
  assert.equal(view.brix?.right, "—");
  assert.equal(view.brix?.change, "—");
  const one = seasonCompare({ doc, scopeId: "cab", season: 2026, other: 2025 });
  assert.equal(one.brix?.left, "24.6");
  assert.equal(one.brix?.right, "—");
});
