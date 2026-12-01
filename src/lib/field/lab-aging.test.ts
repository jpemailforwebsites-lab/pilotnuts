import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { grapePack } from "./crop-pack.ts";
import { blankField } from "./doc.ts";
import { soilFact } from "./plan-basis.ts";
import type { FieldDoc } from "./types.ts";

const THRESHOLD = grapePack().valid.soil_pk_ph_cec_yr;

function field(): FieldDoc {
  const doc = blankField({
    id: "f", name: "Block", rows: 1, vinesPerRow: 1, vineFt: 6, rowFt: 10, headlandFt: 0,
    lat: 34, lon: -112, weatherZip: "85001", now: "2026-11-29T12:00:00.000Z",
  });
  doc.acresOverride = 1;
  return doc;
}

test("a lab saved today and reopened is not aging", () => {
  const today = "2026-11-29";
  const fact = soilFact(field(), "field", 2026, {
    soilRetestYears: THRESHOLD,
    labReports: [{ scopeId: "field", kind: "soil", date: today, savedAt: `${today}T12:00:00.000Z`, results: [{ nutrient: "P", value: "12" }] }],
  });
  assert.equal(fact.present, true);
  assert.equal(fact.seasonsOld, 0);
  assert.notEqual(fact.state, "stale");
  const screen = readFileSync(new URL("../../components/field/plan-screen.tsx", import.meta.url), "utf8");
  assert.match(screen, /soil\.state === "stale" \? <span className="sp-aging">Aging<\/span>/);
  assert.equal(screen.includes('soil.present ? <span className="sp-aging">Aging</span>'), false);
});

test("a lab past the existing retest threshold is aging", () => {
  const fact = soilFact(field(), "field", 2026, {
    soilRetestYears: THRESHOLD,
    labReports: [{ scopeId: "field", kind: "soil", date: "2023-04-01", results: [{ nutrient: "K", value: "150" }] }],
  });
  assert.ok((fact.seasonsOld ?? 0) >= THRESHOLD);
  assert.equal(fact.state, "stale");
});

test("a lab with no sample date ages from the saved date", () => {
  const fact = soilFact(field(), "field", 2026, {
    soilRetestYears: THRESHOLD,
    labReports: [{ scopeId: "field", kind: "soil", date: "", savedAt: "2026-11-29T08:00:00.000Z", results: [{ nutrient: "P", value: "5" }] }],
  });
  assert.equal(fact.present, true);
  assert.equal(fact.seasonsOld, 0);
  assert.notEqual(fact.state, "stale");
});
