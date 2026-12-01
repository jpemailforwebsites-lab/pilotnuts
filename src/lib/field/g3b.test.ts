import assert from "node:assert/strict";
import { test } from "node:test";
import {
  FARM_CACHE_KEYS,
  CLASS_A_PREFIXES,
  CLASS_C_KEYS,
  LIVE_OWNER_KEY,
  SCOPE_G3_KEY,
  DEVSYNC_ADOPT_FLAG,
  UNCLAIMED,
  scopedStorageKey,
  switchLiveAccount,
  adoptScopeG3,
  journalWriteTarget,
  stashFarmCache,
  blankLiveFarmCache,
  adoptDevsyncLegacyPure,
} from "./account-scope.ts";
import { rowsForUpload, type StampBook, type DeviceRecord } from "./device-records.ts";

function fakeStorage(initial: Record<string, string> = {}) {
  const store = new Map<string, string>(Object.entries(initial));
  return {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => { store.set(k, v); },
    removeItem: (k: string) => { store.delete(k); },
    key: (i: number) => [...store.keys()][i] ?? null,
    get length() { return store.size; },
    _map: store,
  } as Storage & { _map: Map<string, string> };
}

test("G-3b 1 key classes", () => {
  const required = [
    "fv.phone.book.v1", "fv.activePick", "fieldview.sends.v1",
    "fieldview.stock.ledger.v1", "fieldview.stock.lots.v1",
    "fv.budgetStage.v1", "fieldview.nutrient.v1", "fv.home.card.v1",
    "fv.warn.snooze", "fv.plan.side",
    "fv.season.targets.v1", "fieldview.plan.last-yield.v1",
    "fv.plan.evidence.v1", "fieldview.soil.labtests.v1", "fv.soil.v1",
    "fieldview.stock.cabinets.v1", "fieldview.stock.cabinet-place.v1",
    "fieldview.stock.cabinet-order.v1", "fieldview.stock.suppliers.v1",
    "fieldview.stock.locations.v1", "fieldview.stock.rei.v1",
    "fieldview.stock.clearance.v1", "fieldview.stock.reorder.v1",
    "fv.greenhouse.v1", "fv.wx.module.v1",
    "fieldview.stages.v1", "fieldview.snapshots.v1", "fieldview.snapshots.index.v1",
    "fieldview.stock.bottles.v1", "fieldview.stock.undo.v1",
    "farm.outbox.conflicts.v1", "farm.pending.ops.v1", "fv.sends.v1",
    "farm.error.log", "farm.audit.log",
    "fieldview-reminder-sent", "fieldview-reminder-mail", "fieldview-reminder-prefs",
  ];
  for (const k of required) assert.ok(FARM_CACHE_KEYS.includes(k), "missing " + k);
  assert.ok(CLASS_A_PREFIXES.includes("fv.warn."));
  assert.ok(CLASS_A_PREFIXES.includes("fv.devsync."));
  const forbidden = [
    "fv.walkSnake.v2", "fv.miniMap", "fv.pheno.display.v1", "fv.swBoot38",
    "fv.preGateSwept", "farm.outbox.conflicts.fx6", "farm.outbox.conflicts.fx7",
    "fieldview.stock.ledger.migrated.v1", "fieldview.plan.yield-migrated.v1", "farm.migrated.v1",
    LIVE_OWNER_KEY, SCOPE_G3_KEY, DEVSYNC_ADOPT_FLAG, "premigrate:v1", "fv.lastUser", "fv.lastRole",
  ];
  for (const k of forbidden) {
    assert.ok(!FARM_CACHE_KEYS.includes(k), "forbidden " + k);
  }
  for (const k of ["fv.preGateSwept", "farm.outbox.conflicts.fx6", "farm.outbox.conflicts.fx7",
    "fieldview.plan.yield-migrated.v1", LIVE_OWNER_KEY, SCOPE_G3_KEY, DEVSYNC_ADOPT_FLAG]) {
    assert.ok(CLASS_C_KEYS.includes(k), "class-C missing " + k);
  }
});

test("G-3b 2 A to B switch", () => {
  const s = fakeStorage({
    "fv.phone.book.v1": "{\"ops\":[{\"id\":\"a\"}]}",
    "fv.activePick": "field-a",
    "fv.warn.f1": "warn-a",
    "fv.devsync.plan-target.v1": "1|iso",
    [scopedStorageKey("fv.activePick", "B")]: "field-b",
    [LIVE_OWNER_KEY]: "A",
  });
  switchLiveAccount("B", s);
  assert.equal(s.getItem("fv.phone.book.v1"), null);
  assert.equal(s.getItem("fv.activePick"), "field-b");
  assert.equal(s.getItem("fv.warn.f1"), null);
  assert.equal(s.getItem(scopedStorageKey("fv.phone.book.v1", "A")), "{\"ops\":[{\"id\":\"a\"}]}");
  assert.equal(s.getItem(scopedStorageKey("fv.activePick", "A")), "field-a");
  assert.equal(s.getItem(LIVE_OWNER_KEY), "B");
  const before = JSON.stringify([...s._map]);
  switchLiveAccount("B", s);
  assert.equal(JSON.stringify([...s._map]), before);
  s.removeItem("fv.phone.book.v1");
  stashFarmCache("A", s);
  assert.equal(s.getItem(scopedStorageKey("fv.phone.book.v1", "A")), "{\"ops\":[{\"id\":\"a\"}]}");
});

test("G-3b 3 sign-out blanks live, keeps slots and class-C; blankLive does not clear owner", () => {
  const journal = JSON.stringify({
    ops: [{ id: "op-a" }],
    bases: [{ id: "b1", version: 1, fx9: "eq" }],
  });
  const s = fakeStorage({
    "fv.phone.book.v1": journal,
    "fv.activePick": "field-a",
    "farm.outbox.conflicts.fx6": "flag",
    "fv.preGateSwept": "1",
    [LIVE_OWNER_KEY]: "A",
    [SCOPE_G3_KEY]: "1",
  });
  const beforeC = {
    fx6: s.getItem("farm.outbox.conflicts.fx6"),
    pre: s.getItem("fv.preGateSwept"),
  };
  switchLiveAccount("", s);
  assert.equal(s.getItem("fv.phone.book.v1"), null);
  assert.equal(s.getItem("fv.activePick"), null);
  assert.equal(s.getItem(scopedStorageKey("fv.phone.book.v1", "A")), journal);
  assert.equal(s.getItem(LIVE_OWNER_KEY), "");
  assert.equal(s.getItem("farm.outbox.conflicts.fx6"), beforeC.fx6);
  assert.equal(s.getItem("fv.preGateSwept"), beforeC.pre);
  const stashed = JSON.parse(s.getItem(scopedStorageKey("fv.phone.book.v1", "A"))!);
  assert.equal(stashed.bases[0].fx9, "eq");
  // blankLiveFarmCache does not clear liveOwner
  s.setItem(LIVE_OWNER_KEY, "A");
  s.setItem("fv.activePick", "x");
  blankLiveFarmCache(s);
  assert.equal(s.getItem("fv.activePick"), null);
  assert.equal(s.getItem(LIVE_OWNER_KEY), "A");
});

test("G-3b 4 adoption with lastUser, no liveOwner", () => {
  const s = fakeStorage({
    "fv.phone.book.v1": "{\"fields\":[]}",
    "fv.activePick": "field-j",
  });
  const snap = JSON.stringify([...s._map]);
  adoptScopeG3("jordin", s);
  assert.equal(s.getItem(LIVE_OWNER_KEY), "jordin");
  assert.equal(s.getItem(SCOPE_G3_KEY), "1");
  assert.equal(s.getItem("fv.phone.book.v1"), "{\"fields\":[]}");
  assert.equal(s.getItem("fv.activePick"), "field-j");
  adoptScopeG3("other", s);
  assert.equal(s.getItem(LIVE_OWNER_KEY), "jordin");
  assert.equal(
    JSON.stringify([...s._map.entries()].filter(([k]) => k !== SCOPE_G3_KEY && k !== LIVE_OWNER_KEY)),
    JSON.stringify(JSON.parse(snap).filter(([k]: [string, string]) => k !== SCOPE_G3_KEY && k !== LIVE_OWNER_KEY)),
  );
});

test("G-3b 5 adoption no owner copies to unclaimed, nothing deleted", () => {
  const s = fakeStorage({
    "fv.phone.book.v1": "{\"ops\":[]}",
    "fv.warn.x": "1",
  });
  adoptScopeG3(null, s);
  assert.equal(s.getItem(LIVE_OWNER_KEY), "");
  assert.equal(s.getItem(SCOPE_G3_KEY), "1");
  assert.equal(s.getItem("fv.phone.book.v1"), "{\"ops\":[]}");
  assert.equal(s.getItem(scopedStorageKey("fv.phone.book.v1", UNCLAIMED)), "{\"ops\":[]}");
  assert.equal(s.getItem(scopedStorageKey("fv.warn.x", UNCLAIMED)), "1");
});

test("G-3b 6 pure devsync adoption", async () => {
  const mem = new Map<string, unknown>();
  mem.set("stamps:v1", { a: 1 });
  mem.set("outbox:v1", []);
  mem.set("files:v1", { f: 1 });
  mem.set("premigrate:v1", { snap: true });
  mem.set("stamps:v1::B", { b: 1 });
  const storage = fakeStorage({});
  const get = async (k: string) => mem.get(k) ?? null;
  const put = async (k: string, v: unknown) => { mem.set(k, v); };
  const del = async (k: string) => { mem.delete(k); };
  await adoptDevsyncLegacyPure({ get, put, del, liveOwner: "A", storage });
  assert.deepEqual(mem.get("stamps:v1::A"), { a: 1 });
  assert.equal(mem.has("stamps:v1"), false);
  assert.deepEqual(mem.get("premigrate:v1"), { snap: true });
  assert.deepEqual(mem.get("stamps:v1::B"), { b: 1 });
  assert.equal(storage.getItem(DEVSYNC_ADOPT_FLAG), "1");
  // second run is no-op
  mem.set("stamps:v1", { shouldNotMove: true });
  await adoptDevsyncLegacyPure({ get, put, del, liveOwner: "A", storage });
  assert.equal(mem.has("stamps:v1"), true);
  // no owner → unclaimed, and dest-exists does not delete
  const mem2 = new Map<string, unknown>();
  mem2.set("stamps:v1", { u: 1 });
  mem2.set("stamps:v1::unclaimed", { already: true });
  const storage2 = fakeStorage({});
  await adoptDevsyncLegacyPure({
    get: async (k) => mem2.get(k) ?? null,
    put: async (k, v) => { mem2.set(k, v); },
    del: async (k) => { mem2.delete(k); },
    liveOwner: "",
    storage: storage2,
  });
  assert.deepEqual(mem2.get("stamps:v1::unclaimed"), { already: true });
  assert.equal(mem2.has("stamps:v1"), true); // not deleted
});

test("G-3b 7 no tombstone after switch to empty slot", () => {
  const live: DeviceRecord[] = [];
  const stamps: StampBook = {};
  const outbox: DeviceRecord[] = [];
  const flagged = new Set<string>();
  const now = "2026-11-20T00:00:00.000Z";
  const result = rowsForUpload(live, stamps, outbox, flagged, now);
  assert.equal(result.length, 0);
  const oldStamps: StampBook = {
    "plan-target\tid1": { at: now, hash: "h", deletedAt: null, body: {}, fieldId: "f" },
  };
  const withStamp = rowsForUpload([], oldStamps, [], flagged, now);
  assert.equal(withStamp.length, 1);
  assert.equal(withStamp[0]!.deletedAt, now);
});

test("G-3b 8 write guard", () => {
  assert.equal(journalWriteTarget("A", "A"), "A");
  assert.equal(journalWriteTarget("A", "B"), null);
  assert.equal(journalWriteTarget("A", null), null);
  assert.equal(journalWriteTarget(null, "A"), "A");
  assert.equal(journalWriteTarget(null, null), undefined);
});
