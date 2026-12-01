import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { blankField } from "./doc.ts";
import { typedYieldTons, withSeasonYield } from "./season-plan.ts";

test("Yield sheet shows the saved typed yield, not only harvests", () => {
  const screen = readFileSync(new URL("../../components/field/plan-screen.tsx", import.meta.url), "utf8");
  assert.match(screen, /const entered = typedYieldTons\(props\.doc, props\.scopeId, props\.season\);/);
  assert.match(screen, /rows\.length === 0 && entered == null \? <p>not saved<\/p> : null/);
  assert.match(screen, /entered != null \? <p><b>\{entered\} t\/ac<\/b> <span className="sp-meta">your estimate<\/span><\/p> : null/);
  const doc = withSeasonYield(blankField({
    id: "f", name: "Block", rows: 2, vinesPerRow: 2, vineFt: 6, rowFt: 10, headlandFt: 0,
    lat: 33.4, lon: -112, weatherZip: "85001", now: "2026-06-01T12:00:00.000Z",
  }), "field", 2026, 4.5, "2026-06-01T12:00:00.000Z");
  assert.equal(doc.harvests.length, 0);
  assert.equal(typedYieldTons(doc, "field", 2026), 4.5);
});
