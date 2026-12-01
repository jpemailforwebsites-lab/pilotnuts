// UI contract: blueberry adds metrics, not a new main-flow surface.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");

test("navigation and map surfaces do not gain a blueberry section", () => {
  const app = read("../../components/field/field-app.tsx");
  assert.match(app, /\{ id: "home", label: "Home" \}/);
  assert.match(app, /\{ id: "field", label: "Field" \}/);
  assert.match(app, /\{ id: "stock", label: "Stock" \}/);
  assert.match(app, /\{ id: "apply", label: "Apply" \}/);
  assert.match(app, /\{ id: "soil", label: "Plan" \}/);
  assert.match(app, /\{ id: "data", label: "Data" \}/);
  assert.doesNotMatch(app, /label: "Blueberry"|id: "blueberry"/);
  const map = read("../../components/field/map-canvas.tsx");
  assert.doesNotMatch(map, /blueberry/);
  assert.doesNotMatch(app, /Houses · bays|NewSiteSheet|GreenhouseCanvas/);
});

test("plan keeps one sheet and does not add a blueberry surface", () => {
  const plan = read("../../components/field/plan-screen.tsx");
  assert.match(plan, /aria-label="Plan"/);
  assert.match(plan, /seasonTable/);
  assert.match(plan, /VarietalChips/);
  assert.match(plan, /theoryLine/);
  assert.equal(plan.split("<section").length - 1, 1);
  const setup = read("../../components/field/setup-field-card.tsx");
  assert.equal(setup.split("<section").length - 1, 1);
  assert.doesNotMatch(plan, /blueberry-dashboard|method wizard|Method selector/i);
});

test("grape stage advance and stock cabinets stay in place", () => {
  const plan = read("../../components/field/stage-bar.tsx");
  assert.match(plan, /Advance stage/);
  assert.match(plan, /Step back/);
  const data = read("../../components/field/data-landing.tsx");
  assert.doesNotMatch(data, /Advance stage/);
  assert.doesNotMatch(data, /Full table/);
  assert.doesNotMatch(data, /Season plan/);
  assert.match(data, /Reports/);
  assert.doesNotMatch(data, /Budget in Plan/);
  const stock = read("../stock/cabinets.ts");
  assert.match(stock, /fieldview\.stock\.cabinets/);
});
