import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { sprayPhiEnd } from "./agenda.ts";
import { fieldToCsv, fieldToJson, hoursToCsv } from "./csv.ts";
import { blankField } from "./doc.ts";
import {
  backupJson,
  exportFileName,
  exportRange,
  fieldCsv,
  laborCsv,
  laborHours,
  nutrientReport,
  reportSeason,
  seasonBounds,
  sprayCsv,
  sprayRecords,
  sprayReport,
} from "./export-sheet.ts";
import { appliedRead, formatLedgerAmount } from "./nutrient-ledger.ts";
import { formatShownNumber } from "./season-plan.ts";
import { freshVarietal } from "./season.ts";
import { formatDay } from "./units.ts";
import type { FieldDoc, Spray } from "./types.ts";

function field(): FieldDoc {
  const doc = blankField({
    id: "f", name: "Block", rows: 1, vinesPerRow: 2, vineFt: 6, rowFt: 10, headlandFt: 0,
    lat: null, lon: null, weatherZip: null, now: "2026-11-09T18:00:00.000Z",
  });
  doc.acresOverride = 2;
  doc.states = ["live", "live"];
  doc.varietalIds = ["cab", "mer"];
  doc.varietals = [
    freshVarietal({ id: "cab", name: "Cabernet", color: "#6e7f99" }),
    freshVarietal({ id: "mer", name: "Merlot", color: "#8d6d78" }),
  ];
  return doc;
}

function spray(partial: Partial<Spray> & Pick<Spray, "id" | "date" | "product">): Spray {
  return {
    time: "",
    target: "",
    phiDays: 0,
    reiHours: 0,
    varietalId: "",
    note: "",
    ...partial,
  };
}

test("season bounds follow seasonOf, and last 30 days ends today", () => {
  assert.deepEqual(seasonBounds(2026, 33), { start: "2026-01-01", end: "2026-12-31" });
  assert.deepEqual(seasonBounds(2026, -33), { start: "2026-07-01", end: "2027-06-30" });
  const range = exportRange({ preset: "days", today: "2026-11-09", lat: 33 });
  assert.deepEqual(range, { start: "2026-10-11", end: "2026-11-09" });
  assert.equal(reportSeason("season", "2026-11-09", 33, range), 2026);
  assert.equal(reportSeason("last", "2026-11-09", 33, range), 2025);
  assert.equal(exportFileName("Block 1", "spray", range, "csv"), "block-1-spray-2026-10-11-2026-11-09.csv");
});

test("full backup and the field CSV are the existing files", () => {
  const doc = field();
  assert.equal(backupJson(doc), fieldToJson(doc));
  assert.equal(fieldCsv(doc), fieldToCsv(doc));
});

test("labor CSV for a season equals hoursToCsv for that range", () => {
  const doc = field();
  doc.labor = [
    { id: "a", date: "2026-05-02", task: "Suckering", crew: 2, workers: "Ada", hours: 6, varietalId: "cab" },
    { id: "b", date: "2026-06-02", task: "Mow", crew: 1, workers: "", hours: 3, varietalId: "" },
    { id: "c", date: "2025-08-01", task: "Old", crew: 1, workers: "", hours: 9 },
    { id: "d", date: "2026-07-01", task: "Gone", crew: 1, workers: "", hours: 4, deletedAt: "2026-07-02" },
  ];
  const range = exportRange({ preset: "season", today: "2026-11-09", lat: null });
  assert.equal(laborCsv(doc, "field", range), hoursToCsv(doc, range));
  assert.equal(laborHours(doc, "field", range), 9);
  assert.equal(laborHours(doc, "cab", range), 6);
  const cab = laborCsv(doc, "cab", range);
  assert.match(cab, /Suckering/);
  assert.equal(cab.includes("Mow"), false);
  assert.equal(cab.includes("Old"), false);
  assert.equal(cab.includes("Gone"), false);
});

test("spray CSV lists foliar sends and leaves old record cells empty", () => {
  const doc = field();
  doc.fertilizers = [{
    id: "soil", date: "2026-05-01", product: "Compost", lbNPerAcre: 0, varietalId: "", note: "",
    nutrients: { N: 4 },
  }];
  doc.sprays = [
    spray({ id: "old", date: "2026-05-01", product: "Sulfur" }),
    spray({
      id: "new", date: "2026-06-02", product: "Kelp", time: "07:10", varietalId: "cab",
      phiDays: 7, reiHours: 12, reiPhiFromStock: true, epa: "12345-1", method: "Foliar",
      applicator: "Ada", applicatorLicense: "AZ-1", windMph: 4, windDir: "N", tempF: 70,
      rate: "2 lb/ac", note: "· 2 lb total",
    }),
  ];
  const before = JSON.stringify(doc.sprays);
  const range = { start: "2026-01-01", end: "2026-12-31" };
  const rows = sprayRecords(doc, "field", range);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].products, "Sulfur");
  for (const key of ["epa", "rate", "quantity", "method", "wind", "dir", "temp", "rei", "phi", "reiUntil", "phiClears", "applicator", "license", "note", "time"] as const) {
    assert.equal(rows[0][key], "", key);
  }
  const fresh = rows[1];
  assert.equal(fresh.products, "Kelp");
  assert.equal(fresh.epa, "12345-1");
  assert.equal(fresh.rate, "2 lb/ac");
  assert.equal(fresh.quantity, "2 lb");
  assert.equal(fresh.rei, "12");
  assert.equal(fresh.phi, "7");
  assert.equal(fresh.reiUntil, "7:10 pm");
  assert.equal(fresh.phiClears, formatDay(sprayPhiEnd({ date: "2026-06-02", phiDays: 7 })));
  assert.equal(fresh.wind, "4");
  assert.equal(fresh.dir, "N");
  assert.equal(fresh.temp, "70");
  assert.equal(fresh.applicator, "Ada");
  assert.equal(fresh.license, "AZ-1");
  const csv = sprayCsv(doc, "field", range);
  assert.match(csv.split("\n")[0], /^Date,Start–end time,Field,Scope,Acres,Products,EPA reg no\.,Rate,Quantity,Method,Wind,Direction,Temp,REI h,PHI d,REI until,PHI clears,Applicator,License,Note$/);
  assert.equal(csv.includes("Compost"), false);
  const pdf = sprayReport(doc, "cab", range);
  const old = pdf.sections[0].lines.find((line) => line.label === "REI h");
  assert.equal(old?.value, "—");
  assert.equal(sprayRecords(doc, "mer", range).some((row) => row.products === "Kelp"), false);
  assert.equal(JSON.stringify(doc.sprays), before);
});

test("the nutrient PDF table is the shared ledger, soil pounds and foliar grams", () => {
  const doc = field();
  doc.fertilizers = [{
    id: "soil", date: "2026-05-01", product: "Compost", lbNPerAcre: 0, varietalId: "", note: "",
    nutrients: { N: 4, K: 1 },
  }];
  doc.sprays = [spray({ id: "fish", date: "2026-06-02", product: "Fish", nutrients: { N: 10 } })];
  const report = nutrientReport(doc, "field", 2026);
  const table = report.sections.find((section) => section.title === "Nutrients");
  assert.ok(table);
  const line = table.lines.find((row) => row.label === "N");
  const soil = formatLedgerAmount(appliedRead(doc, "soil", "field", "N", 2026).amount);
  const foliar = formatShownNumber(appliedRead(doc, "foliar", "field", "N", 2026).amount);
  assert.equal(line?.value, `${soil} lb · ${foliar} g foliar`);
  assert.match(report.title, /Nitrogen/);
});

test("Data and the labor book no longer carry the old export buttons", () => {
  const data = readFileSync(new URL("../../components/field/data-landing.tsx", import.meta.url), "utf8");
  const book = readFileSync(new URL("../../components/field/book-pages.tsx", import.meta.url), "utf8");
  const labor = readFileSync(new URL("../../components/field/labor-panel.tsx", import.meta.url), "utf8");
  const menu = readFileSync(new URL("../../components/field/focus.tsx", import.meta.url), "utf8");
  assert.equal(data.includes("Export CSV"), false);
  assert.equal(data.includes("Backup JSON"), false);
  assert.match(data, /aria-label="Export"/);
  assert.equal(book.includes(">Export CSV<"), false);
  assert.equal(book.includes("↓ Export CSV"), false);
  assert.equal(labor.includes("Export hours CSV"), false);
  assert.equal(labor.includes("hoursToCsv"), false);
  assert.match(menu, /onOpenExport\?\.\("field"\)/);
});
