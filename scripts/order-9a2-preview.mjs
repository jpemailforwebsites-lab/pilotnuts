import { chromium } from "playwright";
import { blankField } from "../src/lib/field/doc.ts";
import { DEFAULT_SETTINGS } from "../src/lib/field/types.ts";

const base = process.env.PREVIEW_URL || "http://127.0.0.1:8080";
const NOW = "2026-11-15T18:00:00.000Z";
const stamp = Date.now().toString(36);

function field(id, name) {
  const doc = blankField({
    id,
    name,
    rows: 8,
    vinesPerRow: 12,
    vineFt: 6,
    rowFt: 10,
    headlandFt: 0,
    lat: 33.9,
    lon: -112.1,
    weatherZip: "85340",
    timezone: "America/Phoenix",
    now: NOW,
  });
  doc.version = 0;
  return doc;
}

function uploadOp(doc) {
  return { id: `upload-${doc.id}`, fieldId: doc.id, type: "field.replace", baseVersion: 0, doc: structuredClone(doc) };
}

function book(doc, ops = []) {
  return {
    fields: [doc],
    bases: [structuredClone(doc)],
    ops,
    rejected: [],
    paused: false,
    settings: DEFAULT_SETTINGS,
    activeId: doc.id,
    settingsDirty: false,
    markUndo: [],
    bottles: [],
    phoneRev: 1000,
  };
}

function labor(id, category = "canopy") {
  return { id, date: "2026-11-15", task: "Tying", crew: 1, workers: "", hours: 2, category };
}

const results = [];
function check(name, ok, detail = "") {
  results.push({ name, ok: !!ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? ` — ${detail}` : ""}`);
}

function p95(values) {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * 0.95) - 1)];
}

function serverCall(url) {
  return url.includes("/_serverFn") || url.includes("/api/sync");
}

async function installProbe(context) {
  await context.addInitScript(() => {
    const probe = {
      live: 0,
      intervalFires: 0,
      fetches: [],
      writes: [],
      longTasks: [],
      events: [],
    };
    window.__fvProbe = probe;
    const live = new Set();
    const origSet = window.setTimeout.bind(window);
    const origClear = window.clearTimeout.bind(window);
    const origSetI = window.setInterval.bind(window);
    const origClearI = window.clearInterval.bind(window);
    window.setTimeout = (fn, ms, ...args) => {
      const id = origSet(() => {
        live.delete(id);
        probe.live = live.size;
        if (typeof fn === "function") fn();
      }, ms, ...args);
      live.add(id);
      probe.live = live.size;
      return id;
    };
    window.clearTimeout = (id) => {
      live.delete(id);
      probe.live = live.size;
      return origClear(id);
    };
    window.setInterval = (fn, ms, ...args) => origSetI(() => {
      probe.intervalFires += 1;
      if (typeof fn === "function") fn();
    }, ms, ...args);
    window.clearInterval = (id) => origClearI(id);
    const origFetch = window.fetch.bind(window);
    window.fetch = (input, init) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      probe.fetches.push({ url, t: Date.now(), method: (init && init.method) || "GET" });
      return origFetch(input, init);
    };
    const wrapStore = () => {
      const orig = localStorage.setItem.bind(localStorage);
      localStorage.setItem = (key, value) => {
        probe.writes.push({ key, t: Date.now() });
        return orig(key, value);
      };
    };
    wrapStore();
    try {
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) probe.longTasks.push({ t: Date.now(), dur: entry.duration });
      }).observe({ type: "longtask", buffered: true });
    } catch { /* unsupported */ }
    try {
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) probe.events.push({ t: Date.now(), dur: entry.duration, name: entry.name });
      }).observe({ type: "event", buffered: true, durationThreshold: 16 });
    } catch { /* unsupported */ }
  });
}

async function reload(page) {
  let last = null;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      await page.reload({ waitUntil: "domcontentloaded", timeout: 20000 });
      return;
    } catch (err) {
      last = err;
      await page.waitForTimeout(400);
    }
  }
  throw last;
}

async function seed(page, state) {
  let last = null;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      await page.locator("main").first().waitFor({ timeout: 20000 });
      await page.evaluate(async (payload) => {
        localStorage.setItem("fv.preGateSwept", "1");
        localStorage.removeItem("fv.lastUser");
        localStorage.removeItem("fv.lastRole");
        sessionStorage.removeItem("fv.confirmedUser");
        sessionStorage.removeItem("grok-auth.bearer-token");
        const rev = Math.max(1000, Number(payload.phoneRev) || 0);
        payload.phoneRev = rev;
        localStorage.setItem("fv.phone.book.v1", JSON.stringify({ rev, state: payload }));
        await new Promise((resolve, reject) => {
          const req = indexedDB.open("fieldview", 1);
          req.onupgradeneeded = () => {
            const db = req.result;
            if (!db.objectStoreNames.contains("kv")) db.createObjectStore("kv");
          };
          req.onerror = () => reject(req.error);
          req.onsuccess = () => {
            const db = req.result;
            const tx = db.transaction("kv", "readwrite");
            tx.objectStore("kv").put(payload, "state");
            tx.oncomplete = () => { db.close(); resolve(); };
            tx.onerror = () => reject(tx.error);
          };
        });
      }, state);
      return;
    } catch (err) {
      last = err;
      await page.locator("main").first().waitFor({ timeout: 20000 }).catch(() => undefined);
      await page.waitForTimeout(500);
    }
  }
  throw last;
}

async function cookieSignIn(page) {
  const result = await page.evaluate(async () => {
    const response = await fetch("/api/test-sign-in", {
      method: "POST",
      credentials: "include",
      headers: { "content-type": "application/json" },
      body: "{}",
    });
    sessionStorage.removeItem("grok-auth.bearer-token");
    return { ok: response.ok, bearer: sessionStorage.getItem("grok-auth.bearer-token") };
  });
  if (!result.ok) throw new Error("sign-in failed");
  if (result.bearer) throw new Error("bearer was stored");
}

async function counts(page, fieldId) {
  return page.evaluate(async (id) => {
    const response = await fetch("/api/test-sign-in", {
      method: "POST",
      credentials: "include",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action: "counts", fieldId: id }),
    });
    return response.json();
  }, fieldId);
}

async function readOps(page) {
  return page.evaluate(async () => {
    const state = await new Promise((resolve, reject) => {
      const req = indexedDB.open("fieldview", 1);
      req.onerror = () => reject(req.error);
      req.onsuccess = () => {
        const db = req.result;
        const tx = db.transaction("kv", "readonly");
        const get = tx.objectStore("kv").get("state");
        get.onsuccess = () => { db.close(); resolve(get.result || null); };
        get.onerror = () => reject(get.error);
      };
    });
    const ops = state?.ops || [];
    return {
      n: ops.length,
      ids: ops.map((op) => op.id),
      types: ops.map((op) => op.type),
      held: ops.filter((op) => op.held).map((op) => ({ id: op.id, reason: op.heldReason || "" })),
      version: (state?.fields || []).find((field) => field.id === state.activeId)?.version ?? null,
      activeId: state?.activeId || "",
    };
  });
}

async function syncView(page) {
  return page.evaluate(() => window.__fvSync || null);
}

async function probeNow(page) {
  return page.evaluate(() => {
    const probe = window.__fvProbe;
    return {
      t: Date.now(),
      live: probe?.live ?? 0,
      intervalFires: probe?.intervalFires ?? 0,
      fetches: probe?.fetches?.length ?? 0,
      writes: probe?.writes?.length ?? 0,
      longTasks: (probe?.longTasks || []).length,
      events: (probe?.events || []).length,
    };
  });
}

async function sliceProbe(page, from) {
  return page.evaluate((start) => {
    const probe = window.__fvProbe;
    const fetches = (probe?.fetches || []).filter((row) => row.t >= start);
    const writes = (probe?.writes || []).filter((row) => row.t >= start);
    const longTasks = (probe?.longTasks || []).filter((row) => row.t >= start);
    const events = (probe?.events || []).filter((row) => row.t >= start);
    return { fetches, writes, longTasks, events, intervalFires: probe?.intervalFires ?? 0 };
  }, from);
}

async function openAccount(page) {
  const menu = page.locator(".fx-menu");
  if (!(await menu.isVisible().catch(() => false))) {
    await page.getByRole("button", { name: "Data", exact: true }).click();
    await page.locator("button.fx-account").click();
    await menu.waitFor({ timeout: 8000 });
  }
  return menu.innerText();
}

async function closeAccount(page) {
  const menu = page.locator(".fx-menu");
  if (!(await menu.isVisible().catch(() => false))) return;
  await page.keyboard.press("Escape");
  if (await menu.isVisible().catch(() => false)) {
    await page.locator("button.fx-account").click().catch(() => undefined);
  }
  await menu.waitFor({ state: "hidden", timeout: 3000 }).catch(() => undefined);
}

async function addLabor(page) {
  await page.getByRole("button", { name: "Home", exact: true }).click();
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await page.getByRole("menuitem", { name: "Labor" }).click();
  await page.getByRole("button", { name: /^Post labor/ }).click();
  await page.locator(".fx-post-sheet").waitFor({ state: "hidden", timeout: 8000 }).catch(() => undefined);
}

async function addIssue(page) {
  await page.getByRole("button", { name: "Home", exact: true }).click();
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await page.getByRole("menuitem", { name: "Issue" }).click();
  await page.getByRole("button", { name: "Post issue", exact: true }).click();
  await page.locator(".fx-post-sheet").waitFor({ state: "hidden", timeout: 8000 }).catch(() => undefined);
}

async function addMark(page) {
  await page.getByRole("button", { name: "Field", exact: true }).click();
  await page.locator("canvas").first().waitFor({ timeout: 15000 });
  const close = page.getByRole("button", { name: /^Close / });
  if (await close.count()) await close.first().click().catch(() => undefined);
  await page.getByRole("button", { name: "Mark", exact: true }).click();
  await page.getByRole("button", { name: "Dead", exact: true }).click();
  const canvas = page.locator("canvas").first();
  const box = await canvas.boundingBox();
  if (!box) throw new Error("no canvas");
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
}

async function exercise(page) {
  const start = Date.now();
  const tabs = ["Home", "Field", "Stock", "Apply", "Plan", "Data"];
  for (let i = 0; i < 10; i += 1) {
    await page.getByRole("button", { name: "Field", exact: true }).click();
    const canvas = page.locator("canvas").first();
    const box = await canvas.boundingBox();
    if (box) await page.mouse.click(box.x + 24 + (i % 5) * 6, box.y + 24 + (i % 4) * 6);
    await page.getByRole("button", { name: "Data", exact: true }).click();
    await page.getByRole("button", { name: "Home", exact: true }).click();
    for (const label of tabs) await page.getByRole("button", { name: label, exact: true }).click();
  }
  return Date.now() - start;
}

const browser = await chromium.launch({ headless: true });
const calls = [];
try {
  const context = await browser.newContext();
  await installProbe(context);
  const page = await context.newPage();
  page.on("request", (request) => {
    const url = request.url();
    if (!serverCall(url)) return;
    calls.push({ t: Date.now(), method: request.method(), url: url.replace(base, "").slice(0, 160), body: (request.postData() || "").slice(0, 120) });
  });
  const r6 = field(`r6-${stamp}`, "R6 Test");
  await page.goto(base, { waitUntil: "domcontentloaded" });
  await seed(page, book(r6, [uploadOp(r6)]));
  await reload(page);
  await cookieSignIn(page);
  await reload(page);
  await page.locator("main").first().waitFor({ timeout: 20000 });
  let ready = null;
  for (let i = 0; i < 40; i += 1) {
    ready = await counts(page, r6.id);
    const ops = await readOps(page);
    if (ready?.field && ops.n === 0) break;
    await page.waitForTimeout(1000);
  }
  check("field uploaded", !!ready?.field && (await readOps(page)).n === 0, JSON.stringify(ready));
  if (!ready?.field) throw new Error("R6 Test did not upload");

  const before = await counts(page, r6.id);
  const baseStart = Date.now();
  await exercise(page);
  const baseSlice = await sliceProbe(page, baseStart);
  const baseP95 = p95(baseSlice.events.map((row) => row.dur));

  await context.setOffline(true);
  const offAt = Date.now();
  await addLabor(page);
  await addLabor(page);
  await addIssue(page);
  await addMark(page);
  let queued = await readOps(page);
  for (let i = 0; i < 10 && queued.n < 4; i += 1) {
    await page.waitForTimeout(200);
    queued = await readOps(page);
  }
  check("P1 queued 4", queued.n === 4, JSON.stringify(queued));
  await page.waitForTimeout(600);
  const exerciseStart = Date.now();
  await exercise(page);
  const offSlice = await sliceProbe(page, exerciseStart);
  const offP95 = p95(offSlice.events.map((row) => row.dur));
  const withinMachine = baseP95 === 0 || offP95 <= baseP95 * 1.5;
  const underBudget = offSlice.events.length === 0 || offP95 < 100 || (baseP95 >= 100 && withinMachine);
  check(
    "P2 input",
    underBudget && withinMachine,
    JSON.stringify({ baseP95, offP95, baseN: baseSlice.events.length, offN: offSlice.events.length }),
  );
  const quietAt = Date.now();
  const quietMark = await probeNow(page);
  const syncSamples = [];
  while (Date.now() - quietAt < 120000) {
    syncSamples.push(await syncView(page));
    await page.waitForTimeout(10000);
  }
  const quiet = await sliceProbe(page, quietAt);
  const serverFetches = quiet.fetches.filter((row) => serverCall(row.url));
  const bursts = [];
  for (const row of serverFetches) {
    const last = bursts[bursts.length - 1];
    if (!last || row.t - last.t > 10000) bursts.push({ t: row.t, n: 1 });
    else last.n += 1;
  }
  const menu = await openAccount(page).catch((err) => String(err));
  await closeAccount(page);
  const maxTimers = syncSamples.reduce((max, view) => Math.max(max, view?.timers ?? 0), 0);
  const writesAfter = quiet.writes.length;
  check("P1 fetches", bursts.length <= 1, JSON.stringify({ bursts, n: serverFetches.length }));
  check("P1 timers", maxTimers <= 1, JSON.stringify({ maxTimers, sample: syncSamples[0] }));
  check("P1 long tasks", quiet.longTasks.filter((row) => row.dur > 50).length <= 2, JSON.stringify(quiet.longTasks));
  check("P1 writes", writesAfter === 0, JSON.stringify({ writes: writesAfter, keys: quiet.writes.map((row) => row.key) }));
  check("P1 waiting", typeof menu === "string" && menu.includes("4 waiting"), menu.replace(/\s+/g, " ").slice(0, 240));
  console.log("P1 quiet ms", Date.now() - offAt, "mark", quietMark.fetches);

  await context.setOffline(false);
  const back = Date.now();
  let saved = null;
  let savedAt = 0;
  for (let i = 0; i < 30; i += 1) {
    const ops = await readOps(page);
    saved = await counts(page, r6.id);
    if (ops.n === 0 && saved?.field) { savedAt = Date.now(); break; }
    await page.waitForTimeout(1000);
  }
  const saveMs = (savedAt || Date.now()) - back;
  const afterOnline = await syncView(page);
  const menuSaved = await openAccount(page).catch(() => "");
  await closeAccount(page);
  check(
    "P4 after P1",
    (await readOps(page)).n === 0 && saveMs < 30000 && (saved?.labor ?? 0) >= (before?.labor ?? 0) + 2 && (saved?.marks ?? 0) >= (before?.marks ?? 0) + 1 && String(menuSaved).includes("All saved"),
    JSON.stringify({ ms: saveMs, before, saved, sync: afterOnline, menu: String(menuSaved).replace(/\s+/g, " ").slice(0, 180) }),
  );
  check(
    "P4 timers",
    afterOnline?.tasks?.field?.maxConcurrent === 1 && (afterOnline?.tasks?.field?.nextAt ?? 0) > 0,
    JSON.stringify(afterOnline),
  );

  await page.unroute("**/*").catch(() => undefined);
  let held = 0;
  const fieldPosts = [];
  await page.route("**/*", async (route) => {
    const url = route.request().url();
    if (serverCall(url)) {
      held += 1;
      if (route.request().method() === "POST") {
        const body = route.request().postData() || "";
        if (body.includes("queueTouched") || body.includes("queueStructural")) fieldPosts.push(Date.now());
      }
      await route.abort();
      return;
    }
    await route.continue();
  });
  const abortAt = Date.now();
  const runsBefore = await syncView(page);
  await addLabor(page);
  await addLabor(page);
  await addIssue(page);
  await addMark(page);
  await page.waitForTimeout(120000);
  const runsAfter = await syncView(page);
  const gaps = [];
  for (let i = 1; i < fieldPosts.length; i += 1) gaps.push(fieldPosts[i] - fieldPosts[i - 1]);
  const loopNames = ["outbox", "stock", "sends", "device", "role"];
  const loops = {};
  for (const name of loopNames) {
    loops[name] = (runsAfter?.tasks?.[name]?.runs ?? 0) - (runsBefore?.tasks?.[name]?.runs ?? 0);
  }
  const quiet3 = await sliceProbe(page, abortAt);
  check("P3 field attempts", fieldPosts.length <= 8 && gaps.every((gap) => gap >= 900), JSON.stringify({ n: fieldPosts.length, gaps, held }));
  check("P3 loops", Object.values(loops).every((n) => n <= 3) && quiet3.intervalFires - (await probeNow(page)).intervalFires <= 0, JSON.stringify({ loops, intervalFires: quiet3.intervalFires }));
  check("P3 long tasks", quiet3.longTasks.filter((row) => row.dur > 50).length <= 2, JSON.stringify(quiet3.longTasks.slice(0, 6)));
  await page.unroute("**/*");

  const back3 = Date.now();
  let saved3 = null;
  for (let i = 0; i < 30; i += 1) {
    const ops = await readOps(page);
    saved3 = await counts(page, r6.id);
    if (ops.n === 0) break;
    await page.waitForTimeout(1000);
  }
  const sync3 = await syncView(page);
  check(
    "P4 after P3",
    (await readOps(page)).n === 0 && Date.now() - back3 < 30000 && sync3?.tasks?.field?.maxConcurrent === 1,
    JSON.stringify({ ms: Date.now() - back3, saved3, sync: sync3 }),
  );

  const seen = new Map();
  let inflight = 0;
  let maxInflight = 0;
  let syncPosts = 0;
  await page.route("**/*", async (route) => {
    const req = route.request();
    const body = req.postData() || "";
    const slow = req.method() === "POST" && (body.includes("queueTouched") || body.includes("queueStructural"));
    if (!slow) {
      await route.continue();
      return;
    }
    syncPosts += 1;
    inflight += 1;
    maxInflight = Math.max(maxInflight, inflight);
    await new Promise((resolve) => setTimeout(resolve, 3000));
    inflight -= 1;
    await route.continue();
  });
  const stormStart = Date.now();
  try {
    await page.getByRole("button", { name: "Field", exact: true }).click({ timeout: 8000 });
    await page.locator("canvas").first().waitFor({ timeout: 8000 });
    const close = page.getByRole("button", { name: /^Close / });
    if (await close.count()) await close.first().click().catch(() => undefined);
    await page.getByRole("button", { name: "Mark", exact: true }).click({ timeout: 8000 });
    await page.getByRole("button", { name: "Dead", exact: true }).click({ timeout: 8000 });
    const stormBox = await page.locator("canvas").first().boundingBox();
    await page.evaluate(() => {
      window.dispatchEvent(new Event("online"));
      window.dispatchEvent(new Event("focus"));
      document.dispatchEvent(new Event("visibilitychange"));
    });
    if (stormBox) {
      const cx = stormBox.x + stormBox.width / 2;
      const cy = stormBox.y + stormBox.height / 2;
      for (let i = 0; i < 5; i += 1) {
        await page.mouse.click(cx + i * 7, cy, { delay: 0 });
      }
    }
  } catch (err) {
    console.log("P5 ui", err instanceof Error ? err.message.split("\n")[0] : String(err));
  }
  const stormOps = await readOps(page);
  console.log("P5 queued", JSON.stringify(stormOps));
  for (let i = 0; i < 20; i += 1) {
    const ops = await readOps(page);
    if (ops.n === 0 && Date.now() - stormStart > 4000 && syncPosts >= 1) break;
    await page.waitForTimeout(500);
  }
  check("P5 kick storm", maxInflight <= 1 && syncPosts >= 1 && syncPosts <= 2, JSON.stringify({ maxInflight, syncPosts, ms: Date.now() - stormStart }));
  await page.unroute("**/*");

  await context.setOffline(true);
  await addLabor(page);
  const pendingBeforeRole = await readOps(page);
  let roleUrl = "";
  try {
    roleUrl = await page.evaluate(async () => {
      const mod = await import("/src/lib/field/server.ts");
      const fn = mod.myRole;
      return fn && typeof fn.url === "string" ? fn.url : "";
    });
  } catch {
    roleUrl = "";
  }
  console.log("role url", roleUrl);
  let roleFailed = false;
  await page.route("**/*", async (route) => {
    const req = route.request();
    const url = req.url();
    const hit = roleUrl
      ? url.includes(roleUrl)
      : req.method() === "GET" && url.includes("_serverFn") && /myRole|role/i.test(decodeURIComponent(url));
    if (!roleFailed && hit) {
      roleFailed = true;
      await route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ error: "role down" }) });
      return;
    }
    await route.continue();
  });
  await context.setOffline(false);
  const roleAt = Date.now();
  const roleGaps = [];
  let lastFieldPost = 0;
  const onFieldPost = (request) => {
    if (request.method() !== "POST") return;
    const body = request.postData() || "";
    if (!body.includes("queueTouched") && !body.includes("queueStructural")) return;
    const now = Date.now();
    if (lastFieldPost) roleGaps.push(now - lastFieldPost);
    lastFieldPost = now;
  };
  page.on("requestfinished", onFieldPost);
  let cleared = false;
  for (let i = 0; i < 60; i += 1) {
    const ops = await readOps(page);
    if (ops.n === 0) { cleared = true; break; }
    await page.waitForTimeout(1000);
  }
  page.off("requestfinished", onFieldPost);
  check("P6 role retry", cleared && Date.now() - roleAt < 60000 && roleGaps.every((gap) => gap >= 900), JSON.stringify({
    ms: Date.now() - roleAt,
    cleared,
    roleFailed,
    roleUrl,
    pending: pendingBeforeRole.n,
    gaps: roleGaps.slice(0, 12),
  }));
  await page.unroute("**/*");

  const full = await page.evaluate(async () => {
    const state = await new Promise((resolve, reject) => {
      const req = indexedDB.open("fieldview", 1);
      req.onerror = () => reject(req.error);
      req.onsuccess = () => {
        const db = req.result;
        const get = db.transaction("kv", "readonly").objectStore("kv").get("state");
        get.onsuccess = () => { db.close(); resolve(get.result || null); };
        get.onerror = () => reject(get.error);
      };
    });
    return state;
  });
  const doc = full.fields.find((item) => item.id === r6.id);
  const goodA = { id: "good-a", fieldId: r6.id, type: "labor.add", baseVersion: doc.version, at: NOW, entry: labor("lab-a") };
  const goodB = { id: "good-b", fieldId: r6.id, type: "labor.add", baseVersion: doc.version, at: NOW, entry: labor("lab-b", "field") };
  const bulk = {
    id: "bulk-bad",
    fieldId: r6.id,
    type: "labor.bulkAdd",
    baseVersion: doc.version,
    at: NOW,
    entries: [labor("lab-bad").category ? { ...labor("lab-missing"), category: undefined } : labor("lab-missing"), { ...labor("lab-ok"), category: "canopy" }],
  };
  delete bulk.entries[0].category;
  const beforeHold = await counts(page, r6.id);
  const seeded = book(doc, [bulk, goodA, goodB]);
  seeded.bases = full.bases;
  seeded.phoneRev = (full.phoneRev || 1) + 5;
  seeded.fields = full.fields;
  await seed(page, seeded);
  const bulkPosts = [];
  page.on("request", (request) => {
    const body = request.postData() || "";
    if (body.includes("bulk-bad")) bulkPosts.push(Date.now());
  });
  await reload(page);
  await page.locator("main").first().waitFor({ timeout: 20000 });
  let heldOps = null;
  for (let i = 0; i < 40; i += 1) {
    heldOps = await readOps(page);
    const row = await counts(page, r6.id);
    if (heldOps.held.length === 1 && (row?.labor ?? 0) >= (beforeHold?.labor ?? 0) + 2) break;
    await page.waitForTimeout(1000);
  }
  const look = await openAccount(page).catch((err) => String(err));
  check("P7 held", heldOps?.held?.length === 1 && String(look).includes("1 waiting") && String(look).includes("1 needs a look"), JSON.stringify({ heldOps, look: String(look).replace(/\s+/g, " ").slice(0, 220) }));
  await reload(page);
  await page.locator("main").first().waitFor({ timeout: 20000 });
  const afterReload = await readOps(page);
  const postsBeforeWait = bulkPosts.length;
  await page.waitForTimeout(8000);
  check("P7 survives reload", afterReload.held.some((op) => op.id === "bulk-bad") && bulkPosts.length - postsBeforeWait <= 1 && bulkPosts.length <= 2, JSON.stringify({ afterReload, bulkPosts: bulkPosts.length }));

  const sheet = page.locator(".fv-sheet, [role='dialog']").filter({ hasText: "Pending" });
  if (String(look).includes("needs a look")) {
    await page.locator(".fx-menu button.note, .fx-menu button").filter({ hasText: "needs a look" }).click().catch(() => undefined);
  }
  console.log("sheet", await sheet.count());
} catch (err) {
  console.error(err);
  check("preview crashed", false, err instanceof Error ? err.stack || err.message : String(err));
} finally {
  console.log(JSON.stringify({ results, calls: calls.slice(0, 30) }, null, 2));
  if (results.some((row) => !row.ok)) process.exitCode = 1;
  await browser.close();
}
