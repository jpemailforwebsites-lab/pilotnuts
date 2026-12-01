import assert from "node:assert/strict";
import test from "node:test";
import { blankField } from "./doc.ts";
import { saveReport, type LabReport } from "./plan-evidence.ts";
import { freshVarietal } from "./season.ts";
import { stageCard } from "./season-plan.ts";
import type { FieldDoc, Op } from "./types.ts";
import { applyOp } from "./ops.ts";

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
}

function step(doc: FieldDoc | null, op: Op): FieldDoc {
  const next = applyOp(doc, op);
  if (!next.ok) throw new Error(`${op.type}: ${next.reason}`);
  return next.doc;
}

function wineField(uses: ("wine" | "table")[] = ["wine"]): FieldDoc {
  const seed = blankField({
    id: "f", name: "Block", rows: 2, vinesPerRow: 2, vineFt: 6, rowFt: 10, headlandFt: 0,
    lat: 33.4, lon: -112, weatherZip: "85001", now: "2026-06-01T12:00:00.000Z",
  });
  seed.acresOverride = 1.82;
  let doc = step(null, { id: "create", fieldId: "f", type: "field.create", doc: seed, baseVersion: 0 });
  uses.forEach((use, index) => {
    const id = `v${index}`;
    doc = step(doc, {
      id: `va-${id}`, fieldId: "f", type: "varietal.create", baseVersion: 0,
      varietal: freshVarietal({ id, name: use === "table" ? "Thompson" : "Cabernet", color: "#7a1f2b", use }),
      cells: [{ r: 1, v: index + 1, before: "" }],
    });
  });
  return doc;
}

function petiole(id: string, nutrient: string, value: string): LabReport {
  return {
    id, fieldId: "f", scopeId: "field", kind: "tissue", tissue: "petiole", timing: "bloom", date: "2026-05-20",
    lab: "Lab", method: "", depth: "", fileName: "", fileData: "", savedAt: "2026-05-20T00:00:00.000Z",
    results: [{ nutrient, value, unit: "ppm" }],
  };
}

function lines(doc: FieldDoc, stage: string) {
  const card = stageCard(doc, 2026, stage);
  assert.ok(card);
  return card;
}

test("stage check memos for a wine field with a low zinc petiole", () => {
  memory();
  const doc = wineField();
  saveReport(petiole("zn", "Zn", "10"));
  const expectStage = (stage: string, header: string | null, focus: number, memos: string[]) => {
    const card = lines(doc, stage);
    assert.equal(card.header, header, stage);
    assert.equal(card.focus, focus, stage);
    assert.deepEqual(card.rows.map((row) => row.memo), memos, stage);
  };
  expectStage("Dormant", null, 2, [
    "Leaves off · N would wash out",
    "Leaves off · no leaves to take it up",
    "Skip", // QF-6: P, K, and Mg are not needed without a saved yield
    "Skip",
    "Skip",
    "Skip",
    "Skip",
    "nothing due",
  ]);
  expectStage("Budbreak", null, 1, [
    "Early · roots not active yet",
    "Needed · next Shoot",
    "Skip",
    "Skip",
    "Skip",
    "Skip",
    "Skip",
    "nothing due",
  ]);
  expectStage("Shoot", null, 2, [
    "Needed · Good time",
    "Needed · Spray now · 2 weeks before bloom",
    "Skip · Spring fever, wait",
    "Skip",
    "Skip",
    "Skip",
    "Skip",
    "nothing due",
  ]);
  const shootK = lines(doc, "Shoot").rows.find((row) => row.nutrient === "K")!;
  assert.equal(shootK.tip, null); // QF-6: the tip is folded into the Skip line
  expectStage("Bloom", "Petiole test now · before any sprays", 2, [
    "Needed · Good time",
    "Needed · Spray now · around bloom",
    "Skip",
    "Skip",
    "Skip",
    "Skip",
    "Skip",
    "nothing due",
  ]);
  expectStage("Set", null, 2, [
    "Needed · Good time",
    "Needed · Spray now · 2 weeks after bloom",
    "Skip · Scout shot berries",
    "Skip",
    "Skip",
    "Skip",
    "Skip",
    "nothing due",
  ]);
  expectStage("Lag", null, 1, [
    "Needed · Good time",
    "Needed · next Shoot",
    "Skip · Scout red basal leaves",
    "Skip · Scout leaf edges",
    "Skip · Scout basal leaves",
    "Skip",
    "Skip",
    "nothing due",
  ]);
  const ver = lines(doc, "Veraison");
  assert.equal(ver.header, "Leaf test now");
  assert.equal(ver.focus, 1);
  assert.deepEqual(ver.rows.map((row) => row.memo), [
    "Late · ripening starts",
    "Needed · next Shoot",
    "Skip · Scout basal leaves",
    "Skip",
    "Skip",
    "Skip",
    "Skip",
    "nothing due",
  ]);
  assert.equal(ver.rows.find((row) => row.nutrient === "N")?.foliar, "urea spray can lift juice N");
  assert.equal(ver.rows.find((row) => row.nutrient === "N")?.tip, null);
  expectStage("Harvest", "Juice N test before picking", 1, [
    "Late · wait for after harvest",
    "Needed · next Shoot",
    "Skip · Map weak K spots",
    "Skip · Map, don't treat",
    "Skip",
    "Skip",
    "Skip",
    "nothing due",
  ]);
  assert.equal(lines(doc, "Harvest").rows.find((row) => row.nutrient === "K")?.tip, null); // QF-6
  expectStage("Post", null, 1, [
    "Needed · Good time · while leaves are green",
    "Needed · next Shoot",
    "Skip",
    "Skip",
    "Skip",
    "Skip",
    "Skip",
    "nothing due",
  ]);
});

test("a stored table use keeps the wine stage lines", () => {
  memory();
  const mixed = wineField(["wine", "table"]);
  const wine = wineField(["wine", "table"]);
  wine.varietals = wine.varietals.map((item) => ({ ...item, use: "wine" as const }));
  saveReport(petiole("zn", "Zn", "10"));
  const ver = lines(mixed, "Veraison");
  const wineVer = lines(wine, "Veraison");
  const n = ver.rows.find((row) => row.nutrient === "N")!;
  const wineN = wineVer.rows.find((row) => row.nutrient === "N")!;
  assert.equal(n.memo, wineN.memo);
  assert.equal(n.foliar, "urea spray can lift juice N");
  assert.equal(n.tip, null);
  assert.equal(lines(mixed, "Harvest").header, "Juice N test before picking");
  assert.equal(lines(wine, "Harvest").header, "Juice N test before picking");
  for (const stage of ["Set", "Lag"] as const) {
    const memo = lines(mixed, stage).rows.find((row) => row.nutrient === "Ca")?.memo ?? "";
    const wineMemo = lines(wine, stage).rows.find((row) => row.nutrient === "Ca")?.memo ?? "";
    assert.equal(memo, wineMemo);
    assert.doesNotMatch(memo, /cluster Ca sprays/);
  }
  assert.doesNotMatch(JSON.stringify(ver), /stop N soon/);

  memory();
  const table = wineField(["table"]);
  const onlyWine = wineField(["wine"]);
  const tableN = lines(table, "Veraison").rows.find((row) => row.nutrient === "N")!;
  const onlyN = lines(onlyWine, "Veraison").rows.find((row) => row.nutrient === "N")!;
  assert.equal(tableN.memo, onlyN.memo);
  assert.equal(tableN.foliar, "urea spray can lift juice N");
  assert.equal(tableN.tip, null);
  assert.equal(lines(table, "Harvest").header, "Juice N test before picking");
});

test("a low boron petiole and dropping zinc follow the test-only rules", () => {
  memory();
  const doc = wineField();
  const zinc = lines(doc, "Set").rows.find((row) => row.nutrient === "Zn")!;
  assert.equal(zinc.memo, "Skip · Scout shot berries");
  saveReport(petiole("b", "B", "10"));
  assert.equal(lines(doc, "Dormant").rows.find((row) => row.nutrient === "B")?.memo, "Needed · Good time · soluble B, before budbreak");
  assert.equal(lines(doc, "Shoot").rows.find((row) => row.nutrient === "B")?.memo, "Needed · Spray now · 2 weeks before bloom");
  assert.equal(lines(doc, "Lag").rows.find((row) => row.nutrient === "B")?.memo, "Needed · next Dormant");
});
