import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { makeSample } from "./sample.ts";
import { soilFacts } from "./soil-unit.ts";

const SCREEN = new URL("../../components/field/soil-screen.tsx", import.meta.url);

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

test("JAR-FIX-B: overview says Structure looks good only when this scope has a texture", () => {
  const screen = readFileSync(SCREEN, "utf8");
  const overview = screen.slice(screen.indexOf("function CondOverview("), screen.indexOf("function textureLayers("));
  assert.equal(overview.includes('{props.cond.length === 0 && props.flags.length === 0 ? (props.textured ? <p className="sl-cov-good"><b>✓</b> Structure looks good</p> : <p className="sl-cov-good">No texture yet</p>) : props.cond.map('), true);
  assert.equal(screen.split("<CondOverview cond={cond} textured={facts.texture != null} flags={flagMsgs} onSection={setSection} />").length - 1, 1);
  assert.equal(screen.split("Structure looks good").length - 1, 2);
  stubWindow();
  const doc = makeSample();
  const empty = { readings: [], tests: [], notes: [], dismissed: [], labs: [], runs: [], results: [] };
  assert.equal(soilFacts(doc, empty, "", "2026-11-02", []).texture, null);
  const jar = { ...empty, results: [{ id: "j", fieldId: doc.id, zoneId: "", test: "jar" as const, date: "2026-11-02", method: "Kit" as const, sand: 100, silt: 0, clay: 0, texture: "Sand" }] };
  assert.equal(soilFacts(doc, jar, "", "2026-11-02", []).texture?.source, "jar");
});
