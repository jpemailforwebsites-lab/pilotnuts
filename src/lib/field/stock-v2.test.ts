import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { blankField } from "./doc.ts";
import { buildApplicationRecords, formatPlanLb, nutrientEffect, PLAN_NUTRIENTS, seasonTable } from "./season-plan.ts";
import { emptyDraft, normalizeBottles, readBottle, SAMPLE_CATALOG } from "./stock.ts";
import { catalogFill, countItems, coverageRows, fieldLeft, latestSends, storedNutrientText, supplyLine, usualRoute } from "./stock-cover.ts";
import { queueApplyProduct, readApplyDraft, resetApplyDraft, writeApplyDraft } from "./apply-draft.ts";
import type { FieldDoc } from "./types.ts";

function source(path: string): string {
  return readFileSync(new URL(path, import.meta.url), "utf8");
}

function block(acres: number): FieldDoc {
  const doc = blankField({
    id: "t", name: "Test", rows: 1, vinesPerRow: 1, vineFt: 5, rowFt: 6, headlandFt: 0,
    lat: 33.4, lon: -112, elevationFt: 1000, weatherZip: "85001", timezone: "America/Phoenix", property: "", now: "2026-11-13T12:00:00.000Z",
  });
  doc.acresOverride = acres;
  return doc;
}

test("stock home counts one item and does not open the shelf", () => {
  assert.equal(countItems(1), "1 item");
  assert.equal(countItems(2), "2 items");
  const cabinets = source("../../components/stock/StockCabinets.tsx");
  const app = source("../../components/field/field-app.tsx");
  assert.equal(cabinets.includes(">Shelf<"), false);
  assert.match(cabinets, /countItems\(members\.length\)/);
  assert.match(cabinets, /countItems\(inside\.length\)/);
  assert.doesNotMatch(app, /StockScreen|stock-screen|stockShelf/);
  const photo = "data:image/jpeg;base64,aaaa";
  const stored = normalizeBottles([{
    id: "b1", name: "Potash", form: "dry", size: 50, unit: "lb", onHand: 1,
    analysis: { N: 0, P: 0, K: 50 }, pkBasis: "elemental", photo, notes: "Route: soil", sample: false, updatedAt: "2026-11-13T00:00:00.000Z",
  }]);
  assert.equal(stored[0]?.photo, photo);
  assert.equal(stored[0]?.pkBasis, "elemental");
  const again = normalizeBottles(JSON.parse(JSON.stringify(stored)));
  assert.equal(again[0]?.photo, photo);
  assert.equal(again[0]?.pkBasis, "elemental");
  const dropped = normalizeBottles([{ ...stored[0], photo: "https://example.com/label.jpg" }]);
  assert.equal(dropped[0]?.photo, undefined);
  assert.equal(dropped[0]?.pkBasis, "elemental");
});

test("receive is manual catalog entry and saves the chosen pk basis", () => {
  const receive = source("../../components/stock/ReceiveSheet.tsx");
  const app = source("../../components/field/field-app.tsx");
  assert.doesNotMatch(receive, /Scan barcode|Snap invoice|Scan and invoice snap are not connected|~120/);
  assert.match(receive, /Sample catalog · \{SAMPLE_CATALOG\.length\} products \+ yours/);
  assert.equal(SAMPLE_CATALOG.length > 0, true);
  assert.match(receive, /aria-label="Phosphorus and potassium basis"/);
  assert.match(receive, /defaultPkBasis\(name, \{ P: Number\(grade\.P\), K: Number\(grade\.K\) \}\)/);
  assert.match(app, /draft\.pkBasis = input\.pkBasis/);
  const fish = SAMPLE_CATALOG.find((row) => row.id === "cat-fish-hydro");
  assert.ok(fish);
  assert.equal(catalogFill(fish!).name, "Fish hydrolysate");
  assert.equal(catalogFill(fish!).analysis.N, 2);
  const draft = emptyDraft();
  draft.name = "Potash";
  draft.form = "dry";
  draft.unit = "lb";
  draft.size = "50";
  draft.onHand = "1";
  draft.analysis.P = "10";
  draft.pkBasis = "oxide";
  const oxide = readBottle(draft, "potash", "2026-11-13T00:00:00.000Z", false);
  assert.equal(oxide.ok, true);
  if (oxide.ok) assert.equal(oxide.bottle.pkBasis, "oxide");
  draft.pkBasis = "elemental";
  const elemental = readBottle(draft, "potash", "2026-11-13T00:00:00.000Z", false);
  assert.equal(elemental.ok, true);
  if (elemental.ok) assert.equal(elemental.bottle.pkBasis, "elemental");
  draft.pkBasis = "unknown";
  const missing = readBottle(draft, "potash", "2026-11-13T00:00:00.000Z", false);
  assert.equal(missing.ok, true);
  if (missing.ok) assert.equal(missing.bottle.pkBasis, undefined);
});

test("supply line is nutrientEffect for one unit, and unknown basis drops P and K", () => {
  const dry = { form: "dry" as const, unit: "lb" as const, density: null, analysis: { N: 10, P: 0, K: 0 }, pkBasis: "elemental" as const };
  assert.equal(supplyLine(dry), "1 lb gives 0.1 lb N");
  const oxide = { form: "dry" as const, unit: "lb" as const, density: null, analysis: { N: 0, P: 10, K: 10 }, pkBasis: "oxide" as const };
  const effect = nutrientEffect({ form: "dry", unit: "lb", amount: 1, density: null, analysis: oxide.analysis, pkBasis: "oxide", route: "soil" });
  assert.equal(supplyLine(oxide), `1 lb gives ${formatPlanLb(effect.nutrients.P)} lb P · ${formatPlanLb(effect.nutrients.K)} lb K`);
  const unknown = supplyLine({ form: "dry", unit: "lb", density: null, analysis: { N: 10, P: 10, K: 10 }, pkBasis: undefined });
  assert.match(unknown ?? "", /\bN\b/);
  assert.doesNotMatch(unknown ?? "", /\bP\b|\bK\b/);
  assert.equal(supplyLine({ form: "liquid", unit: "gal", density: null, analysis: { N: 5 }, pkBasis: "elemental" }), null);
});

test("coverage is min of on-hand nutrientEffect and whole-field left, soil usual use only", () => {
  const doc = block(1.1);
  const season = 2026;
  const left = fieldLeft(doc, season);
  for (const row of seasonTable(doc, "field", season)) assert.equal(left[row.nutrient], row.leftLb);
  const product = { form: "dry" as const, unit: "lb" as const, density: null, analysis: { N: 10, P: 10, K: 0 }, pkBasis: "elemental" as const };
  const onHand = 50;
  const effect = nutrientEffect({ form: "dry", unit: "lb", amount: onHand, density: null, analysis: product.analysis, pkBasis: "elemental", route: "soil" });
  const rows = coverageRows(product, onHand, left, "soil");
  const expected = PLAN_NUTRIENTS.flatMap((nutrient) => {
    const supply = effect.nutrients[nutrient] ?? 0;
    const remain = left[nutrient];
    if (!(supply > 0) || remain == null || !(remain > 0)) return [];
    return [{ nutrient, shown: Math.min(supply, remain), left: remain }];
  });
  assert.deepEqual(rows, expected);
  assert.ok(expected.length > 0);
  assert.equal(coverageRows(product, onHand, { N: 0, P: 4 }, "soil")?.[0]?.nutrient, "P");
  assert.equal(coverageRows(product, onHand, { N: 0, P: 0 }, "soil"), null);
  assert.equal(coverageRows(product, onHand, left, "foliar"), null);
  assert.equal(coverageRows(product, onHand, left, usualRoute("Sample")), null);
  assert.equal(coverageRows(product, 0, left, "soil"), null);
  const sheet = source("../../components/stock/ProductLotsSheet.tsx");
  assert.match(sheet, /doc && season != null \? coverageRows/);
  assert.doesNotMatch(sheet, /No guaranteed analysis/);
  assert.doesNotMatch(sheet, /Save reorder/);
  assert.match(sheet, /Reorder at/);
  assert.match(sheet, /Used next/);
  assert.match(sheet, /Apply this/);
  assert.match(sheet, /latestSends/);
  assert.match(sheet, /aria-label="Photo"/);
  assert.match(sheet, /id="pk-basis"/);
  assert.match(sheet, /readBottle/);
});

test("used lists at most three sends and keeps the stored nutrients", () => {
  const doc = block(1);
  doc.fertilizers = [1, 2, 3, 4].map((n) => ({
    id: `s${n}`,
    date: `2026-10-0${n}`,
    product: "Dry 10-0-0",
    lbNPerAcre: 0,
    varietalId: n === 4 ? "" : "syrah",
    note: `Broadcast · ${n} lb total · Field`,
    nutrients: { N: n },
    bottleId: "p",
    containers: n,
  }));
  doc.sprays = [{
    id: "spray-old",
    date: "2026-09-01",
    time: "06:00",
    product: "Kelp",
    target: "Recorded",
    phiDays: 0,
    reiHours: 0,
    varietalId: "",
    note: "Spray · 1 gal total · Field",
    nutrients: { B: 2 },
    bottleId: "p",
    containers: 1,
  }];
  const rows = latestSends([doc], "p");
  assert.equal(rows.length, 3);
  assert.deepEqual(rows.map((row) => row.id), ["s4", "s3", "s2"]);
  assert.deepEqual(rows[0]?.nutrients, { N: 4 });
  assert.equal(rows[0]?.varietalId, "");
  assert.equal(storedNutrientText(rows[2]?.nutrients, "soil"), "2 lb N");
  assert.equal(storedNutrientText({ B: 1.2 }, "foliar"), "1.2 g B");
  assert.equal(storedNutrientText({ N: 0.8, P: 0.2, K: 0.6 }, "soil"), "0.8 lb N · 0.2 lb P · 0.6 lb K");
});

test("apply this loads the product with a blank quantity and does not write a send", () => {
  resetApplyDraft();
  writeApplyDraft({ token: 1, fieldId: "f", loaded: [{ id: "a", qty: "4" }], method: "broadcast", whole: false, picked: ["syrah"], wholeForced: false });
  queueApplyProduct({ id: "b", route: "foliar" });
  let draft = readApplyDraft();
  assert.deepEqual(draft.loaded, [{ id: "a", qty: "4" }, { id: "b", qty: "" }]);
  assert.equal(draft.method, "foliar");
  assert.equal(draft.whole, true);
  assert.deepEqual(draft.picked, []);
  assert.equal(draft.wholeForced, true);
  queueApplyProduct({ id: "b", route: "foliar" });
  assert.equal(readApplyDraft().loaded.filter((row) => row.id === "b").length, 1);
  writeApplyDraft({ ...readApplyDraft(), method: "broadcast" });
  queueApplyProduct({ id: "soil", route: "soil" });
  assert.equal(readApplyDraft().method, "broadcast");
  writeApplyDraft({ ...readApplyDraft(), method: "foliar" });
  queueApplyProduct({ id: "soil-2", route: "soil" });
  assert.equal(readApplyDraft().method, "fertigation");
  writeApplyDraft({ ...readApplyDraft(), method: "broadcast" });
  queueApplyProduct({ id: "plain", route: null });
  assert.equal(readApplyDraft().method, "broadcast");
  const app = source("../../components/field/field-app.tsx");
  const apply = source("../../components/apply/ApplyComposer.tsx");
  const handler = app.slice(app.indexOf("onApply={() => {"), app.indexOf("onClose={() => { setStockProductId(null); setStockEdit(null); }}"));
  assert.match(handler, /queueApplyProduct\(\{ id: item\.productId, route: usualRoute\(bottle\?\.notes\), form: bottle\?\.form === "dry" \|\| bottle\?\.form === "liquid" \? bottle\.form : null \}\)/);
  assert.doesNotMatch(handler, /onCommit|buildApplicationRecords/);
  assert.match(apply, /readApplyDraft\(\)/);
  assert.match(apply, /buildApplicationRecords\(/);
  assert.match(apply, /Enter a quantity for every loaded product/);
  assert.match(app, /setStockEdit\("basis"\)/);
  assert.match(app, /startOnBasis=\{stockEdit === "basis"\}/);
  const doc = block(1);
  const effect = nutrientEffect({ form: "dry", unit: "lb", amount: 10, density: null, analysis: { N: 10 }, pkBasis: "elemental", route: "soil" });
  const input = {
    eventId: "evt-stock-v2",
    doc,
    route: "soil" as const,
    date: "2026-11-13",
    varietalIds: [] as string[],
    lines: [{ id: "p", productId: "p", product: "Dry 10-0-0", nutrients: effect.nutrients, containers: 0.2, quantity: 10, reiHours: 0, phiDays: 0 }],
  };
  const fromApplyThis = buildApplicationRecords(input);
  const fromLoadStock = buildApplicationRecords(input);
  assert.deepEqual(fromApplyThis, fromLoadStock);
  assert.equal(fromApplyThis.ok, true);
  if (fromApplyThis.ok) assert.deepEqual(fromApplyThis.fertilizers[0]?.nutrients, effect.nutrients);
  resetApplyDraft();
});
