import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { blankField } from "./doc.ts";
import { applyOp } from "./ops.ts";
import { freshVarietal } from "./season.ts";
import { scopeSummary } from "./season-plan.ts";
import { varietalDisplayStage } from "./phenology.ts";
import { acresToArea, areaSuffix } from "./units.ts";
import { formatFixed } from "./math.ts";
import { DEFAULT_SETTINGS, type FieldDoc, type Op } from "./types.ts";

const SRC = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

function step(doc: FieldDoc | null, op: Op): FieldDoc {
  const next = applyOp(doc, op);
  if (!next.ok) throw new Error(`${op.type}: ${next.reason}`);
  return next.doc;
}

test("VigorCaptureSheet header uses selected varietal's scope acres and display stage", () => {
  const sheet = readFileSync(join(SRC, "components", "field", "vigor-sheet.tsx"), "utf8");
  assert.ok(sheet.includes("scopeSummary(props.doc, props.varietalId)"));
  assert.ok(sheet.includes("varietalDisplayStage(props.doc, props.varietalId)"));
  assert.ok(sheet.includes("{acres} · {stage}"));
  assert.ok(!sheet.includes("plantedSnapshot"));
  assert.ok(!sheet.includes("stageWord(read)"));
});

test("header figures for a 0.14 ac Dormant varietal with no vigor record", () => {
  const seed = blankField({
    id: "f", name: "QA Otter 1", rows: 2, vinesPerRow: 4, vineFt: 6, rowFt: 10, headlandFt: 0,
    lat: 38.5, lon: -122.8, elevationFt: 100, weatherZip: "95401", timezone: "America/Los_Angeles",
    property: "Ranch", now: "2026-11-25T12:00:00.000Z",
  });
  let doc = step(null, { id: "create", fieldId: "f", type: "field.create", doc: seed, baseVersion: 0 });
  doc.acresOverride = 0.21; // 4 of 6 planted vines on B → 4/6 * 0.21 = 0.14
  doc = step(doc, {
    id: "b", fieldId: "f", type: "varietal.create", baseVersion: doc.version,
    varietal: freshVarietal({ id: "b", name: "QA Varietal B", color: "#9caf88" }),
    cells: [
      { r: 1, v: 1, before: "" }, { r: 1, v: 2, before: "" },
      { r: 1, v: 3, before: "" }, { r: 1, v: 4, before: "" },
    ],
  });
  doc = step(doc, {
    id: "a", fieldId: "f", type: "varietal.create", baseVersion: doc.version,
    varietal: freshVarietal({ id: "a", name: "QA Varietal A", color: "#c4a46a" }),
    cells: [
      { r: 2, v: 1, before: "" }, { r: 2, v: 2, before: "" },
    ],
  });
  doc = step(doc, {
    id: "plant", fieldId: "f", type: "paint", baseVersion: doc.version, season: 2026,
    cells: [
      { r: 1, v: 1, state: "live", before: "vacant" }, { r: 1, v: 2, state: "live", before: "vacant" },
      { r: 1, v: 3, state: "live", before: "vacant" }, { r: 1, v: 4, state: "live", before: "vacant" },
      { r: 2, v: 1, state: "live", before: "vacant" }, { r: 2, v: 2, state: "live", before: "vacant" },
    ],
  });
  const bAcres = scopeSummary(doc, "b").acres;
  const aAcres = scopeSummary(doc, "a").acres;
  assert.ok(Math.abs(bAcres - 0.14) < 0.001, `expected ~0.14, got ${bAcres}`);
  assert.ok(Math.abs(aAcres - 0.07) < 0.001);
  const settings = { ...DEFAULT_SETTINGS, areaUnit: "acres" as const };
  const area = acresToArea(bAcres, settings.areaUnit);
  const acresLabel = `${formatFixed(area, area >= 10 ? 1 : 2)} ${areaSuffix(settings.areaUnit)}`;
  const stage = varietalDisplayStage(doc, "b");
  assert.equal(stage, "Dormant");
  assert.equal(`${acresLabel} · ${stage}`, "0.14 ac · Dormant");
  assert.notEqual(scopeSummary(doc, "a").acres, bAcres);
});
