import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { queueApplyProduct, readApplyDraft, resetApplyDraft, writeApplyDraft } from "./apply-draft.ts";
import { coverLine, coverRowText, coverageRows, supplyLine, supplyLineShown } from "./stock-cover.ts";
import { allocateFEFO } from "../stock/fefo.ts";
import { onHand, readStoredLedger, writeStoredLedger, type Lot, type Movement } from "../stock/ledger.ts";
import { appendStoredLedger, commitStoredLedger, emptyStockBook, syncStockBooks, type StockBook } from "../stock/merge.ts";
import type { StockBottle } from "./stock.ts";

function read(path: string): string {
  return readFileSync(new URL(path, import.meta.url), "utf8");
}

function memory() {
  const store = new Map<string, string>();
  const localStorage = {
    getItem: (key: string) => (store.has(key) ? store.get(key)! : null),
    setItem: (key: string, value: string) => { store.set(key, String(value)); },
    removeItem: (key: string) => { store.delete(key); },
    clear: () => { store.clear(); },
    key: (index: number) => [...store.keys()][index] ?? null,
    get length() { return store.size; },
  };
  Object.defineProperty(globalThis, "localStorage", { value: localStorage, configurable: true });
  Object.defineProperty(globalThis, "window", {
    value: { localStorage, dispatchEvent: () => true, addEventListener: () => undefined, removeEventListener: () => undefined },
    configurable: true,
  });
}

function used(id: string, productId: string): Movement {
  return { id, productId, type: "Used", quantity: -1, unit: "lb", date: "2026-11-13", sourceId: id, sourceLabel: `Apply send ${id}` };
}

function opening(productId: string, quantity = 50): Movement {
  return { id: `open-${productId}`, productId, type: "Received", quantity, unit: "lb", date: "2026-11-13", sourceLabel: "Receive" };
}

function book(movements: Movement[]): StockBook {
  return { movements, lots: [], bottles: [] };
}

function ids(rows: Movement[]): string[] {
  return rows.map((row) => row.id).sort();
}

test("two devices each send 1 lb and both survive in either sync order", () => {
  const product = "r6-dry";
  const base = book([opening(product)]);
  const deviceA = book([opening(product), used("send-a", product)]);
  const deviceB = book([opening(product), used("send-b", product)]);
  const server = emptyStockBook();
  const aThenB = syncStockBooks(syncStockBooks(server, [base, deviceA]).server, [deviceB]).server;
  const bThenA = syncStockBooks(syncStockBooks(server, [base, deviceB]).server, [deviceA]).server;
  for (const synced of [aThenB, bThenA]) {
    const sends = synced.movements.filter((row) => row.type === "Used");
    assert.deepEqual(sends.map((row) => row.id).sort(), ["send-a", "send-b"]);
    assert.equal(new Set(sends.map((row) => row.id)).size, sends.length);
    assert.equal(onHand(synced.movements, product), 48);
  }
  const clientA = syncStockBooks(emptyStockBook(), [deviceA, aThenB]).server;
  const clientB = syncStockBooks(emptyStockBook(), [deviceB, aThenB]).server;
  assert.deepEqual(ids(clientA.movements), ids(aThenB.movements));
  assert.deepEqual(ids(clientB.movements), ids(aThenB.movements));
  assert.equal(onHand(clientA.movements, product), 48);
  assert.equal(onHand(clientB.movements, product), 48);
});

test("the same movement id counts once", () => {
  const row = used("send-a", "r6-dry");
  const once = syncStockBooks(emptyStockBook(), [book([row]), book([row])]);
  assert.equal(once.server.movements.length, 1);
  assert.equal(onHand(once.server.movements, "r6-dry"), -1);
  memory();
  appendStoredLedger([row]);
  appendStoredLedger([{ ...row, updatedAt: undefined }]);
  const stored = readStoredLedger().filter((item) => item.id === "send-a");
  assert.equal(stored.length, 1);
  assert.equal(onHand(readStoredLedger(), "r6-dry"), -1);
});

test("a write from a stale copy does not remove a row another tab stored", () => {
  memory();
  const product = "r6-dry";
  writeStoredLedger([opening(product)]);
  const stale = readStoredLedger();
  appendStoredLedger([used("send-b", product)]);
  const saved = commitStoredLedger([...stale, used("send-a", product)]);
  assert.deepEqual(ids(saved.rows.filter((row) => row.type === "Used")), ["send-a", "send-b"]);
  assert.equal(onHand(readStoredLedger(), product), 48);
});

test("uploading the same local stock twice creates no duplicates", () => {
  const product = "r6-dry";
  const lot: Lot = {
    id: "lot-1", productId: product, lotNumber: "R6-1", expiry: null, supplierId: null, locationId: null,
    costTotal: null, costPerUnit: null, receivedQty: 50, unit: "lb", receivedDate: "2026-11-13",
  };
  const bottle = {
    id: product, name: "R6 Dry", brand: "", form: "dry" as const, size: 50, unit: "lb" as const, onHand: 1,
    analysis: { N: 10, P: 0, K: 0, Ca: 0, Mg: 0, S: 0, Zn: 0, B: 0, Mn: 0, Fe: 0, Cu: 0 },
    density: null, notes: "Route: soil", sample: false, updatedAt: "2026-11-13T00:00:00.000Z",
  } satisfies StockBottle;
  const local: StockBook = { movements: [opening(product), used("send-a", product)], lots: [lot], bottles: [bottle] };
  const first = syncStockBooks(emptyStockBook(), [local]).server;
  const second = syncStockBooks(first, [local]).server;
  assert.equal(second.movements.length, first.movements.length);
  assert.equal(second.lots.length, 1);
  assert.equal(second.bottles.length, 1);
  assert.equal(onHand(second.movements, product), 49);
});

test("device A offline and device B online both land after sync", () => {
  const product = "r6-dry";
  const shared = book([opening(product)]);
  const server = syncStockBooks(emptyStockBook(), [shared]).server;
  const offlineA = book([...server.movements, used("send-a", product)]);
  const onlineB = book([...server.movements, used("send-b", product)]);
  const afterB = syncStockBooks(server, [onlineB]).server;
  const afterBoth = syncStockBooks(afterB, [offlineA]).server;
  assert.deepEqual(afterBoth.movements.filter((row) => row.type === "Used").map((row) => row.id).sort(), ["send-a", "send-b"]);
  assert.equal(onHand(afterBoth.movements, product), 48);
  const backA = syncStockBooks(emptyStockBook(), [offlineA, afterBoth]).server;
  const backB = syncStockBooks(emptyStockBook(), [onlineB, afterBoth]).server;
  assert.equal(onHand(backA.movements, product), 48);
  assert.equal(onHand(backB.movements, product), 48);
});

test("apply this picks broadcast, fertigation, foliar, or the current route", () => {
  resetApplyDraft();
  writeApplyDraft({ token: 1, fieldId: "f", loaded: [], method: "fertigation", whole: true, picked: [], wholeForced: false });
  queueApplyProduct({ id: "dry", route: "soil", form: "dry" });
  assert.equal(readApplyDraft().method, "broadcast");
  queueApplyProduct({ id: "liquid", route: "soil", form: "liquid" });
  assert.equal(readApplyDraft().method, "fertigation");
  queueApplyProduct({ id: "leaf", route: "foliar", form: "dry" });
  assert.equal(readApplyDraft().method, "foliar");
  writeApplyDraft({ ...readApplyDraft(), method: "broadcast" });
  queueApplyProduct({ id: "plain", route: null });
  assert.equal(readApplyDraft().method, "broadcast");
  const app = read("../../components/field/field-app.tsx");
  assert.match(app, /queueApplyProduct\(\{ id: item\.productId, route: usualRoute\(bottle\?\.notes\), form: bottle\?\.form === "dry" \|\| bottle\?\.form === "liquid" \? bottle\.form : null \}\)/);
  resetApplyDraft();
});

test("coverage uses plan display rounding and says Covers all when supply meets left", () => {
  assert.equal(coverLine({ nutrient: "P", shown: 0.3496, left: 0.495868 }), "Covers 0.35 of 0.50 lb P");
  assert.equal(coverRowText({ nutrient: "P", shown: 0.3496, left: 0.495868 }), "0.35 of 0.50 lb");
  assert.equal(coverLine({ nutrient: "N", shown: 2.25, left: 2.25 }), "Covers all 2.25 lb N left");
  assert.equal(coverRowText({ nutrient: "N", shown: 2.25, left: 2.25 }), "All 2.25 lb");
  const shown = supplyLineShown({ form: "dry", unit: "lb", density: null, analysis: { N: 8, P: 0.874, K: 4.98 }, pkBasis: "elemental" });
  assert.match(shown ?? "", /0\.01 lb P/);
  assert.doesNotMatch(shown ?? "", /0\.00874/);
  const exact = supplyLine({ form: "dry", unit: "lb", density: null, analysis: { N: 8, P: 0.874, K: 4.98 }, pkBasis: "elemental" });
  assert.match(exact ?? "", /0\.00874 lb P/);
});

test("receive needs only product and amount, and a lot with no expiry is drawn last", () => {
  const receive = read("../../components/stock/ReceiveSheet.tsx");
  const missing = receive.slice(receive.indexOf("function missingFields"), receive.indexOf("function submit"));
  assert.match(missing, /"product"/);
  assert.match(missing, /"amount"/);
  assert.doesNotMatch(missing, /location|lot|expiry/);
  assert.match(receive, /error\.startsWith\("Missing:"\)/);
  assert.match(receive, /setError\(missing\.length \? `Missing: \$\{missing\.join\(", "\)\}\.` : ""\)/);
  assert.doesNotMatch(receive, /Missing: location/);
  const lots: Lot[] = [
    { id: "dated", productId: "p", lotNumber: "A", expiry: "2028-12-01", supplierId: null, locationId: null, costTotal: null, costPerUnit: null, receivedQty: 5, unit: "lb", receivedDate: "2026-11-13" },
    { id: "open", productId: "p", lotNumber: "B", expiry: null, supplierId: null, locationId: null, costTotal: null, costPerUnit: null, receivedQty: 5, unit: "lb", receivedDate: "2026-11-13" },
  ];
  const movements: Movement[] = [
    { id: "r1", productId: "p", type: "Received", quantity: 5, unit: "lb", date: "2026-11-13", lotId: "dated" },
    { id: "r2", productId: "p", type: "Received", quantity: 5, unit: "lb", date: "2026-11-13", lotId: "open" },
  ];
  const draw = allocateFEFO("p", 6, "lb", "send", lots, movements);
  assert.deepEqual(draw.movements.map((row) => row.lotId), ["dated", "open"]);
});

test("set P and K shows only when P or K is above 0 and the basis is unknown", () => {
  const sheet = read("../../components/stock/ProductLotsSheet.tsx");
  assert.match(sheet, /Set P and K/);
  assert.match(sheet, /\(bottle\.analysis\.P \?\? 0\) > 0 \|\| \(bottle\.analysis\.K \?\? 0\) > 0/);
  assert.match(sheet, /basisForProduct\(bottle\.pkBasis\) === "unknown"/);
  const product = { form: "dry" as const, unit: "lb", density: null, analysis: { P: 2, K: 6 }, pkBasis: undefined };
  assert.equal(coverageRows(product, 10, { P: 2, K: 2 }, "soil"), null);
  const known = coverageRows({ ...product, pkBasis: "elemental" }, 10, { P: 2, K: 2 }, "soil");
  assert.deepEqual(known?.map((row) => row.nutrient), ["P", "K"]);
  const nitrogenOnly = { form: "dry" as const, unit: "lb", density: null, analysis: { N: 10, P: 0, K: 0 }, pkBasis: undefined };
  assert.equal(coverageRows(nitrogenOnly, 10, { N: 1 }, "soil")?.[0]?.nutrient, "N");
});

test("sheets clear the tab bar and a tab change closes the item sheet", () => {
  const sheet = read("../../components/stock/ProductLotsSheet.tsx");
  const css = read("../../stock-cabinets.css");
  const app = read("../../components/field/field-app.tsx");
  assert.match(sheet, /className="sheet-clear"/);
  assert.match(sheet, /className="sheet-foot"/);
  assert.match(sheet, />Back</);
  assert.match(sheet, />Save</);
  assert.match(css, /\.sheet-clear \{[^}]*z-index:\s*70/);
  assert.match(css, /env\(safe-area-inset-bottom/);
  assert.match(app, /if \(tab !== "stock"\) \{\s*setStockProductId\(null\);\s*setStockEdit\(null\);\s*\}/);
});

test("shipped stock copy has the new strings and not the retired ones", () => {
  const shipped = [
    "../../components/field/tips-sheet.tsx",
    "../../components/stock/ProductLotsSheet.tsx",
    "../../components/stock/StockCabinets.tsx",
    "../../components/stock/ReceiveSheet.tsx",
    "../../components/apply/ApplyComposer.tsx",
    "../../components/field/field-app.tsx",
    "../field/stock-cover.ts",
  ].map(read).join("\n");
  for (const text of ["+ Receive", "Covers all", "Set P and K", "Photo"]) assert.equal(shipped.includes(text), true);
  for (const text of ["+ Add bottle", "scan a barcode", "Snap your bottle"]) assert.equal(shipped.includes(text), false);
  const app = read("../../components/field/field-app.tsx");
  assert.doesNotMatch(app, /StockScreen|stock-screen/);
  assert.match(app, /appendStoredLedger\(/);
  assert.match(app, /syncStock\(/);
  const server = read("../stock/stock-sync.ts");
  const migration = read("../../../migrations/0014_stock_sync.sql");
  assert.match(migration, /create table if not exists stock_records/);
  assert.match(server, /stock_records\.updated_at < excluded\.updated_at/);
  assert.match(app, /from another device/);
  assert.match(app, /a look/);
});
