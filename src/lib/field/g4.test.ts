import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { rowsForUpload, type StampBook, type Stamp } from "./device-records.ts";
import { PHONE_JOURNAL_KEY, journalKeyFor, stateKeyFor } from "../sync/phone-keep.ts";
import { resolvePreferredFarm } from "./farm-access.ts";
import {
  LIVE_OWNER_KEY,
  LIVE_FARM_KEY,
  SCOPE_G4_KEY,
  scopedStorageKey,
  scopedFarmKey,
  switchLiveFarm,
  adoptScopeG4,
  switchLiveAccount,
  readSkipIds,
  writeSkipIds,
  farmWriteTarget,
  scopedFor,
} from "./account-scope.ts";
function fakeStorage(): Storage {
  const m = new Map<string, string>();
  return {
    get length() { return m.size; },
    clear: () => m.clear(),
    getItem: (k) => m.get(k) ?? null,
    setItem: (k, v) => { m.set(k, String(v)); },
    removeItem: (k) => m.delete(k),
    key: (i) => [...m.keys()][i] ?? null,
  } as Storage;
}
type FarmRow = {
  farm_id: string;
  role: string;
  removed_at: string | null;
  owner_user_id: string | null;
  paid: boolean;
  name: string;
  farm_created: string;
  member_created: string;
};
const jordinRow: FarmRow = {
  farm_id: "farm-legacy",
  role: "owner",
  removed_at: null,
  owner_user_id: "jordin-owner",
  paid: true,
  name: "Goldnuts",
  farm_created: "2024-01-01",
  member_created: "2024-01-01",
};
test("G-4 1 pure resolver", () => {
  const rows = [jordinRow];
  const hit = resolvePreferredFarm(rows, "jordin-owner", "farm-legacy");
  assert.equal(hit?.farmId, "farm-legacy");
  assert.equal(hit?.role, "owner");
  const missing = resolvePreferredFarm(rows, "jordin-owner", undefined);
  assert.equal(missing?.farmId, "farm-legacy");
  const garbage = resolvePreferredFarm(rows, "jordin-owner", "no-such");
  assert.equal(garbage?.farmId, "farm-legacy");
  const removed: FarmRow = { ...jordinRow, farm_id: "removed", removed_at: "2025-01-01" };
  const bad = resolvePreferredFarm([jordinRow, removed], "jordin-owner", "removed");
  assert.equal(bad?.farmId, "farm-legacy");
  assert.equal(resolvePreferredFarm([], "x", "y"), null);
});
test("G-4 2 farm-slot switch", () => {
  const s = fakeStorage();
  s.setItem(LIVE_OWNER_KEY, "uid1");
  s.setItem(LIVE_FARM_KEY, "farmA");
  s.setItem("fv.activePick", "A-value");
  s.setItem(PHONE_JOURNAL_KEY, '{"id":"j1","version":1,"fx9":"eq"}');
  switchLiveFarm("uid1", "farmB", s);
  assert.equal(s.getItem("fv.activePick"), null);
  assert.equal(s.getItem(scopedFarmKey("fv.activePick", "uid1", "farmA")), "A-value");
  assert.equal(s.getItem(LIVE_FARM_KEY), "farmB");
  assert.equal(s.getItem(scopedStorageKey("fv.activeFarm", "uid1")), "farmB");
  assert.equal(s.getItem(LIVE_OWNER_KEY), "uid1");
  const journal = s.getItem(scopedFarmKey(PHONE_JOURNAL_KEY, "uid1", "farmA"));
  assert.ok(journal && journal.indexOf('"fx9":"eq"') !== -1);
  s.setItem(scopedFarmKey("fv.activePick", "uid1", "farmA"), "kept");
  s.removeItem("fv.activePick");
  s.setItem(LIVE_FARM_KEY, "farmB");
  switchLiveFarm("uid1", "farmA", s);
  assert.equal(s.getItem(scopedFarmKey("fv.activePick", "uid1", "farmA")), "kept");
});
test("G-4 3 sign-out stashes farm slot", () => {
  const s = fakeStorage();
  s.setItem(LIVE_OWNER_KEY, "uid1");
  s.setItem(LIVE_FARM_KEY, "farmA");
  s.setItem("fv.activePick", "live");
  writeSkipIds("uid1", ["farmA"], s);
  switchLiveAccount("", s);
  assert.equal(s.getItem(LIVE_OWNER_KEY), "");
  assert.equal(s.getItem("fv.activePick"), null);
  assert.equal(s.getItem(scopedFarmKey("fv.activePick", "uid1", "farmA")), "live");
  assert.deepEqual(readSkipIds("uid1", s), ["farmA"]);
});
test("G-4 4 one-time fv.scope.g4 adoption", () => {
  const s = fakeStorage();
  s.setItem(LIVE_OWNER_KEY, "uid1");
  s.setItem("fv.activePick", "live-book");
  adoptScopeG4("uid1", "farm-legacy", s);
  assert.equal(s.getItem(scopedFarmKey("fv.activePick", "uid1", "farm-legacy")), "live-book");
  const adopted = JSON.parse(s.getItem(SCOPE_G4_KEY) || "[]");
  assert.ok(adopted.indexOf("uid1") !== -1);
  assert.equal(s.getItem(LIVE_OWNER_KEY), "uid1");
  adoptScopeG4("uid1", "farm-legacy", s);
  assert.equal(s.getItem(scopedFarmKey("fv.activePick", "uid1", "farm-legacy")), "live-book");
});
test("G-4 5 device-sync key naming", () => {
  assert.equal(scopedFor("stamps:v1", "uid1", "farmX"), "stamps:v1::uid1::farmX");
  assert.equal(scopedFor("outbox:v1", "uid1", ""), "outbox:v1::uid1");
  assert.equal(scopedFor("files:v1", "", ""), "files:v1");
});
test("G-4 6 empty slot produces no tombstones", () => {
  const store = new Map<string, unknown>();
  const aKey = scopedFor("stamps:v1", "uid1", "farmA");
  const bKey = scopedFor("stamps:v1", "uid1", "farmB");
  const aStamp: Stamp = { at: "2020-01-01", hash: "h", deletedAt: null, body: {}, fieldId: "" };
  const aBook: StampBook = { "fields\told": aStamp };
  store.set(aKey, aBook);
  const bStamps = (store.get(bKey) as StampBook) ?? {};
  const send = rowsForUpload([], bStamps, [], new Set(), new Date().toISOString());
  assert.equal(send.length, 0);
  assert.deepEqual(store.get(aKey), aBook);
});
test("G-4 7 farm write guard", () => {
  assert.equal(farmWriteTarget("A", "A"), "A");
  assert.equal(farmWriteTarget("A", "B"), null);
  assert.equal(farmWriteTarget("A", null), null);
  assert.equal(farmWriteTarget(null, "B"), "B");
  assert.equal(farmWriteTarget(null, null), undefined);
});
test("G-4 8 source pins", () => {
  const focus = readFileSync(new URL("../../components/field/focus.tsx", import.meta.url), "utf8");
  assert.ok(focus.indexOf("roleChip(!!props.owner, props.role)") === -1);
  assert.ok(focus.indexOf("+ New farm") !== -1);
  assert.ok(focus.indexOf('"People"') !== -1 || focus.indexOf(">People<") !== -1);
  assert.ok(focus.indexOf("People and roles") === -1);
  assert.ok(focus.indexOf("MasterEntry") !== -1);
  assert.ok(focus.indexOf('sync.tone !== "ok"') !== -1);
  assert.ok(focus.indexOf("Not signed in") !== -1);
  assert.ok(focus.indexOf("Fields are on this phone only") !== -1);
  assert.ok(focus.indexOf("AccountSheet") === -1);
  const css = readFileSync(new URL("../../account-menu.css", import.meta.url), "utf8");
  assert.ok(css.indexOf(".am-farm-row") !== -1);
  assert.ok(css.indexOf(".am-new-farm") !== -1);
  const styles = readFileSync(new URL("../../styles.css", import.meta.url), "utf8");
  assert.ok(styles.indexOf(".am-farm-row") === -1);
  const server = readFileSync(new URL("./server.ts", import.meta.url), "utf8");
  assert.ok(server.indexOf("createEmptyFarm") !== -1);
  assert.ok(server.indexOf("createFarm") !== -1 || server.indexOf("newFarm") !== -1);
});
test("G-4 9 state key is farm-aware", () => {
  assert.equal(stateKeyFor("uid1", "farmA"), "state::uid1::farmA");
  assert.equal(stateKeyFor("uid1", ""), "state::uid1");
  assert.equal(stateKeyFor("", "farmA"), "state");
});
test("G-4 10 journal key is farm-aware", () => {
  assert.equal(journalKeyFor("uid1", "farmA"), "fv.phone.book.v1::uid1::farmA");
  assert.equal(journalKeyFor("uid1", ""), "fv.phone.book.v1::uid1");
  assert.equal(journalKeyFor("", "farmA"), "fv.phone.book.v1");
});
