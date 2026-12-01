import assert from "node:assert/strict";
import test from "node:test";
import { blankField, normalizeDoc, varietalTrellis } from "./doc.ts";
import { applyOp } from "./ops.ts";
import { freshVarietal, normalizeVarietal } from "./season.ts";
import { fromTransfer, toTransfer } from "./transfer.ts";
import type { FieldDoc, Valve, Varietal } from "./types.ts";
import { formatDay } from "./units.ts";
import {
  dripRateText,
  latestShade,
  movedValveSettings,
  parseShadePct,
  parseWaterSharePct,
  settingsOn,
  varietalDripper,
} from "./water.ts";

const NOW = "2026-11-10T12:00:00.000Z";
const TODAY = "2026-11-10";

function valve(id: string, name: string): Valve {
  return {
    id,
    name,
    color: "#7d9a78",
    notes: "",
    deletedAt: null,
    settings: [{ emitters: 2, gph: 1, from: "1970-01-01" }],
  };
}

function planted(): FieldDoc {
  const doc = blankField({
    id: "f",
    name: "Block",
    rows: 1,
    vinesPerRow: 3,
    vineFt: 5,
    rowFt: 8,
    headlandFt: 0,
    lat: 33,
    lon: -112,
    weatherZip: null,
    now: NOW,
  });
  doc.states = ["live", "live", "live"];
  const cab = freshVarietal({ id: "cab", name: "Cabernet", color: "#7d9a78" });
  cab.emitters = 1;
  cab.gph = 2;
  cab.trellis = "old cane";
  doc.varietals = [cab];
  doc.varietalIds = ["cab", "cab", "cab"];
  doc.valves = [valve("v1", "North"), valve("v2", "South"), valve("v3", "East")];
  doc.valveIds = ["v1", "v2", "v3"];
  return doc;
}

function moveOnto(doc: FieldDoc, valveIds: string[]): FieldDoc {
  let next = doc;
  const varietal = next.varietals[0];
  for (const id of valveIds) {
    const valveRow = next.valves.find((item) => item.id === id);
    assert.ok(valveRow);
    const settings = movedValveSettings(varietal, valveRow, TODAY);
    assert.ok(settings);
    const result = applyOp(next, {
      id: `move-${id}`,
      fieldId: next.id,
      type: "valve.patch",
      baseVersion: next.version,
      valveId: id,
      settings,
    });
    assert.equal(result.ok, true);
    if (result.ok) next = result.doc;
  }
  const cleared: Varietal = { ...next.varietals[0] };
  delete cleared.emitters;
  delete cleared.gph;
  const patch = applyOp(next, {
    id: "clear-drip",
    fieldId: next.id,
    type: "varietal.patch",
    baseVersion: next.version,
    varietal: cleared,
  });
  assert.equal(patch.ok, true);
  return patch.ok ? patch.doc : next;
}

test("normalize keeps trellis kind, shade, and water share, and drops the rest", () => {
  const base = freshVarietal({ id: "cab", name: "Cabernet", color: "#7d9a78" });
  base.trellis = "old cane";
  const plain = normalizeVarietal(base);
  assert.ok(plain);
  assert.equal(plain.trellisKind, undefined);
  assert.equal(plain.shadeReadings, undefined);
  assert.equal(plain.waterSharePct, undefined);
  assert.equal(plain.trellis, "old cane");

  const kept = normalizeVarietal({
    ...base,
    trellisKind: "lyre",
    shadeReadings: [
      { date: "2026-06-12", pct: 34 },
      { date: "2026-05-02", pct: 10 },
      { date: "nope", pct: 8 },
      { date: "2026-06-01", pct: 120 },
      { date: "2026-07-01", pct: 20.5 },
    ],
    waterSharePct: 60,
  });
  assert.ok(kept);
  assert.equal(kept.trellisKind, "lyre");
  assert.equal(kept.waterSharePct, 60);
  assert.deepEqual(kept.shadeReadings, [
    { date: "2026-05-02", pct: 10 },
    { date: "2026-06-12", pct: 34 },
  ]);
  assert.equal(latestShade(kept.shadeReadings)?.pct, 34);
  assert.equal(formatDay(latestShade(kept.shadeReadings)!.date, 2026), "Jun 12");

  const unknown = normalizeVarietal({ ...base, trellisKind: "vertical" as Varietal["trellisKind"] });
  assert.equal(unknown?.trellisKind, undefined);
  assert.equal(normalizeVarietal({ ...base, waterSharePct: 100 })?.waterSharePct, undefined);
  assert.equal(normalizeVarietal({ ...base, waterSharePct: 9 })?.waterSharePct, undefined);
  assert.equal(normalizeVarietal({ ...base, waterSharePct: 60.5 })?.waterSharePct, undefined);
});

test("absent varietal trellis follows the field", () => {
  const doc = planted();
  assert.equal(varietalTrellis(doc.varietals[0], doc), "vsp");
  doc.trellis = "quad";
  assert.equal(varietalTrellis(doc.varietals[0], doc), "quad");
  doc.varietals[0].trellisKind = "lyre";
  assert.equal(varietalTrellis(doc.varietals[0], doc), "lyre");
});

test("shade and water share survive a patch, sync-shaped normalize, and transfer", () => {
  let doc = planted();
  const next = { ...doc.varietals[0], trellisKind: "lyre" as const, shadeReadings: [{ date: "2026-06-12", pct: 34 }], waterSharePct: 60 };
  const saved = applyOp(doc, { id: "setup", fieldId: doc.id, type: "varietal.patch", baseVersion: doc.version, varietal: next });
  assert.equal(saved.ok, true);
  if (!saved.ok) return;
  doc = normalizeDoc(saved.doc);
  assert.equal(doc.varietals[0].trellisKind, "lyre");
  assert.equal(doc.varietals[0].waterSharePct, 60);
  assert.deepEqual(doc.varietals[0].shadeReadings, [{ date: "2026-06-12", pct: 34 }]);
  assert.equal(doc.varietals[0].trellis, "old cane");
  const full = applyOp(doc, {
    id: "full",
    fieldId: doc.id,
    type: "varietal.patch",
    baseVersion: doc.version,
    varietal: { ...doc.varietals[0], waterSharePct: 100 },
  });
  assert.equal(full.ok, true);
  if (full.ok) assert.equal(full.doc.varietals[0].waterSharePct, undefined);
  const back = fromTransfer(toTransfer(doc), { id: "f2", now: NOW });
  assert.equal(back.varietals[0].trellisKind, "lyre");
  assert.equal(back.varietals[0].waterSharePct, 60);
  assert.deepEqual(back.varietals[0].shadeReadings, [{ date: "2026-06-12", pct: 34 }]);
  assert.equal(back.varietals[0].trellis, "old cane");
});

test("move to one valve appends today's rate and clears the override", () => {
  const doc = planted();
  const before = varietalDripper(doc, doc.varietals[0], TODAY);
  assert.equal(before.emitters, 1);
  assert.equal(before.gph, 2);
  const moved = moveOnto(doc, ["v1"]);
  assert.equal(moved.varietals[0].emitters, undefined);
  assert.equal(moved.varietals[0].gph, undefined);
  assert.equal(moved.varietals[0].trellis, "old cane");
  assert.deepEqual(settingsOn(moved.valves[0], TODAY), { emitters: 1, gph: 2, from: TODAY });
  assert.deepEqual(settingsOn(moved.valves[0], "2026-01-01"), { emitters: 2, gph: 1, from: "1970-01-01" });
  assert.deepEqual(settingsOn(moved.valves[1], TODAY), { emitters: 2, gph: 1, from: "1970-01-01" });
  const after = varietalDripper(moved, moved.varietals[0], TODAY);
  assert.equal(after.emitters, 1);
  assert.equal(after.gph, 2);
});

test("move to two valves leaves the third valve on its old rate", () => {
  const moved = moveOnto(planted(), ["v1", "v2"]);
  assert.equal(moved.varietals[0].emitters, undefined);
  assert.equal(moved.varietals[0].gph, undefined);
  assert.equal(settingsOn(moved.valves[0], TODAY).gph, 2);
  assert.equal(settingsOn(moved.valves[1], TODAY).emitters, 1);
  assert.equal(settingsOn(moved.valves[1], TODAY).gph, 2);
  assert.deepEqual(settingsOn(moved.valves[2], TODAY), { emitters: 2, gph: 1, from: "1970-01-01" });
  assert.equal(settingsOn(moved.valves[2], "2026-01-01").emitters, 2);
});

test("a rejected valve rate does not clear the varietal override", () => {
  const doc = planted();
  doc.varietals[0].emitters = 0;
  doc.varietals[0].gph = 2;
  const settings = movedValveSettings(doc.varietals[0], doc.valves[0], TODAY);
  assert.ok(settings);
  const result = applyOp(doc, {
    id: "bad-move",
    fieldId: doc.id,
    type: "valve.patch",
    baseVersion: doc.version,
    valveId: "v1",
    settings: settings!,
  });
  assert.equal(result.ok, false);
  assert.equal(doc.varietals[0].emitters, 0);
  assert.equal(doc.varietals[0].gph, 2);
  assert.equal(varietalDripper(doc, doc.varietals[0], TODAY).emitters, 0);
});

test("shade and water share parsers", () => {
  const shade = parseShadePct("34");
  assert.equal(shade.ok, true);
  if (shade.ok) assert.equal(shade.pct, 34);
  const high = parseShadePct("120");
  assert.equal(high.ok, false);
  if (!high.ok) assert.equal(high.reason, "Use 0 to 100%.");
  const share = parseWaterSharePct("60");
  assert.equal(share.ok, true);
  if (share.ok) assert.equal(share.pct, 60);
  const full = parseWaterSharePct("100");
  assert.equal(full.ok, true);
  if (full.ok) assert.equal(full.pct, null);
  const low = parseWaterSharePct("9");
  assert.equal(low.ok, false);
  if (!low.ok) assert.equal(low.reason, "Use 10 to 100%.");
  assert.equal(dripRateText(2, 1), "2 × 1.0 gal/hr");
  assert.equal(dripRateText(1, 2), "1 × 2.0 gal/hr");
  assert.equal(movedValveSettings({ emitters: undefined, gph: undefined }, planted().valves[0], TODAY), null);
});
