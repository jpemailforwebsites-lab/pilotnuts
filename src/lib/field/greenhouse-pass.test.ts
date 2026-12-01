import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { GH_STORAGE_KEY, readGreenhouseRaw, restoreGreenhouseRaw } from "../../types/greenhouse.ts";

const site = {
  id: "gh-1",
  name: "North Range",
  type: "Greenhouse",
  houses: [{
    id: "house-1",
    name: "GH1",
    preset: "Racks",
    bays: 2,
    batches: [{ id: "b1", template: "kept-raw", cropLabel: "Pea", seedLot: "PS-104" }],
  }],
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-02T00:00:00.000Z",
};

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
  return store;
}

test("greenhouse backup copies the stored value and does not write the key", () => {
  const store = memory();
  const raw = JSON.stringify([site]);
  store.set(GH_STORAGE_KEY, raw);
  const backup = { greenhouse: readGreenhouseRaw() };
  assert.deepEqual(backup.greenhouse, [site]);
  assert.equal(store.get(GH_STORAGE_KEY), raw);
});

test("restore writes the greenhouse value back unchanged, and a later read does not touch it", () => {
  const store = memory();
  const raw = JSON.stringify([site]);
  store.set(GH_STORAGE_KEY, raw);
  const exported = readGreenhouseRaw();
  store.delete(GH_STORAGE_KEY);
  const restored = restoreGreenhouseRaw(exported);
  assert.deepEqual(restored, [site]);
  assert.deepEqual(JSON.parse(store.get(GH_STORAGE_KEY)!), [site]);
  const after = store.get(GH_STORAGE_KEY);
  assert.deepEqual(readGreenhouseRaw(), [site]);
  assert.equal(store.get(GH_STORAGE_KEY), after);
});

test("restore deep-merges by id and does not drop a site that exists only on this phone", () => {
  const store = memory();
  const localOnly = { id: "local", name: "Old house", type: "Greenhouse", houses: [{ id: "h", bays: 1 }] };
  const shared = { id: "shared", name: "Shared", type: "Greenhouse", houses: [], note: "phone" };
  store.set(GH_STORAGE_KEY, JSON.stringify([localOnly, shared]));
  const restored = restoreGreenhouseRaw([
    { id: "shared", name: "Shared", type: "Greenhouse", houses: [{ id: "h2", bays: 3 }], note: "backup" },
    { id: "incoming", name: "From backup", type: "Greenhouse", houses: [] },
  ]);
  assert.ok(Array.isArray(restored));
  const rows = restored as { id: string; note?: string; houses: unknown[] }[];
  assert.deepEqual(rows.map((row) => row.id), ["local", "shared", "incoming"]);
  assert.equal(rows[1].note, "backup");
  assert.equal(rows[1].houses.length, 1);
  assert.equal(rows[0].houses.length, 1);
});

test("a non-array greenhouse backup does not write or remove the key", () => {
  const store = memory();
  const raw = JSON.stringify([site]);
  store.set(GH_STORAGE_KEY, raw);
  assert.equal(restoreGreenhouseRaw({ id: "nope" }), null);
  assert.equal(restoreGreenhouseRaw(null), null);
  assert.equal(store.get(GH_STORAGE_KEY), raw);
});

test("the app no longer renders greenhouse screens", () => {
  const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
  const app = read("../../components/field/field-app.tsx");
  const book = read("../../components/field/use-book.ts");
  assert.doesNotMatch(app, /Greenhouse canvas|Houses · bays|Microgreens|Rack view|Seed lot|NewSiteSheet|GreenhouseCanvas/);
  assert.match(app, /setSheet\("newfield"\)/);
  assert.doesNotMatch(app, /setSheet\("newsite"\)/);
  assert.match(book, /readGreenhouseRaw\(\)/);
  assert.match(book, /restoreGreenhouseRaw/);
  assert.match(book, /fv\.greenhouse\.v1/);
  assert.doesNotMatch(book, /saveGreenhouseSites|loadGreenhouseSites/);
});
