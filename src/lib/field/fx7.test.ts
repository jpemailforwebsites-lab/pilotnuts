import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { stableAppUser } from "../auth/stable-user.ts";
import { kick, registerTask, resetSchedulerForTest } from "../sync/scheduler.ts";
import { FX7_SWEEP_FLAG, sweepFastForwardDeviceConflicts } from "./season-plan.ts";

// Same localStorage shim as fx1.test.ts (copied, not imported: importing a test file re-runs its tests).
const store = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", {
  configurable: true,
  value: {
    getItem: (key: string) => (store.has(key) ? store.get(key)! : null),
    setItem: (key: string, value: string) => { store.set(key, String(value)); },
    removeItem: (key: string) => { store.delete(key); },
    clear: () => { store.clear(); },
    key: (index: number) => [...store.keys()][index] ?? null,
    get length() { return store.size; },
  },
});

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
const LIST = "farm.outbox.conflicts.v1";
const FX6 = "farm.outbox.conflicts.fx6";
const FX7 = "farm.outbox.conflicts.fx7";
const T0 = "2026-11-18T15:47:31.100Z";
const T1 = "2026-11-18T15:47:31.142Z";

const tick = () => new Promise<void>((done) => setTimeout(done, 0));
const sleep = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));
async function until(check: () => boolean, ms = 3000): Promise<void> {
  const end = Date.now() + ms;
  while (!check() && Date.now() < end) await sleep(10);
}
function gate() {
  let open!: () => void;
  const wait = new Promise<void>((done) => { open = done; });
  return { wait, open };
}
function setOnline(value: boolean | null, saved: PropertyDescriptor | undefined): void {
  if (value === null) {
    if (saved) Object.defineProperty(globalThis, "navigator", saved);
    else delete (globalThis as { navigator?: unknown }).navigator;
    return;
  }
  Object.defineProperty(globalThis, "navigator", { configurable: true, value: { onLine: value } });
}

test("FX-7 1 Stable user", () => {
  const a = { id: "u1", displayName: "J", primaryEmail: "j@x", profileImageUrl: null, isDevFallback: false };
  const b = { ...a };
  assert.equal(stableAppUser(a, b), a);
  for (const changed of [
    { ...a, id: "u2" },
    { ...a, displayName: "K" },
    { ...a, primaryEmail: "k@x" },
    { ...a, profileImageUrl: "https://x/p.png" },
    { ...a, isDevFallback: true },
  ]) {
    assert.equal(stableAppUser(a, changed), changed);
  }
  assert.equal(stableAppUser(null, a), a);
  assert.equal(stableAppUser(a, null), null);
  assert.equal(stableAppUser(null, null), null);
});

test("FX-7 2 Sync effects key on the user id (source check)", () => {
  const app = readFileSync(join(root, "src/components/field/field-app.tsx"), "utf8");
  assert.equal(app.match(/hydrated,\s*\w+\.user,\s*\w+\.editor\]/g)?.length ?? 0, 0);
  assert.ok((app.match(/hydrated,\s*\w+\.user\?\.id \?\? null,\s*\w+\.editor\]/g) ?? []).length >= 3);
  const user = readFileSync(join(root, "src/lib/auth/use-current-user.ts"), "utf8");
  assert.ok(user.includes("stableAppUser("), "use-current-user calls stableAppUser");
  assert.ok(user.includes("useRef"), "use-current-user keeps the last user in a ref");
});

test("FX-7 3 No overlapping runs across re-registration", async () => {
  resetSchedulerForTest();
  const saved = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  try {
    let active = 0;
    let max = 0;
    let calls1 = 0;
    let calls2 = 0;
    const d1 = gate();
    const d2 = gate();
    const stop1 = registerTask({
      name: "fx7-a" as never,
      interval: 60_000,
      cap: 60_000,
      run: async () => { calls1 += 1; active += 1; max = Math.max(max, active); await d1.wait; active -= 1; },
    });
    await tick();
    assert.equal(calls1, 1);
    stop1();
    const stop2 = registerTask({
      name: "fx7-a" as never,
      interval: 60_000,
      cap: 60_000,
      run: async () => { calls2 += 1; active += 1; max = Math.max(max, active); await d2.wait; active -= 1; },
    });
    await tick();
    await tick();
    assert.equal(calls2, 0, "the new task waits for the old run");
    d1.open();
    await until(() => calls2 === 1);
    assert.equal(calls2, 1, "the new task runs right after the old run settles");
    assert.equal(max, 1);
    d2.open();
    await tick();
    stop2();

    // A timer that fires while the line is down must not hold the slot (it never ran).
    let calls3 = 0;
    let calls4 = 0;
    const stop3 = registerTask({ name: "fx7-c" as never, interval: 60_000, cap: 60_000, startIn: 20, run: () => { calls3 += 1; return { ok: true }; } });
    setOnline(false, saved);
    await sleep(60);
    assert.equal(calls3, 0);
    setOnline(null, saved);
    stop3();
    const stop4 = registerTask({ name: "fx7-c" as never, interval: 60_000, cap: 60_000, run: () => { calls4 += 1; return { ok: true }; } });
    await until(() => calls4 === 1, 1000);
    assert.equal(calls4, 1, "a skipped offline run never blocks the next task");
    stop4();
  } finally {
    setOnline(null, saved);
    resetSchedulerForTest();
  }
});

test("FX-7 4 Kick while running still yields one follow-up", async () => {
  resetSchedulerForTest();
  try {
    let runs = 0;
    let active = 0;
    let max = 0;
    const d = gate();
    const stop = registerTask({
      name: "fx7-b" as never,
      interval: 60_000,
      cap: 60_000,
      run: async () => { runs += 1; active += 1; max = Math.max(max, active); await d.wait; active -= 1; },
    });
    await tick();
    assert.equal(runs, 1);
    kick("fx7-b" as never);
    kick("fx7-b" as never);
    d.open();
    await until(() => runs === 2);
    await sleep(300);
    assert.equal(runs, 2, "two kicks during a run give exactly one follow-up");
    assert.equal(max, 1);
    stop();

    // A kick on a re-registered task while the old run is in flight is folded into the hand-off run.
    let old = 0;
    let fresh = 0;
    const d2 = gate();
    const stopOld = registerTask({ name: "fx7-d" as never, interval: 60_000, cap: 60_000, run: async () => { old += 1; active += 1; max = Math.max(max, active); await d2.wait; active -= 1; } });
    await tick();
    stopOld();
    const stopNew = registerTask({ name: "fx7-d" as never, interval: 60_000, cap: 60_000, run: async () => { fresh += 1; active += 1; max = Math.max(max, active); active -= 1; } });
    kick("fx7-d" as never);
    kick("fx7-d" as never);
    await tick();
    assert.equal(fresh, 0);
    d2.open();
    await until(() => fresh === 1);
    await sleep(300);
    assert.equal(old, 1);
    assert.equal(fresh, 1);
    assert.equal(max, 1);
    stopNew();
  } finally {
    resetSchedulerForTest();
  }
});

test("FX-7 5 Second one-time sweep", () => {
  store.clear();
  const A = { recordId: "A", collection: "device-lab-report", local: { value: {}, updatedAt: T0, author: "This device" }, remote: { value: {}, updatedAt: T1, author: "Another device" } };
  const B = { recordId: "B", collection: "device-lab-report", local: { value: {}, updatedAt: T1, author: "This device" }, remote: { value: {}, updatedAt: T0, author: "Another device" } };
  const C = { recordId: "C", collection: "stock-bottle", local: { value: {}, updatedAt: T0, author: "This device" }, remote: { value: {}, updatedAt: T1, author: "Another device" } };
  const D = { recordId: "D", collection: "fields", local: { value: {}, updatedAt: T0, author: "This device" }, remote: { value: {}, updatedAt: T1, author: "Other device" } };
  const same = { ...A, recordId: "S", remote: { ...A.remote, updatedAt: T0 } };
  const ids = () => (JSON.parse(localStorage.getItem(LIST) || "[]") as ({ recordId?: string } | null)[]).map((r) => r?.recordId ?? null);
  assert.equal(FX7_SWEEP_FLAG, FX7);
  localStorage.setItem(LIST, JSON.stringify([A, B, C, D, same]));
  localStorage.setItem(FX6, "1");
  assert.equal(sweepFastForwardDeviceConflicts(), 0);
  assert.deepEqual(ids(), ["A", "B", "C", "D", "S"]);
  assert.equal(sweepFastForwardDeviceConflicts(FX7_SWEEP_FLAG), 1);
  assert.deepEqual(ids(), ["B", "C", "D", "S"]);
  assert.equal(localStorage.getItem(FX7), "1");
  const stored = JSON.parse(localStorage.getItem(LIST) || "[]") as unknown[];
  localStorage.setItem(LIST, JSON.stringify([...stored, { ...A, recordId: "A2" }]));
  assert.equal(sweepFastForwardDeviceConflicts(FX7_SWEEP_FLAG), 0);
  assert.deepEqual(ids(), ["B", "C", "D", "S", "A2"]);
  store.clear();
  localStorage.setItem(LIST, JSON.stringify([null, 7, { recordId: "N", collection: "device-lab-report" }, A]));
  assert.equal(sweepFastForwardDeviceConflicts(FX7_SWEEP_FLAG), 1);
  assert.deepEqual(ids(), [null, null, "N"]);
  assert.equal(localStorage.getItem(FX6), null, "the fx7 sweep leaves the fx6 flag alone");
  store.clear();
  localStorage.setItem(LIST, "{not json");
  assert.equal(sweepFastForwardDeviceConflicts(FX7_SWEEP_FLAG), 0);
  assert.equal(localStorage.getItem(LIST), "{not json");
  assert.equal(localStorage.getItem(FX7), "1");
});

test("FX-7 6 Wiring (source check)", () => {
  const walk = (dir: string, hits: string[] = []): string[] => {
    for (const name of readdirSync(dir)) {
      const path = join(dir, name);
      if (statSync(path).isDirectory()) walk(path, hits);
      else if (name.endsWith(".ts") || name.endsWith(".tsx")) hits.push(path);
    }
    return hits;
  };
  const app = readFileSync(join(root, "src/components/field/field-app.tsx"), "utf8");
  const listen = app.search(/addEventListener\(\s*["`]fv-outbox-conflict["'`]/);
  assert.ok(listen > 0, "conflict listener");
  const effect = app.slice(app.lastIndexOf("useEffect(", listen), listen);
  const fx6 = effect.indexOf("sweepFastForwardDeviceConflicts();");
  const fx7 = effect.indexOf("sweepFastForwardDeviceConflicts(FX7_SWEEP_FLAG);");
  const read = effect.indexOf("loadConflicts(");
  assert.ok(fx6 >= 0 && fx7 > fx6 && read > fx7, "fx6 sweep, then fx7 sweep, then the first read");
  const sched = readFileSync(join(root, "src/lib/sync/scheduler.ts"), "utf8");
  assert.match(sched, /export function registerTask\(/);
  assert.match(sched, /export function kick\(/);
  const exec = sched.slice(sched.indexOf("async function execute("), sched.indexOf("function bindListeners("));
  const claim = exec.indexOf("inFlight.set(task.name, task)");
  assert.ok(claim > exec.indexOf("!lineOn()") && claim > exec.indexOf("task.running = true"), "the slot is taken only when the run really starts");
  const files = walk(join(root, "src")).filter((path) => !path.endsWith(".test.ts"));
  for (const text of ["Same record edited on two devices. Pick one.", "Another device", "This device", "Keep this", "Needs a look", "Other device"]) {
    assert.ok(files.some((path) => readFileSync(path, "utf8").includes(text)), text);
  }
});
