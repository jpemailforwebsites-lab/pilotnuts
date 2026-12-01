import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { blankField } from "../field/doc.ts";
import { theoryAcres } from "../field/plan-basis.ts";
import { formatLabAmount, labLeftAmount } from "./applied.ts";

test("20 lb/ac on 0.33 ac shows 6.6 lb needed and left", () => {
  const doc = blankField({
    id: "f", name: "Block", rows: 1, vinesPerRow: 1, vineFt: 6, rowFt: 10, headlandFt: 0,
    lat: 34, lon: -112, weatherZip: "85001", now: "2026-11-29T12:00:00.000Z",
  });
  doc.acresOverride = 0.33;
  const acres = theoryAcres(doc, "field");
  assert.equal(acres, 0.33);
  const needed = 20 * acres;
  const applied = 0 * acres;
  const left = labLeftAmount(needed, applied);
  assert.equal(formatLabAmount(needed), "6.6");
  assert.equal(formatLabAmount(left), "6.6");
  assert.equal(left, needed - applied);
  const screen = readFileSync(new URL("../../components/field/lab-results.tsx", import.meta.url), "utf8");
  assert.match(screen, /theoryAcres/);
  assert.match(screen, /amountText\(neededBlock\)/);
  assert.match(screen, /className="lab-rate"/);
});
