import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { formatAmountFixed } from "../units.ts";
import { onHand, onHandByLot, recordAdjusted } from "../stock/ledger.ts";
import { defaultPkBasis } from "./stock.ts";

test("Stock home matches the approved mocks", () => {
  const home = readFileSync(new URL("../../components/stock/StockCabinets.tsx", import.meta.url), "utf8");
  const sheet = readFileSync(new URL("../../components/stock/ProductLotsSheet.tsx", import.meta.url), "utf8");
  assert.match(home, /Start your stock/);
  assert.match(home, /\+ Receive a product/);
  assert.match(home, /is empty/);
  assert.match(home, /grid-template-columns: 1fr 1fr/);
  assert.doesNotMatch(home, /Sample/);
  assert.match(sheet, /\["N", "P", "K"\]/);
  assert.match(sheet, /Apply this/);
  assert.match(sheet, /Adjust qty/);
  assert.match(sheet, /Delete product/);
});

test("Stock matches the mocks: full name, spacing, rounded history, adjust qty", () => {
  const home = readFileSync(new URL("../../components/stock/StockCabinets.tsx", import.meta.url), "utf8");
  const sheet = readFileSync(new URL("../../components/stock/ProductLotsSheet.tsx", import.meta.url), "utf8");
  assert.match(home, /<PageTitle>\{open \? open\.name : "Stock"\}<\/PageTitle>/);
  assert.match(home, /white-space: normal/);
  assert.match(sheet, /toFixed\(2\)/);
  assert.match(sheet, /setAdjust\(true\)/);
  assert.doesNotMatch(sheet, /Adjust qty[\s\S]{0,40}setEditing\(true\)/);
});

test("Receive into sits above the bottom nav", () => {
  const app = readFileSync(new URL("../../components/field/field-app.tsx", import.meta.url), "utf8");
  const at = app.indexOf("Receive into");
  const receive = app.slice(Math.max(0, at - 500), at + 400);
  assert.match(receive, /cab-sheet/);
  assert.doesNotMatch(receive, /alignItems:\s*"flex-end"/);
});

test("cabinet header uses the full width under the buttons", () => {
  const home = readFileSync(new URL("../../components/stock/StockCabinets.tsx", import.meta.url), "utf8");
  const css = readFileSync(new URL("../../season-ui.css", import.meta.url), "utf8");
  const head = home.slice(home.indexOf('className="cab-head"'), home.indexOf('className="cab-search"'));
  assert.ok(head.indexOf("cab-actions") < head.indexOf("cab-nameblock"));
  assert.match(css, /-webkit-line-clamp:\s*2/);
  assert.match(css, /\.cab-place\s*\{[^}]*white-space:\s*normal/);
});

test("history is 2 decimals, adjust keeps the reason, lots match on hand", () => {
  assert.equal(formatAmountFixed(0.353846, "lb"), "0.35 lb");
  assert.equal(formatAmountFixed(5.8, "lb"), "5.80 lb");
  assert.equal(formatAmountFixed(10, "lb"), "10.00 lb");
  const move = recordAdjusted("p", -5.8, "lb", "Spilled 2 packs in barn", "lot-1");
  assert.equal(move.reason, "Spilled 2 packs in barn");
  assert.equal(move.lotId, "lot-1");
  const moves = [
    { id: "a", productId: "p", lotId: "lot-1", type: "Received" as const, quantity: 37.5, unit: "lb", date: "2026-11-30" },
    move,
  ];
  assert.equal(onHand(moves, "p"), 31.7);
  assert.equal(onHandByLot(moves, "lot-1"), 31.7);
});

test("stock stress fixes: 2 decimals, basis, bad input", () => {
  assert.equal(formatAmountFixed(14.26, "lb"), "14.26 lb");
  assert.equal(formatAmountFixed(11, "lb"), "11.00 lb");
  assert.equal(defaultPkBasis("12-4-8", {}), "oxide");
  const receive = readFileSync(new URL("../../components/stock/ReceiveSheet.tsx", import.meta.url), "utf8");
  assert.match(receive, /Enter an amount greater than 0/);
  assert.match(receive, /"gal"/);
});

test("product sheet clears the nav, list is 2 decimals, receive is capped", () => {
  const sheet = readFileSync(new URL("../../components/stock/ProductLotsSheet.tsx", import.meta.url), "utf8");
  const cabinets = readFileSync(new URL("../../components/stock/StockCabinets.tsx", import.meta.url), "utf8");
  const receive = readFileSync(new URL("../../components/stock/ReceiveSheet.tsx", import.meta.url), "utf8");
  assert.match(sheet, /--tabbar-h/);
  assert.match(sheet, /textOverflow:\s*"ellipsis"/);
  assert.match(cabinets, /formatAmountFixed/);
  assert.match(receive, /1_000_000/);
  assert.match(receive, /Amount is too large/);
});
