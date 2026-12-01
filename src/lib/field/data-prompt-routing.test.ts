import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

function read(path: string): string {
  return readFileSync(new URL(path, import.meta.url), "utf8");
}

test("Plan data prompts open the Varietal setup page with the right segment", () => {
  const plan = read("../../components/field/plan-screen.tsx");
  assert.match(plan, /onOpenVarietal\?: \(id: string, seg\?: "crop" \| "tests"\) => void/);
  assert.match(plan, /const missing = missingYields\(doc, summary\.id, season\)/);
  assert.match(plan, /props\.onOpenVarietal\?\.\(id, "crop"\)/);
  assert.match(plan, /props\.onOpenVarietal\?\.\(id, "tests"\)/);
  assert.match(plan, /onRate=\{\(id\) => props\.onOpenVarietal\?\.\(id, "crop"\)\}/);
  assert.doesNotMatch(plan, /setSheet\("yield"\)/);
  assert.doesNotMatch(plan, /<YieldSheet/);
});

test("Apply yield prompt opens the Varietal setup page", () => {
  const apply = read("../../components/apply/FoliarBudget.tsx");
  assert.match(apply, /className="fb-ask"/);
  assert.match(apply, /const missing = missingYields\(props\.doc, props\.scope, season\)/);
  assert.match(apply, /const id = missing\[0\]\?\.id/);
  assert.match(apply, /props\.onOpenVarietal\?\.\(id, "crop"\)/);
  assert.doesNotMatch(apply, /YieldSheet/);
  assert.doesNotMatch(apply, /setYieldOpen/);
});

test("field-app passes the segment to the varietal route", () => {
  const app = read("../../components/field/field-app.tsx");
  assert.match(app, /onOpenVarietal=\{\(id, seg\) => \{ setOpenRoute\(\{ name: "varietal", id, seg: seg \?\? "details" \}\)/);
  const passes = app.match(/onOpenVarietal=\{\(id, seg\) => \{ setOpenRoute\(\{ name: "varietal", id, seg: seg \?\? "details" \}\)/g) ?? [];
  assert.equal(passes.length, 2);
});
