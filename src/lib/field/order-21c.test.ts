import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { blankLiveFarmCache, restoreFarmCache, scopedStorageKey, stashFarmCache } from "./account-scope.ts";
import { readPhoneJournal, writePhoneJournal } from "../sync/phone-keep.ts";
import type { LocalState } from "../sync/local.ts";

function read(path: string): string {
  return readFileSync(new URL(path, import.meta.url), "utf8");
}

function memory() {
  const store = new Map<string, string>();
  globalThis.localStorage = {
    getItem: (key: string) => (store.has(key) ? store.get(key)! : null),
    setItem: (key: string, value: string) => { store.set(key, String(value)); },
    removeItem: (key: string) => { store.delete(key); },
    clear: () => { store.clear(); },
    key: (i: number) => [...store.keys()][i] ?? null,
    get length() { return store.size; },
  } as Storage;
  return store;
}

function book(name: string): LocalState {
  return {
    fields: [{ id: "f", name, version: 1 } as LocalState["fields"][number]],
    bases: [],
    ops: [{ id: "op-1", fieldId: "f", type: "note" } as unknown as LocalState["ops"][number]],
    rejected: [],
    paused: false,
    settings: { timezone: "America/Phoenix" } as LocalState["settings"],
    activeId: "f",
    settingsDirty: false,
    markUndo: [],
    bottles: [],
    phoneRev: 1,
  };
}

test("listBook gives a signed-out or removed caller no farm", () => {
  const server = read("./server.ts");
  const list = server.slice(server.indexOf("export const listBook"), server.indexOf("export const myRole"));
  assert.match(list, /if \(!user\) return/);
  assert.match(list, /activeFarmOf\(/);
  assert.match(list, /fields: \[\] as FieldDoc\[\]/);
  assert.equal(list.includes("readFields("), true);
  assert.ok(list.indexOf("if (!user)") < list.indexOf("readFields("));
  assert.doesNotMatch(list, /ensureMember/);
  const home = read("../../routes/index.tsx");
  const loader = home.slice(home.indexOf("loader:"), home.indexOf("errorComponent"));
  assert.match(loader, /typeof window === "undefined"/);
  assert.match(loader, /emptyBook\(\)/);
  assert.ok(loader.indexOf('typeof window === "undefined"') < loader.indexOf("listBook({"));
});

test("phone journals are keyed by account", () => {
  memory();
  writePhoneJournal(book("Alpha"), "acct-a");
  writePhoneJournal(book("Beta"), "acct-b");
  assert.equal(readPhoneJournal("acct-a")?.state.fields[0]?.name, "Alpha");
  assert.equal(readPhoneJournal("acct-b")?.state.fields[0]?.name, "Beta");
  assert.equal(readPhoneJournal(null), null);
  assert.notEqual(readPhoneJournal("acct-a")?.state.fields[0]?.name, "Beta");
});

test("signing out blanks the live farm keys and keeps the account slot", () => {
  const store = memory();
  store.set("fv.phone.book.v1", "{\"rev\":1}");
  store.set("fv.activePick", "field-a");
  stashFarmCache("acct-a");
  blankLiveFarmCache();
  assert.equal(store.get("fv.phone.book.v1"), undefined);
  assert.equal(store.get("fv.activePick"), undefined);
  assert.equal(store.get(scopedStorageKey("fv.activePick", "acct-a")), "field-a");
  store.set(scopedStorageKey("fv.activePick", "acct-b"), "field-b");
  restoreFarmCache("acct-b");
  assert.equal(store.get("fv.activePick"), "field-b");
  assert.equal(store.get(scopedStorageKey("fv.activePick", "acct-a")), "field-a");
});
