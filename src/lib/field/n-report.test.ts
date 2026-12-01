import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { fieldFromCsv, fieldFromJson, fieldToCsv, fieldToJson } from "./csv.ts";
import { CDFA_REMOVAL_LB_PER_TON, FRUIT_N_LB_PER_SHORT_TON } from "./crop-pack.ts";
import { blankField, normalizeDoc } from "./doc.ts";
import { appliedRead } from "./nutrient-ledger.ts";
import { nReport, nReportPrint } from "./n-report.ts";
import { applyOp } from "./ops.ts";
import { reportHtml } from "./report.ts";
import { freshVarietal } from "./season.ts";
import { formatPlanLb } from "./season-plan.ts";
import type { FieldDoc } from "./types.ts";
import { convertMass } from "../units.ts";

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

test("applied N is Plan soil plus foliar converted, and varietals plus unassigned add up", () => {
  const doc = field();
  doc.fertilizers = [{
    id: "compost", date: "2026-05-01", product: "Compost", lbNPerAcre: 0, varietalId: "", note: "",
    nutrients: { N: 10 },
    allocations: [
      { varietalId: "cab", share: 0.5, nutrients: { N: 5 } },
      { varietalId: "mer", share: 0.3, nutrients: { N: 3 } },
      { varietalId: "", share: 0.2, nutrients: { N: 2 } },
    ],
  }, {
    id: "urea", date: "2026-06-01", product: "Urea", lbNPerAcre: 0, varietalId: "", note: "",
    nutrients: { N: 4 },
    allocations: [
      { varietalId: "cab", share: 0.5, nutrients: { N: 2 } },
      { varietalId: "mer", share: 0.5, nutrients: { N: 2 } },
    ],
  }];
  doc.sprays = [{
    id: "fish", date: "2026-06-02", product: "Fish", target: "", phiDays: 0, reiHours: 0, varietalId: "", note: "",
    nutrients: { N: 453.59237 }, time: "07:10",
  }];
  const before = JSON.stringify(doc.fertilizers);
  const beforeSprays = JSON.stringify(doc.sprays);
  const soil = appliedRead(doc, "soil", "field", "N", 2026).amount;
  const foliar = convertMass(appliedRead(doc, "foliar", "field", "N", 2026).amount, "g", "lb");
  const view = nReport({ doc, scopeId: "field", season: 2026 });
  assert.equal(view.appliedLb, soil + foliar);
  assert.equal(view.appliedText, formatPlanLb(soil + foliar));
  const parts = view.rows.reduce((sum, row) => sum + row.appliedLb, 0);
  assert.ok(Math.abs(parts - (soil + foliar)) < 1e-9);
  assert.equal(view.sources.find((row) => row.name === "Compost")!.lb, 10);
  assert.equal(view.sources.find((row) => row.name === "Urea")!.lb, 4);
  assert.equal(view.sources.find((row) => row.kind === "foliar")!.lb, foliar);
  assert.equal(view.sources.some((row) => row.kind === "product" && row.name === "Foliar"), false);
  assert.equal(JSON.stringify(doc.fertilizers), before);
  assert.equal(JSON.stringify(doc.sprays), beforeSprays);
});

test("2 tons at the crop default removes 5.6, an override recalculates, and no harvest omits NET", () => {
  const doc = field();
  doc.fertilizers = [{
    id: "compost", date: "2026-05-01", product: "Compost", lbNPerAcre: 0, varietalId: "cab", note: "",
    nutrients: { N: 10 },
  }];
  doc.harvests = [{ id: "h", date: "2026-09-10", varietalId: "cab", tons: 2, plantedAcres: 1, plantedVines: 1, note: "" }];
  const view = nReport({ doc, scopeId: "cab", season: 2026 });
  assert.equal(view.factor, FRUIT_N_LB_PER_SHORT_TON.value);
  assert.equal(view.factor, 2.8);
  assert.equal(view.override, false);
  assert.equal(view.removedText, "5.6");
  assert.equal(view.tonsText, "2 t");
  assert.equal(view.netText, formatPlanLb(10 - 5.6).startsWith("-") ? formatPlanLb(10 - 5.6) : `+${formatPlanLb(10 - 5.6)}`);
  assert.equal(view.netLb, 10 - 5.6);
  const overridden = nReport({ doc: { ...doc, fruitNLbPerTon: 3 }, scopeId: "cab", season: 2026 });
  assert.equal(overridden.override, true);
  assert.equal(overridden.removedText, "6");
  assert.equal(overridden.netLb, 4);
  const empty = nReport({ doc, scopeId: "mer", season: 2026 });
  assert.equal(empty.harvest, false);
  assert.equal(empty.removedText, "No harvest yet");
  assert.equal(empty.removedLb, null);
  assert.equal(empty.netLb, null);
  assert.equal(empty.netText, "");
  const cabRow = view.rows.find((row) => row.id === "cab")!;
  const merRow = view.rows.find((row) => row.id === "mer")!;
  assert.equal(cabRow.removedText, "5.6");
  assert.equal(merRow.removedText, "No harvest yet");
  assert.equal(merRow.netText, "");
});

test("whole field sums varietal picks and does not add a block record on top", () => {
  const doc = field();
  doc.harvests = [
    { id: "a", date: "2026-09-01", varietalId: "cab", tons: 1.2, plantedAcres: 1, plantedVines: 1 },
    { id: "b", date: "2026-09-02", varietalId: "mer", tons: 0.8, plantedAcres: 1, plantedVines: 1 },
    { id: "block", date: "2026-09-03", varietalId: "", tons: 9, plantedAcres: 2, plantedVines: 2 },
  ];
  const view = nReport({ doc, scopeId: "field", season: 2026 });
  assert.equal(view.tonsText, "2 t");
  assert.ok(Math.abs((view.tons ?? 0) - 2) < 1e-9);
  assert.equal(view.removedText, "5.6");
  const blockOnly = nReport({
    doc: { ...doc, harvests: [{ id: "block", date: "2026-09-03", varietalId: "", tons: 2, plantedAcres: 2, plantedVines: 2 }] },
    scopeId: "field",
    season: 2026,
  });
  assert.equal(blockOnly.removedText, "5.6");
  assert.equal(blockOnly.rows.every((row) => row.removedText === "No harvest yet"), true);
});

test("no water test is excluded, a credited test is added, and a legacy split is marked est.", () => {
  const doc = field();
  doc.fertilizers = [{
    id: "open", date: "2026-05-01", product: "Compost", lbNPerAcre: 0, varietalId: "", note: "",
    nutrients: { N: 8 },
  }];
  const missing = nReport({ doc, scopeId: "field", season: 2026 });
  const water = missing.sources.find((row) => row.kind === "irrigation")!;
  assert.equal(water.text, "Needs water test");
  assert.equal(water.lb, null);
  assert.equal(missing.segments.some((row) => row.id === "irrigation"), false);
  assert.equal(missing.appliedLb, appliedRead(doc, "soil", "field", "N", 2026).amount);
  const credited = nReport({ doc, scopeId: "field", season: 2026, irrigationLb: 1.1 });
  assert.equal(credited.appliedLb, missing.appliedLb + 1.1);
  assert.equal(credited.sources.find((row) => row.kind === "irrigation")!.text, formatPlanLb(1.1));
  const cab = missing.rows.find((row) => row.id === "cab")!;
  assert.equal(cab.estimated, true);
  assert.match(cab.appliedText, /est\./);
  const stored = nReport({
    doc: {
      ...doc,
      fertilizers: [{
        id: "split", date: "2026-05-01", product: "Compost", lbNPerAcre: 0, varietalId: "", note: "",
        nutrients: { N: 8 },
        allocations: [
          { varietalId: "cab", share: 0.5, nutrients: { N: 4 } },
          { varietalId: "mer", share: 0.5, nutrients: { N: 4 } },
        ],
      }],
    },
    scopeId: "field",
    season: 2026,
  });
  assert.equal(stored.rows.find((row) => row.id === "cab")!.estimated, false);
});

test("the factor is stored, synced, and printed, and old docs stay blank", () => {
  const doc = field();
  const bare = normalizeDoc(JSON.parse(JSON.stringify(doc)) as FieldDoc);
  assert.equal(bare.fruitNLbPerTon, undefined);
  const junk = normalizeDoc({ ...doc, fruitNLbPerTon: "no" as never });
  assert.equal(junk.fruitNLbPerTon, undefined);
  const saved = applyOp(doc, { id: "n", fieldId: doc.id, type: "field.meta", baseVersion: 0, patch: { fruitNLbPerTon: 3.25 } });
  assert.equal(saved.ok, true);
  if (!saved.ok) return;
  assert.equal(saved.doc.fruitNLbPerTon, 3.25);
  assert.equal(JSON.stringify(saved.doc.fertilizers), JSON.stringify(doc.fertilizers));
  const cleared = applyOp(saved.doc, { id: "c", fieldId: doc.id, type: "field.meta", baseVersion: 1, patch: { fruitNLbPerTon: null } });
  assert.equal(cleared.ok, true);
  if (!cleared.ok) return;
  assert.equal(cleared.doc.fruitNLbPerTon, undefined);
  const refused = applyOp(doc, { id: "bad", fieldId: doc.id, type: "field.meta", baseVersion: 0, patch: { fruitNLbPerTon: 250 } });
  assert.equal(refused.ok, false);
  const csv = fieldFromCsv(fieldToCsv({ ...saved.doc, fruitNLbPerTon: 3.25 }), "imported", "2026-11-09T00:00:00.000Z");
  assert.equal(csv.ok, true);
  if (!csv.ok) return;
  assert.equal(csv.doc.fruitNLbPerTon, 3.25);
  const json = fieldFromJson(fieldToJson({ ...doc, fruitNLbPerTon: 2.5 }), "2026-11-09T00:00:00.000Z");
  assert.equal(json.ok, true);
  if (!json.ok) return;
  assert.equal(json.doc.fruitNLbPerTon, 2.5);
  const printed = nReport({ doc: saved.doc, scopeId: "field", season: 2026 });
  const html = reportHtml(nReportPrint(printed, doc.name));
  assert.match(html, /Nitrogen · Block · 2026/);
  assert.match(html, /field override/);
  assert.match(html, /Needs water test/);
  assert.match(html, /WSU, nutrient removal from irrigated vineyards, AJEV 2026/);
  assert.equal(html.includes("Add removal factor"), false);
  assert.equal(CDFA_REMOVAL_LB_PER_TON.N.value, 2.9);
});

test("the report does not invent a removal table or a water formula", () => {
  const src = readFileSync(new URL("./n-report.ts", import.meta.url), "utf8");
  for (const banned of ["2.9", "Add removal factor", "CDFA", "ppm", "categoryOf", "SOIL_CONFIG"]) {
    assert.equal(src.includes(banned), false, banned);
  }
  assert.equal(src.includes("FRUIT_N_LB_PER_SHORT_TON"), true);
  assert.equal(src.includes("appliedRead"), false);
  assert.equal(src.includes("convertMass"), true);
});
