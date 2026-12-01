import assert from "node:assert/strict";
import test from "node:test";
import { projectSends, SEND_LOG_KEY, tombstoneSends, type SendRecord } from "./send-log.ts";
import type { FertilizerEntry, FieldDoc } from "./types.ts";
import type { LocalState } from "../sync/local.ts";
import {
  keepPhoneField,
  keepPhoneOnlyFields,
  opsAfterThinAck,
  PHONE_JOURNAL_KEY,
  pickPhoneBook,
  readPhoneJournal,
  shouldSeedEmptyBook,
  unionLocalFields,
  writePhoneJournal,
} from "../sync/phone-keep.ts";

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
  return store;
}

function fert(id: string): FertilizerEntry {
  return {
    id,
    date: "2026-05-01",
    time: "08:00",
    product: id,
    note: "",
    varietalId: "",
    method: "soil",
    containers: 1,
    size: 1,
    unit: "lb",
    nutrients: { N: 1, P: 0, K: 0, Ca: 0, Mg: 0, S: 0, Zn: 0, B: 0, Mn: 0, Fe: 0, Cu: 0 },
  } as unknown as FertilizerEntry;
}

function field(): FieldDoc {
  return {
    id: "r6",
    name: "R6",
    version: 0,
    rows: 1,
    vinesPerRow: 1,
    states: ["live"],
    fertilizers: [],
    sprays: [],
    labor: [],
    scouts: [],
    runs: [],
    vigor: [],
  } as unknown as FieldDoc;
}

function book(rev: number, name: string): LocalState {
  const doc = { ...field(), name, version: 1, phoneNote: name } as FieldDoc;
  return {
    fields: [doc],
    bases: [doc],
    ops: [],
    rejected: [],
    paused: false,
    settings: {} as LocalState["settings"],
    activeId: "r6",
    settingsDirty: false,
    markUndo: [],
    bottles: [],
    phoneRev: rev,
  };
}

test("a thin ack does not drop phone ops, and a real sign-in ack does", () => {
  const ops = [{ id: "paint" }, { id: "send" }];
  assert.deepEqual(opsAfterThinAck(ops, ["paint"], false).map((op) => op.id), ["paint", "send"]);
  assert.deepEqual(opsAfterThinAck(ops, ["paint"], true).map((op) => op.id), ["send"]);
});

test("a failed phone read does not seed over the book", () => {
  assert.equal(shouldSeedEmptyBook(false, null), false);
  assert.equal(shouldSeedEmptyBook(true, null), true);
  assert.equal(shouldSeedEmptyBook(true, book(1, "kept")), false);
});

test("version 0 fields stay when the server list omits them", () => {
  const local = [
    { id: "phone", version: 0, name: "North" },
    { id: "synced", version: 3, name: "Old" },
    { id: "gone", version: 0, deletedAt: "2026-01-01" },
  ];
  const remote = [{ id: "server", version: 4, name: "Server" }];
  const kept = keepPhoneOnlyFields(local, remote);
  assert.deepEqual(kept.map((row) => row.id), ["server", "phone"]);
});

test("same version keeps phone cells and a labor row the server does not have", () => {
  const local = {
    ...field(),
    version: 2,
    states: ["dead"],
    labor: [{ id: "hours", hours: 3 }],
  } as unknown as FieldDoc;
  const remote = {
    ...field(),
    version: 2,
    states: ["live"],
    labor: [{ id: "other", hours: 1 }],
  } as unknown as FieldDoc;
  const kept = keepPhoneField(local, remote);
  assert.equal(kept.states[0], "dead");
  assert.deepEqual(kept.labor.map((row) => row.id), ["other", "hours"]);
  const newer = keepPhoneField(local, { ...remote, version: 3, states: ["vacant"] } as FieldDoc);
  assert.equal(newer.states[0], "vacant");
  assert.equal(newer.labor.length, 1);
});

test("a newer journal beats an older IndexedDB copy and keeps its photos", () => {
  memory();
  const idb = book(1, "old");
  idb.fields[0] = { ...idb.fields[0], scouts: [{ id: "walk", photos: ["data:image/jpeg;base64,abc"] }] } as unknown as FieldDoc;
  const journal = book(2, "new");
  journal.fields[0] = { ...journal.fields[0], scouts: [{ id: "walk", photos: [] }] } as unknown as FieldDoc;
  writePhoneJournal(journal);
  const picked = pickPhoneBook(idb, readPhoneJournal());
  assert.equal(picked?.fields[0]?.name, "new");
  assert.equal(picked?.fields[0]?.scouts[0]?.photos[0], "data:image/jpeg;base64,abc");
  assert.equal(picked?.phoneRev, 2);
});

test("a corrupt journal is ignored and an equal rev keeps IndexedDB", () => {
  const store = memory();
  store.set(PHONE_JOURNAL_KEY, "{");
  assert.equal(readPhoneJournal(), null);
  assert.equal(pickPhoneBook(book(4, "disk"), null)?.fields[0]?.name, "disk");
  writePhoneJournal(book(4, "same"));
  assert.equal(pickPhoneBook(book(4, "disk"), readPhoneJournal())?.fields[0]?.name, "disk");
});

test("a field save does not drop a send that is only on the phone", () => {
  memory();
  const doc = field();
  const onPhone = fert("on-phone");
  const inLog = fert("in-log");
  const row: SendRecord = {
    id: inLog.id,
    fieldId: doc.id,
    kind: "soil",
    updatedAt: "2026-05-01T00:00:00.000Z",
    deletedAt: null,
    recovered: false,
    stockId: inLog.id,
    entry: inLog,
  };
  localStorage.setItem(SEND_LOG_KEY, JSON.stringify([row]));
  const saved = projectSends({ ...doc, fertilizers: [onPhone] });
  assert.deepEqual(saved.fertilizers.map((item) => item.id).sort(), ["in-log", "on-phone"]);
  tombstoneSends([inLog.id]);
  const after = projectSends({ ...saved, fertilizers: saved.fertilizers });
  assert.equal(after.fertilizers.some((item) => item.id === inLog.id), false);
  assert.equal(after.fertilizers.some((item) => item.id === onPhone.id), true);
});

test("a local field stays beside the server fields", () => {
  const local = [
    { id: "r6", name: "R6 Test", version: 4 },
    { id: "r4", name: "R4 Test", version: 2, deletedAt: "2026-01-01" },
  ];
  const remote = [{ id: "r5", name: "R5 Test", version: 1 }];
  const kept = unionLocalFields(local, keepPhoneOnlyFields(local, remote));
  assert.deepEqual(kept.map((row) => row.name), ["R5 Test", "R6 Test"]);
});

test("an older or blank server copy does not replace the phone field", () => {
  const local = { ...field(), id: "r6", name: "R6 Test", version: 4, states: ["live", "dead"] } as FieldDoc;
  const older = { ...field(), id: "r6", name: "R5 Test", version: 2, states: ["vacant", "vacant"] } as FieldDoc;
  const kept = keepPhoneField(local, older);
  assert.equal(kept.name, "R6 Test");
  assert.deepEqual([...kept.states], ["live", "dead"]);
  const blank = { ...field(), id: "r6", name: "R4 Test", version: 4, states: [] as string[] } as FieldDoc;
  assert.deepEqual([...keepPhoneField(local, blank).states], ["live", "dead"]);
  assert.deepEqual([...keepPhoneField(local, { ...blank, version: 9 }).states], ["live", "dead"]);
  const newer = keepPhoneField(local, { ...older, version: 5, name: "R5 Test" } as FieldDoc);
  assert.equal(newer.states[0], "vacant");
});
