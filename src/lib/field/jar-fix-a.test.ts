import assert from "node:assert/strict";
import test from "node:test";
import { activeVarietals } from "./doc.ts";
import { makeSample } from "./sample.ts";
import { readBook, seedSample } from "./soil-status.ts";
import { soilFacts } from "./soil-unit.ts";

const TODAY = "2026-11-02";

function stubWindow() {
  const store = new Map<string, string>();
  globalThis.window = {
    localStorage: {
      getItem: (key: string) => (store.has(key) ? store.get(key)! : null),
      setItem: (key: string, value: string) => { store.set(key, String(value)); },
      removeItem: (key: string) => { store.delete(key); },
      clear: () => { store.clear(); },
    },
    dispatchEvent: () => true,
  } as unknown as Window & typeof globalThis;
}

test("JAR-FIX-A: a saved 100% sand jar in any zone beats the seeded sample lab", () => {
  stubWindow();
  const doc = makeSample();
  seedSample(doc.id, TODAY);
  const book = readBook();
  const zone = activeVarietals(doc)[0].id;
  assert.equal(soilFacts(doc, book, "", TODAY, []).texture?.name, "Clay loam");
  book.results = [...(book.results ?? []), { id: "jar-a", fieldId: doc.id, zoneId: zone, test: "jar", date: TODAY, method: "Kit", sand: 100, silt: 0, clay: 0, texture: "Sand" }];
  const field = soilFacts(doc, book, "", TODAY, []).texture;
  assert.equal(field?.name, "Sand");
  assert.equal(field?.source, "jar");
  assert.equal(soilFacts(doc, book, zone, TODAY, []).texture?.name, "Sand");
  const older = { ...book, results: book.results.map((row) => (row.id === "jar-a" ? { ...row, date: "2026-10-01" } : row)) };
  assert.equal(soilFacts(doc, older, "", TODAY, []).texture?.name, "Sand");
});
