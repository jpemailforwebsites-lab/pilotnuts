import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { buildLocalBackup } from "../backup/export-local.ts";
import { blankField, normalizeDoc } from "./doc.ts";
import { applyOp, replay } from "./ops.ts";
import type { CellState, FieldDoc, Op } from "./types.ts";
import type { LocalState } from "../sync/local.ts";
import { compactBases, expandBases, keepPhoneField, PHONE_JOURNAL_KEY, readPhoneJournal, writePhoneJournal } from "../sync/phone-keep.ts";

type PaintOp = Extract<Op, { type: "paint" }>;

function read(path: string): string {
  return readFileSync(new URL(path, import.meta.url), "utf8");
}

function memory(): Map<string, string> {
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

function field(id = "fx9", rows = 2, vines = 2): FieldDoc {
  return blankField({
    id,
    name: "FX9 Test",
    rows,
    vinesPerRow: vines,
    vineFt: 6,
    rowFt: 10,
    headlandFt: 0,
    lat: null,
    lon: null,
    weatherZip: null,
    now: "2026-11-18T12:00:00.000Z",
  });
}

function book(fields: FieldDoc[], bases: FieldDoc[], ops: Op[] = []): LocalState {
  return {
    fields,
    bases,
    ops,
    rejected: [],
    paused: false,
    settings: {} as LocalState["settings"],
    activeId: fields[0]?.id ?? "",
    settingsDirty: false,
    markUndo: [],
    bottles: [],
    phoneRev: 1,
  };
}

function paintOp(doc: FieldDoc, cells: { r: number; v: number; state: CellState }[], extra: Partial<PaintOp> = {}): PaintOp {
  return {
    id: "p1",
    clientId: "p1",
    fieldId: doc.id,
    type: "paint",
    baseVersion: doc.version,
    season: 2026,
    savedBy: "Pat",
    deviceLabel: "Phone",
    cells: cells.map((cell) => ({ ...cell, before: "vacant" as const })),
    ...extra,
  };
}

function withMaps(doc: FieldDoc): FieldDoc {
  return { ...doc, markSavedBy: { "1:1": "Pat" }, markDevice: { "1:1": "Phone" } };
}

function rawJournal(store: Map<string, string>, key: string): { state: { fields: Record<string, unknown>[]; bases: Record<string, unknown>[] } } {
  return JSON.parse(store.get(key) ?? "null");
}

test("FX-9 A1 Paint no longer writes who/device", () => {
  const doc = field();
  const op = paintOp(doc, [{ r: 1, v: 1, state: "live" }, { r: 2, v: 2, state: "dead" }]);
  const result = applyOp(doc, op);
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(result.doc.states[0], "live");
  assert.equal(result.doc.states[3], "dead");
  assert.equal(result.doc.version, doc.version);
  assert.equal("markSavedBy" in result.doc, false);
  assert.equal("markDevice" in result.doc, false);
  assert.equal(op.savedBy, "Pat");
  assert.equal(op.deviceLabel, "Phone");
});

test("FX-9 A2 Normalize strips the two keys", () => {
  const doc = withMaps({ ...field(), version: 7 });
  const states = [...doc.states];
  const out = normalizeDoc(doc);
  assert.equal("markSavedBy" in out, false);
  assert.equal("markDevice" in out, false);
  assert.equal(out.version, 7);
  assert.deepEqual(out.states, states);
  assert.equal(doc.markSavedBy?.["1:1"], "Pat");
});

test("FX-9 A3 keepPhoneField does not put them back", () => {
  const remote = field();
  const local = withMaps(field());
  local.states = [...local.states];
  local.states[0] = "live";
  const kept = keepPhoneField(local, remote);
  assert.equal(kept.states[0], "live");
  assert.equal(kept.version, remote.version);
  assert.equal("markSavedBy" in kept, false);
  assert.equal("markDevice" in kept, false);
});

test("FX-9 A4 Apply of any later op also drops leftovers", () => {
  const doc = withMaps(field());
  const meta: Op = { id: "m1", fieldId: doc.id, type: "field.meta", baseVersion: doc.version, patch: { name: doc.name } };
  const renamed = applyOp(doc, meta);
  assert.equal(renamed.ok, true);
  if (!renamed.ok) return;
  assert.equal("markSavedBy" in renamed.doc, false);
  assert.equal("markDevice" in renamed.doc, false);
  assert.equal(renamed.doc.version, doc.version);
  const painted = applyOp(doc, paintOp(doc, [{ r: 2, v: 1, state: "live" }]));
  assert.equal(painted.ok, true);
  if (!painted.ok) return;
  assert.equal("markSavedBy" in painted.doc, false);
  assert.equal("markDevice" in painted.doc, false);
});

test("FX-9 B1 Equal base becomes a marker", () => {
  const F = normalizeDoc({ ...field(), version: 3 });
  const state = book([F], [structuredClone(F)]);
  const compact = compactBases(state);
  assert.notEqual(compact, state);
  assert.deepEqual(compact.bases[0], { id: F.id, version: 3, fx9: "eq" });
  assert.deepEqual(state.bases[0], F, "in-memory base is not changed");
  assert.equal(compact.fields, state.fields);
  const expanded = expandBases(compact);
  assert.deepEqual(expanded.bases[0], F);
  assert.notEqual(expanded.bases[0], F);
  assert.notEqual(expanded.bases[0], expanded.fields[0]);
  assert.equal(expandBases(state), state, "a full book is returned as is");
  assert.deepEqual(expandBases(book([], [compact.bases[0]!])).bases, [], "a marker with no field is dropped");

  const store = memory();
  writePhoneJournal(state, "acct-fx9");
  const raw = rawJournal(store, `${PHONE_JOURNAL_KEY}::acct-fx9`);
  assert.deepEqual(raw.state.bases[0], { id: F.id, version: 3, fx9: "eq" });
  assert.ok(Array.isArray(raw.state.fields[0]?.states));
  const loaded = readPhoneJournal("acct-fx9");
  assert.deepEqual(loaded?.state.bases[0], F);
  assert.notEqual(loaded?.state.bases[0], loaded?.state.fields[0]);

  writePhoneJournal(state);
  const file = buildLocalBackup(Object.fromEntries(store));
  assert.deepEqual((file.bases as FieldDoc[])[0], F, "a backup carries the full base");
  assert.deepEqual(((file.book as LocalState).bases)[0], F);
});

test("FX-9 B2 Mid-edit reload is identical", () => {
  const F = normalizeDoc({ ...field(), version: 4 });
  const G = normalizeDoc({ ...field("fx9-g"), version: 2 });
  const paint = paintOp(F, [{ r: 1, v: 1, state: "live" }]);
  const applied = applyOp(F, paint);
  assert.equal(applied.ok, true);
  if (!applied.ok) return;
  const painted = applied.doc;
  const state = book([painted, G], [structuredClone(F), structuredClone(G)], [paint]);
  const compact = compactBases(state);
  assert.deepEqual(compact.bases[0], F, "the edited field keeps a full base");
  assert.deepEqual(compact.bases[1], { id: G.id, version: 2, fx9: "eq" });
  const store = memory();
  writePhoneJournal(state, "acct-fx9");
  const raw = rawJournal(store, `${PHONE_JOURNAL_KEY}::acct-fx9`);
  assert.equal(raw.state.bases[0]?.fx9, undefined);
  assert.equal(raw.state.bases[1]?.fx9, "eq");
  for (const expanded of [expandBases(compact), readPhoneJournal("acct-fx9")!.state]) {
    assert.deepEqual(expanded.bases, state.bases);
    assert.deepEqual(expanded.fields, state.fields);
    assert.deepEqual(expanded.ops, [paint]);
    const fromFull = replay(state.bases[0]!, state.ops);
    const fromStored = replay(expanded.bases[0]!, expanded.ops);
    assert.equal(fromStored.failed, null);
    assert.deepEqual(fromStored, fromFull);
    assert.deepEqual(fromStored.doc?.states, painted.states);
    assert.equal(fromStored.doc?.version, painted.version);
  }
});

test("FX-9 B3 Conflict input is unchanged", () => {
  const F = normalizeDoc({ ...field(), version: 5 });
  const S = normalizeDoc({ ...field("fx9-s"), version: 5 });
  const applied = applyOp(F, paintOp(F, [{ r: 1, v: 1, state: "live" }]));
  assert.equal(applied.ok, true);
  if (!applied.ok) return;
  const state = book([applied.doc, S], [structuredClone(F), structuredClone(S)], []);
  const expanded = expandBases(compactBases(state));
  for (const [i, remote] of [{ ...F, version: 6 }, { ...S, version: 6 }].entries()) {
    assert.equal(expanded.bases[i]!.version, state.bases[i]!.version);
    assert.equal(remote.version > expanded.bases[i]!.version, remote.version > state.bases[i]!.version);
    assert.deepEqual(keepPhoneField(expanded.fields[i]!, remote), keepPhoneField(state.fields[i]!, remote));
    const same = { ...remote, version: 5 };
    assert.deepEqual(keepPhoneField(expanded.fields[i]!, same), keepPhoneField(state.fields[i]!, same));
  }
});

test("FX-9 B4 Wiring (source check)", () => {
  const keep = read("../sync/phone-keep.ts");
  const local = read("../sync/local.ts");
  const ops = read("./ops.ts");
  const doc = read("./doc.ts");
  const backup = read("../backup/export-local.ts");
  const useBook = read("../../components/field/use-book.ts");
  const fieldApp = read("../../components/field/field-app.tsx");
  const heldOps = read("./held-ops.ts");
  const between = (src: string, from: string, to: string) => src.slice(src.indexOf(from), src.indexOf(to));
  assert.ok(between(keep, "export function readPhoneJournal", "export function writePhoneJournal").includes("expandBases(state)"));
  assert.ok(between(keep, "export function writePhoneJournal", "export function pickPhoneBook").includes("slimState(compactBases(state))"));
  assert.ok(between(local, "export async function loadLocalDetailed", "export async function loadLocal(").includes("expandBases(state)"));
  assert.ok(between(local, "export async function saveLocal", "export async function wipeCaches").includes("put(compactBases(state), key)"));
  assert.ok(backup.includes("expandBases("));
  assert.equal(useBook.includes("compactBases("), false, "in-memory state is never compacted");
  assert.equal(/markSavedBy|markDevice/.test(ops), false);
  assert.equal(/markSavedBy|markDevice/.test(keep), false);
  assert.ok(doc.includes("delete next.markSavedBy;"));
  assert.ok(doc.includes("delete next.markDevice;"));
  assert.ok(doc.includes("next.cropIds = Array.from({ length: n }"), "dense arrays unchanged");
  assert.ok(fieldApp.includes('"This device"'));
  assert.ok(fieldApp.includes('"Another device"'));
  assert.ok(fieldApp.includes('"Needs a look"'));
  assert.ok(heldOps.includes("strikeReAdded<"));
});
