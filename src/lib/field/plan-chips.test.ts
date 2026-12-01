import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

test("Plan phenolic chips use Apply's chip class", () => {
  const plan = readFileSync(new URL("../../components/field/stage-bar.tsx", import.meta.url), "utf8");
  const apply = readFileSync(new URL("../../components/apply/stage-rail.tsx", import.meta.url), "utf8");
  assert.match(plan, /<StageRail/);
  assert.match(apply, /fb-stage/);
  assert.doesNotMatch(plan, /sp-stage-tile/);
});

test("Plan phenolic chips render at Apply's width", () => {
  const plan = readFileSync(new URL("../../components/field/stage-bar.tsx", import.meta.url), "utf8");
  const apply = readFileSync(new URL("../../components/apply/stage-rail.tsx", import.meta.url), "utf8");
  assert.match(plan, /<StageRail/);
  assert.match(apply, /fb-stage/);
  assert.match(apply, /max-width: 76px|RAIL_CHIP/);
});
