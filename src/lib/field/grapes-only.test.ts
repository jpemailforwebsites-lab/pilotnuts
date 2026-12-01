import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { blankField, fieldGrapeUse, normalizeDoc } from "./doc.ts";
import { seasonAcreLines, seasonScopeFigures } from "./nutrient-ledger.ts";
import { applyOp } from "./ops.ts";
import { makeBlockSample } from "./sample.ts";
import { freshVarietal, normalizeVarietal } from "./season.ts";
import { planAcres } from "./math.ts";
import { formatPlanShown, scopeCrop, seasonTable } from "./season-plan.ts";
import type { FieldDoc, Op } from "./types.ts";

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

function block(): FieldDoc {
  const seed = blankField({
    id: "g", name: "Block", rows: 2, vinesPerRow: 2, vineFt: 6, rowFt: 10, headlandFt: 0,
    lat: 34, lon: -120, elevationFt: 100, weatherZip: "93446", timezone: "America/Los_Angeles", property: "Ranch", now: "2026-03-01T12:00:00.000Z",
  });
  seed.acresOverride = 1.82;
  let doc = step(null, { id: "create", fieldId: "g", type: "field.create", doc: seed, baseVersion: 0 });
  doc = step(doc, {
    id: "cab", fieldId: "g", type: "varietal.create", baseVersion: 0,
    varietal: freshVarietal({ id: "cab", name: "Cabernet", color: "#7a1f2b", use: "wine" }),
    cells: [{ r: 1, v: 1, before: "" }],
  });
  return doc;
}

test("a wine-only block keeps the starter plan", () => {
  const doc = makeBlockSample("2026-11-11T12:00:00.000Z");
  const row = seasonTable(doc, "field", 2026).find((item) => item.nutrient === "N")!;
  assert.ok(Math.abs((row.plan.lbPerAc ?? 0) - 10) < 1e-6);
  assert.equal(formatPlanShown(row.plan.lbPerAc, "N"), "10");
  assert.match(row.plan.basis, /Crop says · starter 10 lb\/ac/);
  assert.ok(Math.abs((row.plannedLb ?? 0) - 10 * planAcres(doc)) < 1e-6);
  assert.equal(scopeCrop(doc, "field"), "wine");
});

test("a stored table tag plans as wine and a harmless save keeps the tag", () => {
  memory();
  const wine = makeBlockSample("2026-11-11T12:00:00.000Z");
  const doc = makeBlockSample("2026-11-11T12:00:00.000Z");
  const cab = doc.varietals.find((item) => item.name === "Cabernet")!;
  doc.grapeUse = "table";
  doc.varietals = doc.varietals.map((item) => item.id === cab.id ? { ...item, use: "table" as const, cropId: "grape" } : item);
  const opened = normalizeDoc(doc);
  assert.equal(opened.grapeUse, "table");
  assert.equal(opened.varietals.find((item) => item.id === cab.id)?.use, "table");
  assert.equal(scopeCrop(opened, "field"), "wine");
  assert.equal(scopeCrop(opened, cab.id), "wine");
  for (const scope of ["field", cab.id]) {
    const wineScope = scope === "field" ? "field" : wine.varietals.find((item) => item.name === "Cabernet")!.id;
    const left = seasonTable(wine, wineScope, 2026);
    const right = seasonTable(opened, scope, 2026);
    assert.equal(right.length, left.length);
    for (let i = 0; i < left.length; i += 1) {
      assert.equal(right[i]!.nutrient, left[i]!.nutrient);
      assert.equal(right[i]!.plannedLb, left[i]!.plannedLb);
      assert.equal(right[i]!.plan.lbPerAc, left[i]!.plan.lbPerAc);
      assert.equal(right[i]!.plan.basis, left[i]!.plan.basis);
      assert.equal(right[i]!.plan.sentence, left[i]!.plan.sentence);
      assert.equal(right[i]!.leftLb, left[i]!.leftLb);
      assert.equal(right[i]!.appliedLb, left[i]!.appliedLb);
    }
  }
  const row = seasonTable(opened, "field", 2026).find((item) => item.nutrient === "N")!;
  assert.doesNotMatch(row.plan.sentence, /Wine varietals only/);
  assert.doesNotMatch(row.plan.basis, /Table grapes/);
  assert.doesNotMatch(row.plan.basis, /no plan yet/);
  const plan = seasonScopeFigures(opened, "soil", "field", 2026, row.plannedLb, row.plan.lbPerAc, "N");
  const apply = seasonAcreLines(opened, "soil", "field", 2026).find((item) => item.nutrient === "N")!;
  assert.equal(plan.planned, apply.planned);
  assert.equal(plan.left, apply.left);
  assert.equal(formatPlanShown(plan.planned, "N"), formatPlanShown(row.plan.lbPerAc, "N"));
  const tagged = opened.varietals.find((item) => item.id === cab.id)!;
  const renamed = applyOp(opened, {
    id: "rename", fieldId: opened.id, type: "varietal.patch", baseVersion: opened.version,
    varietal: { ...tagged, name: "Cabernet Sauvignon" },
  });
  assert.equal(renamed.ok, true);
  if (!renamed.ok) return;
  assert.equal(renamed.doc.varietals.find((item) => item.id === cab.id)?.use, "table");
  assert.equal(renamed.doc.varietals.find((item) => item.id === cab.id)?.cropId, "grape");
  assert.equal(renamed.doc.grapeUse, "table");
  const meta = applyOp(renamed.doc, {
    id: "meta", fieldId: opened.id, type: "field.meta", baseVersion: renamed.doc.version,
    patch: { name: "Block renamed" },
  });
  assert.equal(meta.ok, true);
  if (!meta.ok) return;
  assert.equal(meta.doc.name, "Block renamed");
  assert.equal(meta.doc.grapeUse, "table");
  assert.equal(meta.doc.varietals.find((item) => item.id === cab.id)?.use, "table");
});

test("a blueberry tag is planned as wine and stays on save", () => {
  const doc = block();
  doc.grapeUse = "table";
  doc.cropIds = ["blueberry", "", "", ""];
  doc.varietals[0] = { ...doc.varietals[0]!, use: "table", cropId: "blueberry" };
  const opened = normalizeDoc(doc);
  assert.equal(scopeCrop(opened, "cab"), "wine");
  assert.equal(scopeCrop(opened, "field"), "wine");
  const wine = seasonTable(block(), "cab", 2026).find((row) => row.nutrient === "N")!;
  const berry = seasonTable(opened, "cab", 2026).find((row) => row.nutrient === "N")!;
  assert.equal(berry.plannedLb, wine.plannedLb);
  assert.equal(berry.plan.lbPerAc, wine.plan.lbPerAc);
  assert.equal(berry.plan.basis, wine.plan.basis);
  const saved = applyOp(opened, {
    id: "rename", fieldId: opened.id, type: "varietal.patch", baseVersion: opened.version,
    varietal: { ...opened.varietals[0]!, berry: "white" },
  });
  assert.equal(saved.ok, true);
  if (!saved.ok) return;
  assert.equal(saved.doc.varietals[0]?.use, "table");
  assert.equal(saved.doc.varietals[0]?.cropId, "blueberry");
  assert.deepEqual(saved.doc.cropIds, opened.cropIds);
  assert.equal(saved.doc.grapeUse, "table");
  const page = readFileSync(new URL("../../components/field/book-pages.tsx", import.meta.url), "utf8");
  assert.match(page, /Some vines carry an old crop tag from before grapes-only\. It is kept but not used\./);
});

test("use and crop id are ignored, and a new field does not write grapeUse", () => {
  const grapeTable = block();
  grapeTable.varietals[0]!.cropId = "grape";
  grapeTable.varietals[0]!.use = "table";
  assert.equal(scopeCrop(grapeTable, "cab"), "wine");
  const bare = block();
  bare.varietals[0]!.use = "table";
  delete bare.varietals[0]!.cropId;
  assert.equal(scopeCrop(bare, "cab"), "wine");
  const old = block();
  old.varietals[0]!.cropId = "blueberry";
  old.varietals[0]!.use = "wine";
  assert.equal(scopeCrop(old, "cab"), "wine");
  assert.equal(scopeCrop(old, "field"), "wine");
  const older = normalizeDoc(blankField({
    id: "o", name: "Older", rows: 1, vinesPerRow: 1, vineFt: 6, rowFt: 10, headlandFt: 0,
    lat: null, lon: null, weatherZip: null, now: "2026-01-01T00:00:00.000Z",
  }));
  const stored = normalizeDoc(blankField({
    id: "t", name: "Stored", rows: 1, vinesPerRow: 1, vineFt: 6, rowFt: 10, headlandFt: 0,
    lat: null, lon: null, weatherZip: null, now: "2026-01-01T00:00:00.000Z", grapeUse: "table",
  }));
  assert.equal(older.grapeUse, undefined);
  assert.equal(stored.grapeUse, "table");
  assert.equal(fieldGrapeUse(stored), "table");
  assert.equal(normalizeVarietal({ id: "v", name: "Flame", color: "#7d9a78", use: "table" })?.use, "table");
  assert.equal(freshVarietal({ id: "v", name: "Flame", color: "#7d9a78" }).use, "wine");
  const screen = readFileSync(new URL("../../components/field/book-pages.tsx", import.meta.url), "utf8");
  const sheet = readFileSync(new URL("../../components/field/new-field-sheet.tsx", import.meta.url), "utf8");
  const wizard = readFileSync(new URL("../../components/field/panels.tsx", import.meta.url), "utf8");
  const season = readFileSync(new URL("../../components/field/season-panel.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(screen, /fieldGrapeUse/);
  assert.doesNotMatch(screen, /aria-label="Use"/);
  assert.doesNotMatch(screen, /Berry · use/);
  assert.doesNotMatch(screen, />Table</);
  assert.match(screen, /aria-label="Berry"/);
  assert.match(screen, />Red</);
  assert.match(screen, />White</);
  assert.match(screen, /freshVarietal\(\{ id, name: label, color, berry \}\)/);
  assert.doesNotMatch(sheet, /What are these grapes for\?/);
  assert.doesNotMatch(sheet, /Table grapes/);
  assert.doesNotMatch(sheet, /grapeUse/);
  assert.doesNotMatch(wizard, /What are these grapes for\?/);
  assert.doesNotMatch(wizard, /Table grapes/);
  assert.doesNotMatch(season, /label="Use"/);
  assert.doesNotMatch(season, />Table</);
  const plan = readFileSync(new URL("./season-plan.ts", import.meta.url), "utf8");
  assert.doesNotMatch(plan, /Table grapes/);
  assert.doesNotMatch(plan, /Wine and table grapes/);
  assert.doesNotMatch(plan, /Wine varietals only/);
  assert.doesNotMatch(plan, /no plan yet/);
  assert.doesNotMatch(plan, /cluster Ca sprays/);
  assert.doesNotMatch(plan, /stop N soon/);
});
