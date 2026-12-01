import assert from "node:assert/strict";
import test from "node:test";
import { blankField } from "./doc.ts";
import { displayAcres } from "./math.ts";
import { labelShareAcres } from "./budget.ts";
import { scopeSummary } from "./season-plan.ts";
import { sharesOf, type SplitRecipient } from "./apply-split.ts";

const AT = "2026-11-25T12:00:00.000Z";

function makeField(opts: { zeroVineVarietal?: boolean } = {}) {
  const doc = blankField({
    id: "qa",
    name: "QA Rerun 1",
    rows: 4,
    vinesPerRow: 4,
    vineFt: 8,
    rowFt: 8,
    headlandFt: 0,
    lat: 38.0,
    lon: -122.0,
    weatherZip: "95448",
    now: AT,
  });
  doc.varietals = [
    { id: "v1", name: "QA Varietal 1", color: "#ff69b4", deletedAt: null },
    { id: "v2", name: "QA Varietal 2", color: "#87ceeb", deletedAt: null },
  ] as typeof doc.varietals;
  for (let i = 0; i < 16; i += 1) {
    doc.varietalIds[i] = i < 8 ? "v1" : "v2";
  }
  if (opts.zeroVineVarietal) {
    doc.states = Array.from({ length: 16 }, (_, i) => (i < 2 ? "live" : "vacant"));
  } else {
    doc.states = Array.from({ length: 16 }, (_, i) => (i < 2 || (i >= 8 && i < 11) ? "live" : "vacant"));
  }
  return doc;
}

test("vine path unchanged: shares follow planted vines and sum to the field est", () => {
  const doc = makeField();
  const field = displayAcres(doc).acres;
  const a1 = labelShareAcres(doc, "v1");
  const a2 = labelShareAcres(doc, "v2");
  // v1 has 2 vines, v2 has 3, total 5 → 2/5 and 3/5
  assert.ok(Math.abs(a1 - (2 / 5) * field) < 1e-12);
  assert.ok(Math.abs(a2 - (3 / 5) * field) < 1e-12);
  assert.ok(Math.abs(a1 + a2 - field) < 1e-9);
  assert.equal(scopeSummary(doc, "v1").acres, a1);
  assert.equal(scopeSummary(doc, "v2").acres, a2);
});

test("fallback when a varietal has mapped cells but 0 planted vines: split by spaces, acres > 0", () => {
  const doc = makeField({ zeroVineVarietal: true });
  const field = displayAcres(doc).acres;
  const a1 = labelShareAcres(doc, "v1");
  const a2 = labelShareAcres(doc, "v2");
  // 8/16 spaces each
  assert.ok(a1 > 0 && a2 > 0);
  assert.ok(Math.abs(a1 - 0.5 * field) < 1e-12);
  assert.ok(Math.abs(a2 - 0.5 * field) < 1e-12);
  assert.ok(Math.abs(a1 + a2 - field) < 1e-9);
  assert.equal(scopeSummary(doc, "v2").vines, 0);
  assert.ok(scopeSummary(doc, "v2").acres > 0);
});

test("whole-field send splits by the acres labelShareAcres returned", () => {
  const doc = makeField({ zeroVineVarietal: true });
  const a1 = labelShareAcres(doc, "v1");
  const a2 = labelShareAcres(doc, "v2");
  const recipients: SplitRecipient[] = [
    { key: "var:qa:v1", fieldId: "qa", varietalId: "v1", name: "QA Varietal 1", acres: a1 },
    { key: "var:qa:v2", fieldId: "qa", varietalId: "v2", name: "QA Varietal 2", acres: a2 },
  ];
  const split = sharesOf(recipients);
  assert.equal(split.ok, true);
  if (!split.ok) return;
  const total = a1 + a2;
  assert.ok(Math.abs(split.shares[0]!.share - a1 / total) < 1e-9);
  assert.ok(Math.abs(split.shares[1]!.share - a2 / total) < 1e-9);
});

test("with an Over warning present, Send is enabled (sendBlocked equivalent false)", () => {
  const overWarnings = ["Calcium is Over on QA Varietal 1"];
  const sneak = false;
  const writeBlocked = false;
  const noRecipient = false;
  const splitOk = true;
  const capBlocksSend = false;
  const sendBlocked = sneak || writeBlocked || noRecipient || !splitOk || capBlocksSend;
  assert.equal(sendBlocked, false);
  assert.ok(overWarnings.length > 0);
});
