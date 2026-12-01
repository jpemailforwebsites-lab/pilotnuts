import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { broadcastTips } from "./broadcast-rows.ts";
import { makeBlockSample } from "./sample.ts";
import { readBook, seedSample } from "./soil-status.ts";
import { conditioningPlan, soilFacts } from "./soil-unit.ts";

const SCREEN = new URL("../../components/field/soil-screen.tsx", import.meta.url);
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

test("COND-AGREE: a 100% sand jar on the sample field lists compost on the overview", () => {
  stubWindow();
  const doc = makeBlockSample(`${TODAY}T12:00:00.000Z`);
  assert.equal(doc.property, "Sample data");
  seedSample(doc.id, TODAY);
  const book = readBook();
  book.results = [...(book.results ?? []), {
    id: "jar-sand",
    fieldId: doc.id,
    zoneId: "",
    test: "jar",
    date: TODAY,
    method: "Kit",
    sand: 100,
    silt: 0,
    clay: 0,
    texture: "Sand",
  }];
  const facts = soilFacts(doc, book, "", TODAY, []);
  const plan = conditioningPlan(facts);
  assert.equal(plan.locked, false);
  if (plan.locked) return;
  const cond = broadcastTips(plan.broadcast, book.dismissed, "").map((item) => ({ id: item.id, title: item.name }));
  const engine = broadcastTips(plan.broadcast, book.dismissed, "");
  assert.deepEqual(cond.map((item) => item.id), engine.map((item) => item.id));
  assert.ok(cond.length > 0);
  assert.equal(cond.some((item) => item.title === "Compost"), true);
  const shown = cond.length === 0 ? (facts.texture != null ? "Structure looks good" : "No texture yet") : cond.map((item) => item.title).join(" · ");
  assert.equal(shown.includes("Structure looks good"), false);

  const screen = readFileSync(SCREEN, "utf8");
  assert.equal(screen.includes("const cond = condItems(notes)"), false);
  assert.equal(screen.includes("broadcastTips(plan.locked ? [] : plan.broadcast, book.dismissed, zoneId)"), true);
  assert.equal(screen.includes("broadcastTips(props.plan.broadcast, props.book.dismissed, props.zoneId)"), true);
  assert.equal(screen.split("<CondOverview cond={cond} textured={facts.texture != null} flags={flagMsgs} onSection={setSection} />").length - 1, 1);
});
