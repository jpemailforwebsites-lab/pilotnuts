import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { basisForProduct } from "./stock.ts";

function read(path: string): string {
  return readFileSync(new URL(path, import.meta.url), "utf8");
}

test("Stock log shows name only, not the raw ID", () => {
  const log = read("../../components/stock/MovementLog.tsx");
  assert.match(log, /productNames\[m\.productId\] \|\| "Product"/);
  assert.match(log, /m\.lotId && lotNumbers\[m\.lotId\] \? ` · \$\{lotNumbers\[m\.lotId\]\}`/);
  assert.doesNotMatch(log, /productNames\[m\.productId\] \|\| m\.productId/);
  assert.doesNotMatch(log, /lotNumbers\[m\.lotId\] \|\| m\.lotId/);
});

test("Set P and K buttons hide once the basis is set", () => {
  assert.equal(basisForProduct("elemental"), "elemental");
  assert.equal(basisForProduct("oxide"), "oxide");
  assert.equal(basisForProduct("unknown"), "unknown");
  assert.equal(basisForProduct(undefined), "unknown");
  const lots = read("../../components/stock/ProductLotsSheet.tsx");
  const apply = read("../../components/apply/ApplyComposer.tsx");
  assert.match(lots, /basisForProduct\(bottle\.pkBasis\) === "unknown"/);
  assert.match(lots, /\{needsBasis \? \(/);
  assert.match(lots, />Set P and K</);
  assert.match(apply, /basisForProduct\(bottle\.pkBasis\) === "unknown"/);
  assert.match(apply, /\{needsBasis \? <button type="button" className="ap-fix"/);
  assert.match(apply, />Set P and K basis</);
});

test("Stock header uses singular product", () => {
  const cabinets = read("../../components/stock/StockCabinets.tsx");
  assert.match(cabinets, /props\.items\.length === 1 \? "product" : "products"/);
  assert.doesNotMatch(cabinets, /\$\{props\.items\.length\} products ·/);
});

test("Plan uses one style for planned and applied on the same row", () => {
  const plan = read("../../components/field/plan-screen.tsx");
  assert.match(plan, /\{planned == null \? "—" : plannedText\}/);
  assert.match(plan, /\{planned == null \? "—" : appliedText\}/);
  assert.match(plan, /planned == null \? <span className="sp-num is-unset">—<\/span>/);
});

test("Stock list shows the same products as Apply", () => {
  const app = read("../../components/field/field-app.tsx");
  const apply = read("../../components/apply/ApplyComposer.tsx");
  const fn = app.slice(app.indexOf("function stockItemsFromBottles"), app.indexOf("function formatApplyBlock"));
  assert.match(fn, /return activeBottles\(bottles\)\.map\(\(bottle\) => \{/);
  assert.doesNotMatch(fn, /deletedAt/);
  assert.match(app, /stockItemsFromBottles\(book\.bottles\)/);
  assert.match(app, /<ApplyComposer[\s\S]{0,180}bottles=\{activeBottles\(book\.bottles\)\}/);
  const shown = apply.slice(apply.indexOf("const shown = props.bottles"), apply.indexOf("const shown = props.bottles") + 180);
  assert.match(shown, /bottle\.name\.toLowerCase\(\)\.includes/);
  assert.doesNotMatch(shown, /deletedAt/);
});
