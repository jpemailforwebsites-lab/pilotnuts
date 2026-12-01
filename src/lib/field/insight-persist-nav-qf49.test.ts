import { describe, it, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { nextInsightUnlocked, activeNavTab } from "./insight-persist-nav-qf49.ts";

const store = new Map<string, string>();
globalThis.localStorage = {
  getItem: (key: string) => store.get(key) ?? null,
  setItem: (key: string, value: string) => { store.set(key, value); },
  removeItem: (key: string) => { store.delete(key); },
  clear: () => { store.clear(); },
} as Storage;

describe("QF-49 nextInsightUnlocked", () => {
  it("keeps stored true while loading even with empty userId", () => {
    assert.equal(
      nextInsightUnlocked({
        userId: "",
        paidFlag: undefined,
        loading: true,
        stored: true,
      }),
      true,
    );
  });

  it("restores stored true once userId is known and not paid", () => {
    assert.equal(
      nextInsightUnlocked({
        userId: "u1",
        paidFlag: false,
        loading: false,
        stored: true,
      }),
      true,
    );
  });

  it("unlocks when the farm is paid", () => {
    assert.equal(
      nextInsightUnlocked({
        userId: "u1",
        paidFlag: true,
        loading: false,
        stored: false,
      }),
      true,
    );
  });

  it("stays locked when nothing stored and not paid", () => {
    assert.equal(
      nextInsightUnlocked({
        userId: "u1",
        paidFlag: false,
        loading: false,
        stored: false,
      }),
      false,
    );
  });
});

describe("QF-49 real storage round-trip", () => {
  const KEY = "fv.insight.unlocked.u1";
  beforeEach(() => {
    if (typeof localStorage !== "undefined") localStorage.clear();
  });
  afterEach(() => {
    if (typeof localStorage !== "undefined") localStorage.clear();
  });

  it("survives the load order [no id] → [id u1]", () => {
    if (typeof localStorage !== "undefined") {
      localStorage.setItem(KEY, "1");
    }
    let state = nextInsightUnlocked({
      userId: "",
      paidFlag: undefined,
      loading: true,
      stored: typeof localStorage !== "undefined" && localStorage.getItem(KEY) === "1",
    });
    assert.equal(state, true);
    state = nextInsightUnlocked({
      userId: "u1",
      paidFlag: false,
      loading: false,
      stored: typeof localStorage !== "undefined" && localStorage.getItem(KEY) === "1",
    });
    assert.equal(state, true);
  });
});

describe("QF-49 activeNavTab", () => {
  it("keeps Field lit for valve/varietal/thresholds opened from Field", () => {
    assert.equal(activeNavTab({ tab: "data", openSheet: "valve", fromField: true }), "field");
    assert.equal(activeNavTab({ tab: "data", openSheet: "varietal", fromField: true }), "field");
    assert.equal(activeNavTab({ tab: "data", openSheet: "thresholds", fromField: true }), "field");
  });

  it("keeps Data lit for a valve list opened from the Data tab", () => {
    assert.equal(activeNavTab({ tab: "data", openSheet: "valve", fromField: false }), "data");
  });
});
