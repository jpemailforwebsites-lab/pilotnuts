import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { MACRO, MICRO, type Nutrient } from "./budget.ts";
import { capBlocksSend } from "./caps.ts";
import { blankField } from "./doc.ts";
import { seasonAcreLines } from "./nutrient-ledger.ts";
import { applyOp } from "./ops.ts";
import { DISPLAY_STAGES, type DisplayStage } from "./phenology.ts";
import { saveReport, type LabReport } from "./plan-evidence.ts";
import { freshVarietal } from "./season.ts";
import { applyCue, seasonTable } from "./season-plan.ts";
import type { FieldDoc, Op } from "./types.ts";
import {
  collapsedCue,
  coldSite,
  foliarRowVisible,
  foliarWindow,
  FOLIAR_GAPS,
  FOLIAR_WINDOWS,
  fullSource,
  petioleSays,
  sourceButton,
  type WindowState,
} from "./foliar-windows.ts";

const NUTRIENTS = [...MACRO, ...MICRO] as const;

const STATE: Record<Nutrient, Partial<Record<DisplayStage, WindowState | null>>> = {
  N: { Dormant: "Avoid", Budbreak: "Caution", Shoot: "Open", Bloom: "Caution", Set: "Open", Lag: "Open", Veraison: "Caution", Harvest: "Avoid", Post: "Open" },
  P: { Dormant: "Avoid", Budbreak: "Caution", Shoot: "Open", Bloom: "Open", Set: "Open", Lag: "Open", Veraison: "Open", Harvest: null, Post: null },
  K: { Dormant: "Avoid", Budbreak: "Caution", Shoot: "Open", Bloom: "Open", Set: "Open", Lag: "Caution", Veraison: "Caution", Harvest: "Caution", Post: "Open" },
  Ca: { Dormant: "Avoid", Budbreak: "Open", Shoot: "Open", Bloom: null, Set: null, Lag: null, Veraison: null, Harvest: null, Post: null },
  Mg: { Dormant: "Avoid", Budbreak: "Open", Shoot: "Open", Bloom: "Open", Set: "Open", Lag: "Open", Veraison: "Open", Harvest: "Caution", Post: null },
  S: { Dormant: "Avoid", Budbreak: null, Shoot: "Open", Bloom: "Open", Set: "Open", Lag: "Open", Veraison: "Open", Harvest: "Avoid", Post: "Open" },
  B: { Dormant: "Avoid", Budbreak: "Caution", Shoot: "Open", Bloom: "Open", Set: "Caution", Lag: "Caution", Veraison: "Caution", Harvest: "Avoid", Post: "Open" },
  Zn: { Dormant: "Avoid", Budbreak: "Caution", Shoot: "Open", Bloom: "Open", Set: "Open", Lag: "Caution", Veraison: "Caution", Harvest: "Caution", Post: null },
  Mn: { Dormant: "Avoid", Budbreak: "Caution", Shoot: "Open", Bloom: "Open", Set: "Caution", Lag: "Caution", Veraison: null, Harvest: null, Post: null },
  Fe: { Dormant: "Avoid", Budbreak: "Caution", Shoot: "Open", Bloom: "Caution", Set: "Open", Lag: "Caution", Veraison: "Caution", Harvest: "Caution", Post: null },
  Cu: { Dormant: "Avoid", Budbreak: null, Shoot: null, Bloom: "Open", Set: "Open", Lag: "Caution", Veraison: "Caution", Harvest: "Avoid", Post: null },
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
  Object.defineProperty(globalThis, "window", { value: { localStorage, dispatchEvent: () => true }, configurable: true });
}

function step(doc: FieldDoc | null, op: Op): FieldDoc {
  const next = applyOp(doc, op);
  if (!next.ok) throw new Error(`${op.type}: ${next.reason}`);
  return next.doc;
}

function wineField(): FieldDoc {
  const seed = blankField({
    id: "f", name: "Block", rows: 2, vinesPerRow: 4, vineFt: 6, rowFt: 5, headlandFt: 0,
    lat: 33.4, lon: -112, weatherZip: "85001", now: "2026-06-01T12:00:00.000Z",
  });
  seed.acresOverride = 1.82;
  let doc = step(null, { id: "create", fieldId: "f", type: "field.create", doc: seed, baseVersion: 0 });
  doc = step(doc, {
    id: "va", fieldId: "f", type: "varietal.create", baseVersion: 0,
    varietal: freshVarietal({ id: "v0", name: "Cabernet", color: "#7a1f2b", use: "wine" }),
    cells: [{ r: 1, v: 1, before: "" }],
  });
  return doc;
}

function snap(doc: FieldDoc) {
  const table = seasonTable(doc, "field", 2026).map((row) => ({
    nutrient: row.nutrient,
    plannedLb: row.plannedLb,
    appliedLb: row.appliedLb,
    leftLb: row.leftLb,
    lbPerAc: row.plan.lbPerAc,
    level: row.plan.level,
    from: row.plan.from,
  }));
  const lines = seasonAcreLines(doc, "soil", "field", 2026).map((row) => ({
    nutrient: row.nutrient, planned: row.planned, applied: row.applied, left: row.left,
  }));
  const cues = DISPLAY_STAGES.flatMap((stage) => (["soil", "foliar"] as const).flatMap((route) => NUTRIENTS.map((nutrient) => {
    const cue = applyCue(doc, "field", 2026, nutrient, route, stage);
    return { stage, route, nutrient, line: cue.line, tag: cue.tag?.word ?? null, trail: cue.tag?.trail ?? null };
  })));
  return { table, lines, cues, send: capBlocksSend() };
}

function touchWindows() {
  for (const nutrient of NUTRIENTS) {
    for (const stage of DISPLAY_STAGES) {
      foliarWindow(nutrient, stage, false);
      foliarWindow(nutrient, stage, true);
    }
  }
}

test("every foliar cell has the stated window, and a missing source has no state word", () => {
  for (const nutrient of NUTRIENTS) {
    for (const stage of DISPLAY_STAGES) {
      const expected = STATE[nutrient][stage] ?? null;
      const got = foliarWindow(nutrient, stage, false);
      assert.equal(got?.state ?? null, expected, `${nutrient} ${stage}`);
      if (expected == null && !FOLIAR_GAPS[nutrient]?.[stage]) assert.equal(got, null, `${nutrient} ${stage} missing`);
      const word = collapsedCue("Skip", got?.state ?? null);
      if (expected == null) assert.equal(word, "Skip");
      else assert.equal(word, `Skip - ${expected}`);
    }
    assert.equal(foliarWindow(nutrient, "Dormant", false)?.state, "Avoid");
  }
  assert.equal(foliarWindow("Cu", "Budbreak", false)?.state, null);
  assert.match(foliarWindow("Cu", "Budbreak", false)?.low ?? "", /Small leaves/);
  assert.equal(foliarWindow("Cu", "Shoot", false)?.state, null);
  assert.equal(FOLIAR_WINDOWS.Cu.Budbreak, undefined);
  assert.equal(FOLIAR_WINDOWS.P.Harvest, undefined);
  assert.equal(FOLIAR_WINDOWS.P.Post, undefined);
});

test("corrected windows: K veraison, N post, boron set, shoot, and post", () => {
  const k = foliarWindow("K", "Veraison", false);
  assert.equal(k?.state, "Caution");
  assert.equal(k?.reason, "Extra K can raise juice pH and dull red color. WSU: no K after veraison starts.");
  const open = foliarWindow("N", "Post", false);
  assert.equal(open?.state, "Open");
  assert.match(open?.shown ?? "", /Stop once leaves have dropped\./);
  assert.equal(coldSite({ weatherBook: { frostNotes: [], winklerContext: "" }, scouts: [] }), false);
  const cold = foliarWindow("N", "Post", true);
  assert.equal(cold?.state, "Caution");
  assert.equal(cold?.reason, open?.reason);
  assert.equal(cold?.shown, open?.reason);
  assert.doesNotMatch(cold?.shown ?? "", /Stop once leaves have dropped/);
  assert.equal(coldSite({ weatherBook: { frostNotes: [{ id: "n" }], winklerContext: "" } }), true);
  assert.equal(coldSite({ scouts: [{ kind: "frost" }] }), true);
  assert.equal(coldSite({ weatherBook: { frostNotes: [], winklerContext: "High site. Frost starts at 36 °F because nights run colder." } }), true);
  assert.equal(coldSite({ weatherBook: { frostNotes: [], winklerContext: "Low desert site." } }), false);
  const set = foliarWindow("B", "Set", false);
  assert.equal(set?.state, "Caution");
  assert.match(set?.reason ?? "", /Fall is the safer pass/);
  assert.equal(foliarWindow("B", "Shoot", false)?.state, "Open");
  assert.equal(foliarWindow("B", "Post", false)?.state, "Open");
  assert.match(foliarWindow("B", "Post", false)?.shown ?? "", /Stop once leaves have dropped\./);
});

test("open post cells say to stop once the leaves have dropped", () => {
  for (const nutrient of NUTRIENTS) {
    const cell = FOLIAR_WINDOWS[nutrient].Post;
    if (cell?.state !== "Open") continue;
    const shown = foliarWindow(nutrient, "Post", false);
    assert.match(shown?.shown ?? "", /Stop once leaves have dropped\./, nutrient);
    assert.equal(shown?.state, "Open");
  }
});

test("the test line follows the petiole band and does not invent one", () => {
  assert.equal(petioleSays([], 2026, 33.4, "B"), "Not recommended without a petiole.");
  const low: LabReport = {
    id: "b", fieldId: "f", scopeId: "field", kind: "tissue", tissue: "petiole", timing: "bloom",
    date: "2026-05-20", lab: "Lab", method: "", depth: "", fileName: "", fileData: "",
    savedAt: "2026-05-20T00:00:00.000Z", results: [{ nutrient: "B", value: "10", unit: "ppm" }],
  };
  assert.equal(petioleSays([low], 2026, 33.4, "B"), "Petiole says Low");
  assert.equal(petioleSays([low], 2026, 33.4, "S"), "Not recommended without a petiole.");
});

test("sulfur, manganese, copper, and iron are window rows only where a state exists", () => {
  for (const nutrient of ["S", "Mn", "Cu", "Fe"] as const) {
    for (const stage of DISPLAY_STAGES) {
      const win = foliarWindow(nutrient, stage, false);
      const kind = foliarRowVisible({ rate: false, lowTest: false, state: win?.state ?? null });
      if (win?.state) assert.equal(kind, "window", `${nutrient} ${stage}`);
      else assert.equal(kind, "hidden", `${nutrient} ${stage}`);
    }
  }
  assert.equal(foliarRowVisible({ rate: true, lowTest: false, state: null }), "kept");
  assert.equal(foliarRowVisible({ rate: false, lowTest: true, state: null }), "kept");
  assert.equal(collapsedCue("Skip", null), "Skip");
});

test("previewing a stage changes the window and does not change the budget or Send", () => {
  memory();
  const doc = wineField();
  const before = snap(doc);
  touchWindows();
  assert.deepEqual(snap(doc), before);
  assert.notEqual(foliarWindow("N", "Shoot", false)?.state, foliarWindow("N", "Bloom", false)?.state);
  assert.equal(foliarWindow("N", "Shoot", false)?.state, "Open");
  assert.equal(foliarWindow("N", "Bloom", false)?.state, "Caution");
  saveReport({
    id: "low-b", fieldId: "f", scopeId: "field", kind: "tissue", tissue: "petiole", timing: "bloom",
    date: "2026-05-20", lab: "Lab", method: "", depth: "", fileName: "", fileData: "",
    savedAt: "2026-05-20T00:00:00.000Z", results: [{ nutrient: "B", value: "10", unit: "ppm" }],
  });
  const withPetiole = snap(doc);
  assert.notDeepEqual(withPetiole, before);
  touchWindows();
  assert.deepEqual(snap(doc), withPetiole);
  assert.equal(capBlocksSend(), false);
  const apply = readFileSync(new URL("../../components/apply/FoliarBudget.tsx", import.meta.url), "utf8");
  const composer = readFileSync(new URL("../../components/apply/ApplyComposer.tsx", import.meta.url), "utf8");
  assert.match(apply, /foliarWindow\(nutrient, props\.viewed, cold\)/);
  assert.match(apply, /foliarRowVisible/);
  assert.match(composer, /setLooking\(\(current\)/);
  assert.doesNotMatch(composer.slice(composer.indexOf("function onView"), composer.indexOf("function onView") + 280), /type: "field\.meta"|advanceStage|setStage/);
});

test("advice numbers are only the ones the cited sources name", () => {
  const allow = [/2-3 weeks/g, /4-6 leaves/g, /32 C/g, /70%/g, /30 days/g, /12 weeks/g, /2 weeks/g, /6\.5/g, /0-day/g];
  for (const nutrient of NUTRIENTS) {
    for (const stage of DISPLAY_STAGES) {
      const win = foliarWindow(nutrient, stage, false);
      if (!win) continue;
      let text = `${win.reason} ${win.low}`;
      for (const pattern of allow) text = text.replace(pattern, "");
      assert.doesNotMatch(text, /\d/, `${nutrient} ${stage}: ${text}`);
      for (const token of win.src) assert.match(fullSource(token), /[A-Za-z]/, token);
    }
  }
  assert.equal(sourceButton(["WSU EM111E", "UC NG4-96"]), "WSU - UC >");
  const file = readFileSync(new URL("./foliar-windows.ts", import.meta.url), "utf8");
  for (const name of [
    "UC NG4-96 Peacock, Christensen, Hirschfelt, N fertilization BMPs",
    "Christensen NG6-94 Foliar Fertilization of Grapevines",
    "UC 2006 Christensen, Beede, Peacock, California Agriculture 60(2):100-103",
    "UC raisin ch.14 Christensen and Peacock, UC ANR 3393",
    "WSU EM111E Vineyard Nutrient Management in Washington State (T = table)",
    "OSU Skinkis and Schreiner, Monitoring vineyard nutrition",
    "TAMU EHT-143 Nitrogen Management in Vineyards",
    "Kocide 3000 EPA label (Reg. 91411-2, 2016)",
    "Hannam et al. 2014 AJEV 65:89",
  ]) assert.ok(file.includes(name), name);
});
