import assert from "node:assert/strict";
import { mock, test } from "node:test";
import { jitterBackoffMs } from "../sync/backoff.ts";
import {
  kick,
  noteOnline,
  registerTask,
  resetSchedulerForTest,
  seenFailure,
  setLineForTest,
  syncDebug,
  taskFailures,
} from "../sync/scheduler.ts";

function micro(): Promise<void> {
  return Promise.resolve();
}

test("U1 scheduler single-flight: 20 kicks during a run produce one follow-up", async () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  try {
    setLineForTest(true);
    const gate: { go: () => void } = { go: () => undefined };
    let runs = 0;
    const stop = registerTask({
      name: "field",
      interval: 60_000,
      pendingInterval: 1_000,
      cap: 60_000,
      run: () => new Promise((resolve) => {
        runs += 1;
        gate.go = () => resolve({ ok: true });
      }),
    });
    mock.timers.tick(1);
    await micro();
    assert.equal(runs, 1);
    for (let i = 0; i < 20; i += 1) kick("field");
    assert.equal(runs, 1);
    assert.equal(syncDebug().tasks.field?.maxConcurrent, 1);
    gate.go();
    await micro();
    await micro();
    mock.timers.tick(1_000);
    await micro();
    assert.equal(runs, 2);
    assert.equal(syncDebug().tasks.field?.maxConcurrent, 1);
    assert.equal(syncDebug().tasks.field?.runs, 2);
    gate.go();
    await micro();
    stop();
  } finally {
    resetSchedulerForTest();
    mock.timers.reset();
  }
});

test("U2 backoff stays inside full jitter, online resets, offline arms only the probe", async () => {
  const cap = 60_000;
  for (let n = 1; n <= 10; n += 1) {
    const base = Math.min(cap, 2_000 * 2 ** n);
    const low = jitterBackoffMs(n, cap, () => 0);
    const high = jitterBackoffMs(n, cap, () => 1);
    assert.equal(low, Math.round(base * 0.5));
    assert.equal(high, Math.round(base));
    for (let i = 0; i < 8; i += 1) {
      const wait = jitterBackoffMs(n, cap, Math.random);
      assert.ok(wait >= Math.round(base * 0.5) - 1 && wait <= Math.round(base) + 1, `${n} ${wait} base ${base}`);
    }
  }
  const wide = 5 * 60 * 1000;
  const wideBase = Math.min(wide, 2_000 * 2 ** 8);
  assert.equal(jitterBackoffMs(8, wide, () => 1), Math.round(wideBase));

  mock.timers.enable({ apis: ["setTimeout"] });
  try {
    setLineForTest(true);
    let runs = 0;
    const stop = registerTask({
      name: "sends",
      interval: 20_000,
      cap: 60_000,
      run: async () => {
        runs += 1;
        return { ok: false, errorKind: "network", status: 0 };
      },
    });
    mock.timers.tick(1);
    await micro();
    await micro();
    assert.equal(runs, 1);
    assert.equal(taskFailures("sends"), 1);
    noteOnline();
    assert.equal(taskFailures("sends"), 0);
    stop();
    mock.timers.reset();
    mock.timers.enable({ apis: ["setTimeout"] });

    setLineForTest(false);
    let probeRuns = 0;
    const stopProbe = registerTask({
      name: "device",
      interval: 20_000,
      cap: 5 * 60 * 1000,
      run: async () => {
        probeRuns += 1;
        return { ok: false, errorKind: "network", status: 0 };
      },
    });
    const armed = syncDebug();
    assert.equal(armed.tasks.device?.nextAt ?? 0, 0);
    assert.equal(armed.timers, 1);
    mock.timers.tick(119_000);
    await micro();
    assert.equal(probeRuns, 0);
    mock.timers.tick(1_000);
    await micro();
    await micro();
    assert.equal(probeRuns, 1);
    const after = syncDebug();
    assert.equal(after.tasks.device?.nextAt ?? 0, 0);
    assert.equal(after.timers, 1);
    stopProbe();
  } finally {
    resetSchedulerForTest();
    mock.timers.reset();
  }
});

test("U3 a repeated identical failure writes nothing and sets no state after the first", async () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  try {
    setLineForTest(true);
    const writes: string[] = [];
    const sets: string[] = [];
    const storage = { setItem: (key: string, _value?: string) => { writes.push(key); } };
    let runs = 0;
    const stop = registerTask({
      name: "role",
      interval: 60_000,
      cap: 60_000,
      run: () => {
        runs += 1;
        const repeat = seenFailure("role", "network", 503);
        if (!repeat) {
          sets.push("down");
          storage.setItem("farm.pending.ops.v1", "1");
        }
        return { ok: false, errorKind: "network", status: 503 };
      },
    });
    for (let i = 0; i < 4; i += 1) {
      mock.timers.tick(60_000);
      await micro();
      await micro();
    }
    assert.ok(runs >= 2, `runs ${runs}`);
    assert.equal(sets.length, 1);
    assert.equal(writes.length, 1);
    stop();
  } finally {
    resetSchedulerForTest();
    mock.timers.reset();
  }
});
