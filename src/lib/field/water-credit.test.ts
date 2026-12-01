import assert from "node:assert/strict";
import test from "node:test";
import { fieldFromCsv, fieldFromJson, fieldToCsv, fieldToJson } from "./csv.ts";
import { blankField, normalizeDoc } from "./doc.ts";
import { nReport } from "./n-report.ts";
import { applyOp } from "./ops.ts";
import { freshVarietal } from "./season.ts";
import { formatPlanLb } from "./season-plan.ts";
import type { FieldDoc, WaterRun, WaterTest } from "./types.ts";
import {
  GAL_PER_ACRE_INCH,
  NO3_TO_NO3N,
  WATER_N_FORMULA,
  irrigationCredit,
  irrigationLbN,
  scopeRunGallons,
  toNo3nPpm,
} from "./water-credit.ts";

function field(): FieldDoc {
  const doc = blankField({
    id: "f", name: "Block", rows: 1, vinesPerRow: 2, vineFt: 6, rowFt: 10, headlandFt: 0,
    lat: null, lon: null, weatherZip: null, now: "2026-11-09T18:00:00.000Z",
  });
  doc.acresOverride = 1;
  doc.states = ["live", "live"];
  doc.varietalIds = ["cab", "mer"];
  doc.varietals = [
    freshVarietal({ id: "cab", name: "Cabernet", color: "#6e7f99" }),
    freshVarietal({ id: "mer", name: "Merlot", color: "#8d6d78" }),
  ];
  const gallons = 12 * GAL_PER_ACRE_INCH;
  doc.valves = [{
    id: "v", name: "Set A", color: "#3BB2CD", notes: "", deletedAt: null,
    settings: [{ emitters: 1, gph: gallons / 2, from: "2026-01-01" }],
  }];
  doc.valveIds = ["v", "v"];
  doc.runs = [{ id: "r", valveId: "v", date: "2026-06-01", time: "06:00", minutes: 60, status: "ran", note: "" }];
  return doc;
}

function testOf(partial: Partial<WaterTest> & Pick<WaterTest, "id" | "nitratePpm">): WaterTest {
  return {
    date: "2026-05-01",
    sourceType: "well",
    sourceName: "Well 4",
    nitrateUnits: "NO3-N",
    ...partial,
  };
}

test("10 ppm NO3-N and 12 acre-inches on 1 acre is 27.24 lb N", () => {
  assert.equal(GAL_PER_ACRE_INCH, 27154);
  assert.ok(Math.abs(irrigationLbN(10, 12) - 27.24) < 1e-9);
  const doc = field();
  assert.ok(Math.abs(scopeRunGallons(doc, "field", 2026).gallons - 12 * GAL_PER_ACRE_INCH) < 1e-6);
  doc.waterTests = [testOf({ id: "t", nitratePpm: 10 })];
  const credit = irrigationCredit(doc, "field", 2026, 1);
  assert.equal(credit.status, "credit");
  assert.ok(Math.abs((credit.lb ?? 0) - 27.24) < 1e-6);
  assert.equal(credit.perAcreText, "27.24");
  assert.match(credit.detail, /Well 4 · NO3-N/);
  const same = testOf({ id: "n", nitratePpm: 44.2, nitrateUnits: "NO3" });
  assert.ok(Math.abs(toNo3nPpm(44.2, "NO3") - 44.2 * NO3_TO_NO3N) < 1e-12);
  const converted = irrigationCredit({ ...doc, waterTests: [same] }, "field", 2026, 1);
  assert.ok(Math.abs((converted.lb ?? 0) - 27.24) < 0.05);
  assert.match(converted.detail, /NO3/);
  assert.match(WATER_N_FORMULA, /0\.227/);
});

test("no test keeps Needs water test, and a test with no volume needs water volume", () => {
  const doc = field();
  const dry = irrigationCredit(doc, "field", 2026, 1);
  assert.equal(dry.status, "needs-test");
  assert.equal(dry.lb, null);
  const view = nReport({ doc, scopeId: "field", season: 2026 });
  assert.equal(view.sources.find((row) => row.kind === "irrigation")!.text, "Needs water test");
  assert.equal(view.appliedLb, 0);
  doc.waterTests = [testOf({ id: "t", nitratePpm: 10 })];
  doc.runs = [];
  const waiting = irrigationCredit(doc, "field", 2026, 1);
  assert.equal(waiting.status, "needs-volume");
  assert.equal(waiting.lb, null);
  assert.match(waiting.detail, /Well 4/);
  const report = nReport({ doc, scopeId: "field", season: 2026 });
  assert.equal(report.sources.find((row) => row.kind === "irrigation")!.text, "Needs water volume");
  assert.equal(report.appliedLb, 0);
});

test("fertilizer N stays out of the irrigation line, and suitability does not change the credit", () => {
  const doc = field();
  doc.fertilizers = [{
    id: "urea", date: "2026-06-02", product: "Fertigation", lbNPerAcre: 0, varietalId: "", note: "",
    nutrients: { N: 8 },
  }];
  doc.waterTests = [testOf({ id: "t", nitratePpm: 10, ph: 8.2, sar: 3, boronPpm: 0.4, note: "lab" })];
  const credit = irrigationCredit(doc, "field", 2026, 1);
  const plain = irrigationCredit({ ...doc, waterTests: [testOf({ id: "t", nitratePpm: 10 })] }, "field", 2026, 1);
  assert.ok(Math.abs((credit.lb ?? 0) - (plain.lb ?? 0)) < 1e-9);
  const view = nReport({ doc, scopeId: "field", season: 2026 });
  const water = view.sources.find((row) => row.kind === "irrigation")!;
  const product = view.sources.find((row) => row.kind === "product")!;
  assert.ok(Math.abs((water.lb ?? 0) - 27.24) < 1e-6);
  assert.equal(product.lb, 8);
  assert.ok(Math.abs(view.appliedLb - (8 + (water.lb ?? 0))) < 1e-9);
  assert.equal(view.factor, 2.8);
  doc.harvests = [{ id: "h", date: "2026-09-10", varietalId: "cab", tons: 2, plantedAcres: 1, plantedVines: 1 }];
  const net = nReport({ doc, scopeId: "field", season: 2026 });
  assert.equal(net.removedLb, 5.6);
  assert.ok(Math.abs((net.netLb ?? 0) - (net.appliedLb - 5.6)) < 1e-9);
  const parts = net.rows.reduce((sum, row) => sum + row.appliedLb, 0);
  assert.ok(Math.abs(parts - net.appliedLb) < 1e-6);
});

test("a named source uses its own tests, a loose run averages, and a picked test wins", () => {
  const doc = field();
  const run = doc.runs[0]!;
  doc.runs = [{ ...run, source: "Well 4" }];
  doc.waterTests = [
    testOf({ id: "w", nitratePpm: 10, sourceName: "Well 4" }),
    testOf({ id: "c", nitratePpm: 40, sourceName: "City", sourceType: "city" }),
  ];
  const matched = irrigationCredit(doc, "field", 2026, 1);
  assert.ok(Math.abs((matched.lb ?? 0) - 27.24) < 1e-6);
  doc.runs = [{ ...run }];
  const averaged = irrigationCredit(doc, "field", 2026, 1);
  assert.ok(Math.abs((averaged.lb ?? 0) - irrigationLbN(25, 12)) < 1e-6);
  assert.match(averaged.detail, /avg/);
  doc.waterTests = [
    testOf({ id: "a", nitratePpm: 10, picked: true }),
    testOf({ id: "b", nitratePpm: 30, date: "2026-07-01" }),
  ];
  const picked = irrigationCredit(doc, "field", 2026, 1);
  assert.ok(Math.abs((picked.lb ?? 0) - 27.24) < 1e-6);
});

test("water tests normalize, sync, and round-trip, and older docs stay without them", () => {
  const doc = field();
  const bare = normalizeDoc(JSON.parse(JSON.stringify({ ...doc, waterTests: undefined })) as FieldDoc);
  assert.equal(bare.waterTests, undefined);
  const junk = normalizeDoc({ ...doc, waterTests: [{ id: "bad" }] as never });
  assert.equal(junk.waterTests, undefined);
  const kept = normalizeDoc({
    ...doc,
    waterTests: [{ ...testOf({ id: "t", nitratePpm: 10, ph: 7.4, ecDsM: 1.1 }), nitrateUnits: undefined }],
  } as unknown as FieldDoc);
  assert.equal(kept.waterTests?.[0]?.ph, 7.4);
  assert.equal(kept.waterTests?.[0]?.ecDsM, 1.1);
  assert.equal(kept.waterTests?.[0]?.nitrateUnits, "NO3-N");
  const saved = applyOp(doc, {
    id: "w", fieldId: doc.id, type: "waterTest.upsert", baseVersion: 0,
    test: testOf({ id: "t", nitratePpm: 10, ph: 7.4, note: "spring" }),
  });
  assert.equal(saved.ok, true);
  if (!saved.ok) return;
  assert.equal(saved.doc.waterTests?.[0]?.note, "spring");
  const refused = applyOp(doc, {
    id: "bad", fieldId: doc.id, type: "waterTest.upsert", baseVersion: 0,
    test: testOf({ id: "t", nitratePpm: -1 }),
  });
  assert.equal(refused.ok, false);
  const csv = fieldFromCsv(fieldToCsv(saved.doc), "imported", "2026-11-09T00:00:00.000Z");
  assert.equal(csv.ok, true);
  if (!csv.ok) return;
  assert.equal(csv.doc.waterTests?.[0]?.ph, 7.4);
  assert.equal(csv.doc.waterTests?.[0]?.nitratePpm, 10);
  const json = fieldFromJson(fieldToJson(saved.doc), "2026-11-09T00:00:00.000Z");
  assert.equal(json.ok, true);
  if (!json.ok) return;
  assert.equal(json.doc.waterTests?.[0]?.sourceName, "Well 4");
  const sourced = normalizeDoc({ ...doc, runs: [{ ...(doc.runs[0] as WaterRun), source: "Well 4" }] });
  assert.equal(sourced.runs[0]?.source, "Well 4");
  const legacy = normalizeDoc({ ...doc, runs: [doc.runs[0] as WaterRun] });
  assert.equal("source" in legacy.runs[0]!, false);
  assert.equal(formatPlanLb(27.24), "27.24");
});
