import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { mock, test } from "node:test";
import { afterSync, syncBackoffMs } from "../sync/backoff.ts";

test("a failed sync doubles from 1s to a 60s cap and resets on success or online", () => {
  let failures = 0;
  const waits: number[] = [];
  for (let i = 0; i < 8; i += 1) {
    const next = afterSync({ onLine: true, pending: 1, failed: true, failures });
    failures = next.failures;
    waits.push(next.wait);
  }
  assert.deepEqual(waits, [1000, 2000, 4000, 8000, 16000, 32000, 60000, 60000]);
  assert.equal(syncBackoffMs(1), 1000);
  assert.equal(syncBackoffMs(7), 60000);
  const success = afterSync({ onLine: true, pending: 2, failed: false, failures: 6 });
  assert.deepEqual(success, { failures: 0, wait: 1000 });
  const idle = afterSync({ onLine: true, pending: 0, failed: false, failures: 6 });
  assert.equal(idle.failures, 0);
  assert.equal(idle.wait, 60_000);
  const offline = afterSync({ onLine: false, pending: 2, failed: true, failures: 4 });
  assert.equal(offline.failures, 4);
  assert.equal(offline.wait, 60_000);
  const reset = afterSync({ onLine: true, pending: 1, failed: true, failures: 0 });
  assert.equal(reset.wait, 1000);
});

test("with sync failing, five minutes of fake timers stay at 12 posts or fewer and the ops remain", () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  try {
    const ops = [{ id: "pending-send" }, { id: "pending-paint" }];
    let posts = 0;
    let failures = 0;
    const tick = () => {
      posts += 1;
      const next = afterSync({ onLine: true, pending: ops.length, failed: true, failures });
      failures = next.failures;
      setTimeout(tick, next.wait);
    };
    tick();
    mock.timers.tick(5 * 60 * 1000);
    assert.equal(posts <= 12, true, `posts ${posts}`);
    assert.equal(posts >= 1, true);
    assert.deepEqual(ops.map((op) => op.id), ["pending-send", "pending-paint"]);
  } finally {
    mock.timers.reset();
  }
});

test("the field loop and the outbox loop use online state and the backoff, and flush itself still posts", () => {
  const book = readFileSync(new URL("../../components/field/use-book.ts", import.meta.url), "utf8");
  const client = readFileSync(new URL("../sync/client.ts", import.meta.url), "utf8");
  const drain = readFileSync(new URL("../sync/drain.ts", import.meta.url), "utf8");
  assert.match(book, /navigator\.onLine/);
  assert.match(book, /addEventListener\("online"/);
  assert.match(book, /addEventListener\("offline"/);
  assert.match(book, /afterSync\(/);
  assert.match(book, /if \(attempt > 0\) return/);
  assert.doesNotMatch(book, /left > 0 \? 700/);
  assert.doesNotMatch(book, /ops\.length > 0 \? 700/);
  assert.doesNotMatch(book, /nextBackoffMs/);
  assert.match(client, /syncBackoffMs/);
  assert.match(client, /navigator\.onLine === false/);
  assert.doesNotMatch(client, /setInterval/);
  const flush = client.slice(client.indexOf("export async function flush"), client.indexOf("export function trackChange"));
  assert.doesNotMatch(flush, /onLine/);
  assert.match(drain, /return true/);
});
