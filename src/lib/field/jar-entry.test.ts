import assert from "node:assert/strict";
import test from "node:test";
import { jarDraft, jarTextureRecord, layerPercents, saveJarDraft, type JarDraft } from "./plan-evidence.ts";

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
    value: { localStorage, dispatchEvent: () => true },
    configurable: true,
  });
}

test("percent entry classifies the same as the same proportions in a layer unit", () => {
  const percents = layerPercents("40", "40", "20");
  const layers = layerPercents("4", "4", "2");
  assert.equal(percents.ok, true);
  assert.equal(layers.ok, true);
  if (!percents.ok || !layers.ok) return;
  assert.equal(percents.texture, "Loam");
  assert.equal(layers.texture, percents.texture);
  assert.equal(layers.sand, percents.sand);
  assert.equal(layers.silt, percents.silt);
  assert.equal(layers.clay, percents.clay);
  const zero = layerPercents("0", "0", "0");
  assert.equal(zero.ok, false);
  if (!zero.ok) assert.equal(zero.reason, "The layers need a total above zero.");
});

test("a direct jar save writes status saved and replaces a waiting draft for that scope", () => {
  memory();
  const waiting: JarDraft = {
    fieldId: "f",
    scopeId: "field",
    unit: "cm",
    sand: "1",
    silt: "1",
    clay: "1",
    note: "left alone until save",
    started: "2026-01-01",
    clear: false,
    status: "waiting",
  };
  saveJarDraft(waiting);
  assert.equal(jarDraft("f", "field")?.status, "waiting");
  const built = jarTextureRecord({
    fieldId: "f",
    scopeId: "field",
    unit: "%",
    sand: "40",
    silt: "40",
    clay: "20",
    note: "",
    today: "2026-11-11",
  });
  assert.equal(built.ok, true);
  if (!built.ok) return;
  assert.equal(built.draft.status, "saved");
  assert.equal(built.draft.texture, "Loam");
  assert.equal(built.draft.unit, "%");
  assert.equal(built.draft.started, "2026-11-11");
  assert.equal(built.draft.clear, true);
  saveJarDraft(built.draft);
  const stored = jarDraft("f", "field");
  assert.equal(stored?.status, "saved");
  assert.equal(stored?.texture, "Loam");
  assert.equal(stored?.started, "2026-11-11");
});
