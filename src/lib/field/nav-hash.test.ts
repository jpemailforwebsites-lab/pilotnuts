import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { hashFor, knownHashes, navPop, navStep, placeFromHash, type NavEntry, type Place } from "./nav-hash.ts";

function entry(place: Place): NavEntry {
  return { hash: hashFor(place), place };
}

test("Plan → Data → Back shows Plan with #plan", () => {
  let stack = [entry({ tab: "plan", data: "list" })];
  stack = navStep(stack, { tab: "data", data: "list" }).stack;
  assert.equal(stack.at(-1)?.hash, "#data");
  stack = navPop(stack);
  assert.equal(stack.at(-1)?.place.tab, "plan");
  assert.equal(stack.at(-1)?.hash, "#plan");
  assert.equal(stack.at(-1)?.place.data, "list");
});

test("Data → N report → Back shows Data with #data", () => {
  let stack = [entry({ tab: "data", data: "list" })];
  stack = navStep(stack, { tab: "data", data: "n" }).stack;
  assert.equal(stack.at(-1)?.hash, "#data/n");
  stack = navPop(stack);
  assert.equal(stack.at(-1)?.hash, "#data");
  assert.equal(stack.at(-1)?.place.tab, "data");
  assert.equal(stack.at(-1)?.place.data, "list");
});

test("the Data tab opens the list so a leftover sub-view cannot skip Back", () => {
  const app = readFileSync(new URL("../../components/field/field-app.tsx", import.meta.url), "utf8");
  assert.match(app, /if \(item\.id === "data"\) setDataView\("list"\)/);
  let stack = [entry({ tab: "home", data: "list" })];
  stack = navStep(stack, { tab: "plan", data: "list" }).stack;
  stack = navStep(stack, { tab: "data", data: "list" }).stack;
  stack = navStep(stack, { tab: "data", data: "n" }).stack;
  assert.equal(stack.at(-1)?.hash, "#data/n");
  stack = navPop(stack);
  assert.equal(stack.at(-1)?.place.tab, "data");
  assert.equal(stack.at(-1)?.hash, "#data");
  stack = navPop(stack);
  assert.equal(stack.at(-1)?.place.tab, "plan");
  assert.equal(stack.at(-1)?.hash, "#plan");
});

test("closing a sub-view steps back one and does not carry scope", () => {
  let stack = [entry({ tab: "data", data: "list" })];
  stack = navStep(stack, { tab: "data", data: "tests" }).stack;
  const closed = navStep(stack, { tab: "data", data: "list" });
  assert.equal(closed.action, "back");
  assert.equal(closed.stack.at(-1)?.hash, "#data");
  assert.equal("scope" in closed.stack.at(-1)!.place, false);
  assert.equal("filter" in closed.stack.at(-1)!.place, false);
});

test("refresh on any hash opens that view", () => {
  const app = readFileSync(new URL("../../components/field/field-app.tsx", import.meta.url), "utf8");
  assert.match(app, /function readBoot\(\)/);
  assert.match(app, /placeFromHash\(window\.location\.hash\)/);
  assert.match(app, /useLayoutEffect\(\(\) => \{\s*return installNav/);
  const expect: Record<string, Place> = {
    "#home": { tab: "home", data: "list" },
    "#field": { tab: "field", data: "list" },
    "#stock": { tab: "stock", data: "list" },
    "#apply": { tab: "apply", data: "list" },
    "#plan": { tab: "plan", data: "list" },
    "#data": { tab: "data", data: "list" },
    "#data/n": { tab: "data", data: "n" },
    "#data/tests": { tab: "data", data: "tests" },
    "#data/harvest": { tab: "data", data: "harvest" },
    "#data/export": { tab: "data", data: "export" },
    "#data/compare": { tab: "data", data: "compare" },
    "#data/compare/2025": { tab: "data", data: "compare", year: 2025 },
    "#soil": { tab: "plan", data: "list" },
    "#foliar": { tab: "apply", data: "list" },
  };
  for (const hash of knownHashes()) {
    const place = placeFromHash(hash);
    assert.ok(place, hash);
    assert.deepEqual(place, expect[hash]);
    const again = placeFromHash(hashFor(place!));
    assert.ok(again);
    assert.equal(again.tab, place.tab);
    assert.equal(again.data, place.data);
  }
  assert.equal(placeFromHash("#nope"), null);
  assert.equal(hashFor({ tab: "plan", data: "list" }), "#plan");
});
