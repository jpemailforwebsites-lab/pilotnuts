import { chromium } from "playwright";
import { mkdirSync } from "node:fs";
import { blankField } from "../src/lib/field/doc.ts";
import { DEFAULT_SETTINGS } from "../src/lib/field/types.ts";

const base = process.env.PREVIEW_URL || "http://127.0.0.1:8080";
const NOW = "2026-11-15T06:00:00.000Z";
const stamp = Date.now().toString(36);
mkdirSync("/workspace/screenshots", { recursive: true });

function field(id, name, rows, vines) {
  const doc = blankField({
    id,
    name,
    rows,
    vinesPerRow: vines,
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

function book(fields, activeId, ops = []) {
  return {
    fields,
    bases: fields.map((doc) => structuredClone(doc)),
    ops,
    rejected: [],
    paused: false,
    settings: DEFAULT_SETTINGS,
    activeId,
    settingsDirty: false,
    markUndo: [],
    bottles: [],
    phoneRev: 1000,
  };
}

async function seed(page, state) {
  let last = null;
  for (let attempt = 0; attempt < 4; attempt += 1) {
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
    const body = await response.json().catch(() => ({}));
    sessionStorage.removeItem("grok-auth.bearer-token");
    return { ok: response.ok, role: body.role || "" };
  });
  if (!result.ok) throw new Error("sign-in failed");
  const cookies = await page.context().cookies();
  console.log("COOKIES", cookies.map((cookie) => `${cookie.name} secure=${cookie.secure} domain=${cookie.domain}`).join(" | ") || "(none)");
  return result;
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

async function readBook(page) {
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
    let journal = null;
    try { journal = JSON.parse(localStorage.getItem("fv.phone.book.v1") || "null"); } catch { journal = null; }
    const jRev = Number(journal?.rev ?? journal?.state?.phoneRev ?? -1);
    const iRev = Number(state?.phoneRev ?? -1);
    const src = iRev > jRev ? state : (journal?.state || state || {});
    const fields = src.fields || [];
    const ops = src.ops || [];
    return {
      rev: Math.max(jRev, iRev),
      ops: ops.map((op) => ({
        id: op.id,
        type: op.type,
        cells: op.type === "paint" ? op.cells.length : 0,
        acked: op.ackedChunks || [],
      })),
      fields: fields.map((doc) => ({
        id: doc.id,
        name: doc.name,
        rows: doc.rows,
        vines: doc.vinesPerRow,
        dead: (doc.states || []).filter((cell) => cell === "dead").length,
        vacant: (doc.states || []).filter((cell) => cell === "vacant").length,
        total: (doc.states || []).length,
      })),
      activeId: src.activeId || "",
      rejected: (src.rejected || []).map((item) => ({ id: item.id, reason: item.reason })),
      saveLine: document.body.innerText.includes("All saved"),
    };
  });
}

async function installProbes(page) {
  await page.evaluate(() => {
    const w = window;
    w.__journal = [];
    w.__puts = [];
    w.__tasks = [];
    w.__events = [];
    if (!w.__probe) {
      w.__probe = true;
      const orig = localStorage.setItem.bind(localStorage);
      localStorage.setItem = (key, value) => {
        if (key === "fv.phone.book.v1") w.__journal.push({ t: performance.now(), bytes: String(value).length });
        return orig(key, value);
      };
      const put = IDBObjectStore.prototype.put;
      IDBObjectStore.prototype.put = function (value, key) {
        try {
          if (this.transaction?.db?.name === "fieldview" && key === "state") {
            w.__puts.push({ t: performance.now(), bytes: JSON.stringify(value).length });
          }
        } catch { /* ignore */ }
        return put.call(this, value, key);
      };
      try {
        new PerformanceObserver((list) => {
          for (const entry of list.getEntries()) w.__tasks.push({ t: entry.startTime, dur: entry.duration });
        }).observe({ type: "longtask", buffered: true });
      } catch { /* observer unsupported */ }
      try {
        new PerformanceObserver((list) => {
          for (const entry of list.getEntries()) w.__events.push({ t: entry.startTime, dur: entry.duration, name: entry.name });
        }).observe({ type: "event", buffered: true, durationThreshold: 16 });
      } catch { /* observer unsupported */ }
    }
  });
}

function watchPaints(page, sink) {
  page.on("requestfinished", (request) => {
    if (request.method() !== "POST" || !request.response()) return;
    const url = request.url();
    if (url.includes("test-sign-in")) return;
    const body = request.postData() || "";
    if (!body.includes("paint")) return;
    const ids = [...body.matchAll(/[0-9a-f-]{8,}:\d+\/\d+/g)].map((match) => match[0]);
    sink.push({ t: Date.now(), bytes: body.length, ids: [...new Set(ids)], url: url.slice(0, 80) });
  });
}

async function heap(page) {
  const client = await page.context().newCDPSession(page);
  await client.send("Performance.enable");
  const metrics = await client.send("Performance.getMetrics");
  const used = metrics.metrics.find((row) => row.name === "JSHeapUsedSize");
  await client.detach();
  return used?.value ?? 0;
}

async function resetProbes(page) {
  await installProbes(page);
  await page.evaluate(() => {
    window.__journal = [];
    window.__puts = [];
    window.__tasks = [];
    window.__events = [];
  });
}

async function openMap(page) {
  const tab = page.getByRole("button", { name: "Field", exact: true });
  await tab.click();
  await page.locator("canvas").first().waitFor({ timeout: 20000 });
  const fit = page.getByRole("button", { name: "Fit field" });
  if (await fit.count()) await fit.click().catch(() => undefined);
  await page.waitForTimeout(200);
}

async function selectField(page, id, name) {
  await openMap(page);
  for (let i = 0; i < 4; i += 1) {
    const now = await readBook(page);
    if (now.activeId === id) return;
    const header = page.locator("header.fv-float button").first();
    await header.click();
    const dialog = page.getByRole("dialog", { name: "Fields" });
    await dialog.waitFor({ timeout: 5000 });
    const row = dialog.locator(`button.fv-fieldrow[data-field-id="${id}"]`);
    if (await row.count() === 0) throw new Error(`no field row ${name} ${id}`);
    await row.click();
    await page.waitForTimeout(300);
  }
  const last = await readBook(page);
  if (last.activeId !== id) throw new Error(`active ${last.activeId} wanted ${id}`);
}

async function boxAll(page) {
  await openMap(page);
  const close = page.getByRole("button", { name: /^Close / });
  if (await close.count()) await close.first().click();
  const clear = page.getByRole("button", { name: "Clear", exact: true });
  if (await clear.count()) await clear.click().catch(() => undefined);
  await page.getByRole("button", { name: "Box", exact: true }).click();
  const canvas = page.locator("canvas").first();
  await canvas.evaluate((node) => {
    const rect = node.getBoundingClientRect();
    const fire = (type, x, y, buttons) => {
      node.dispatchEvent(new PointerEvent(type, {
        bubbles: true,
        cancelable: true,
        pointerId: 1,
        pointerType: "mouse",
        isPrimary: true,
        clientX: rect.left + x,
        clientY: rect.top + y,
        button: 0,
        buttons,
      }));
    };
    const x2 = Math.max(8, rect.width - 4);
    const y2 = Math.max(8, rect.height - 4);
    fire("pointerdown", 4, 4, 1);
    for (let i = 1; i <= 8; i += 1) fire("pointermove", 4 + (x2 - 4) * (i / 8), 4 + (y2 - 4) * (i / 8), 1);
    fire("pointerup", x2, y2, 0);
  });
  await page.waitForTimeout(250);
  return canvas.boundingBox();
}

async function markSelection(page, stateLabel) {
  await page.getByRole("button", { name: "Mark", exact: true }).click();
  await page.getByRole("button", { name: stateLabel, exact: true }).click();
  const apply = page.getByRole("button", { name: /^Mark / });
  await apply.waitFor({ timeout: 10000 });
  return apply;
}

async function probeSince(page, start) {
  return page.evaluate((from) => ({
    journal: (window.__journal || []).filter((row) => row.t >= from - 30),
    puts: (window.__puts || []).filter((row) => row.t >= from - 30),
    tasks: (window.__tasks || []).filter((row) => row.t >= from - 30),
    events: (window.__events || []).filter((row) => row.t >= from - 30),
  }), start);
}

function deadFromHeader(text) {
  const nums = [...String(text).matchAll(/●\s*([\d,]+)/g)].map((match) => Number(match[1].replace(/,/g, "")));
  return nums.length >= 2 ? nums[1] : null;
}

async function waitDeadCount(page, n, ms) {
  const started = Date.now();
  let header = "";
  while (Date.now() - started < ms) {
    header = await page.locator("header.fv-float").innerText().catch(() => "");
    if (deadFromHeader(header) === n) return { ms: Date.now() - started, ok: true, header, dead: n };
    await page.waitForTimeout(30);
  }
  header = await page.locator("header.fv-float").innerText().catch(() => "");
  return { ms: Date.now() - started, ok: false, header, dead: deadFromHeader(header) };
}

async function shownDead(page, id) {
  await page.getByRole("button", { name: "Field", exact: true }).click();
  await page.locator("canvas").first().waitFor({ timeout: 15000 });
  const headerBtn = page.locator("header.fv-float button").first();
  await headerBtn.click();
  const dialog = page.getByRole("dialog", { name: "Fields" });
  await dialog.waitFor({ timeout: 8000 });
  const row = dialog.locator(`button.fv-fieldrow[data-field-id="${id}"]`);
  if (await row.count() === 0) {
    const text = await dialog.innerText().catch(() => "");
    return { missing: true, text: text.replace(/\s+/g, " ").slice(0, 240) };
  }
  await row.click();
  await page.waitForTimeout(400);
  const header = await page.locator("header.fv-float").innerText().catch(() => "");
  const nums = [...header.matchAll(/●\s*([\d,]+)/g)].map((match) => Number(match[1].replace(/,/g, "")));
  return { live: nums[0] ?? null, dead: nums[1] ?? null, header: header.replace(/\s+/g, " ").slice(0, 160) };
}

async function ackedCount(page) {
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
    let journal = null;
    try { journal = JSON.parse(localStorage.getItem("fv.phone.book.v1") || "null"); } catch { journal = null; }
    const jRev = Number(journal?.rev ?? -1);
    const iRev = Number(state?.phoneRev ?? -1);
    const ops = (iRev > jRev ? state?.ops : journal?.state?.ops) || state?.ops || [];
    const paint = ops.find((op) => op.type === "paint" && Array.isArray(op.cells) && op.cells.length > 1200);
    if (!paint) return ops.some((op) => op.type === "paint") ? 0 : 12;
    return (paint.ackedChunks || []).length;
  });
}

async function waitSaved(page, ms) {
  const started = Date.now();
  let last = null;
  while (Date.now() - started < ms) {
    last = await readBook(page);
    if (last.ops.length === 0) return { ok: true, ms: Date.now() - started, book: last };
    await page.waitForTimeout(400);
  }
  return { ok: false, ms: Date.now() - started, book: last };
}

const results = [];
function check(name, ok, detail) {
  results.push({ name, ok: !!ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? ` — ${detail}` : ""}`);
}

const posts = [];
const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
const page = await context.newPage();
page.setDefaultTimeout(20000);
const r6 = field(`r6-${stamp}`, "R6 Test", 50, 100);
const r5 = field(`r5-${stamp}`, "R5 Test", 120, 120);
watchPaints(page, posts);
page.on("console", (msg) => {
  if (msg.type() === "error") console.log("CONSOLE", msg.text().slice(0, 240));
});
try {
  await page.goto(base, { waitUntil: "domcontentloaded" });
  await page.locator("main").first().waitFor({ timeout: 20000 });
  await page.getByText("Field N").first().waitFor({ timeout: 20000 }).catch(() => undefined);
  await page.waitForTimeout(800);
  await seed(page, book([r6, r5], r6.id, [uploadOp(r6), uploadOp(r5)]));
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.getByText("R6 Test").first().waitFor({ timeout: 20000 });
  await cookieSignIn(page);
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.getByText("R6 Test").first().waitFor({ timeout: 20000 });
  let ready = null;
  for (let i = 0; i < 40; i += 1) {
    ready = await counts(page, r6.id);
    const local = await readBook(page);
    const flags = await page.evaluate(() => ({
      confirmed: sessionStorage.getItem("fv.confirmedUser"),
      role: localStorage.getItem("fv.lastRole"),
    }));
    const mine = local.fields.find((doc) => doc.id === r6.id);
    if (i === 0 || i === 5 || ready?.field) console.log("UPLOAD", i, JSON.stringify({ flags, ready: !!ready?.field, ops: local.ops.map((op) => op.id), rejected: local.rejected }));
    if (ready?.field && local.ops.length === 0 && mine?.rows === 50) break;
    await page.waitForTimeout(1000);
  }
  const uploadedBook = await readBook(page);
  check("fields uploaded", !!ready?.field, JSON.stringify({ ready, ops: uploadedBook.ops, rejected: uploadedBook.rejected }));
  if (!ready?.field) throw new Error("field did not upload");

  await selectField(page, r6.id, "R6 Test");
  await resetProbes(page);
  const oneAt = await page.evaluate(() => performance.now());
  await page.getByRole("button", { name: "Mark", exact: true }).click();
  await page.getByRole("button", { name: "Dead", exact: true }).click();
  const rect0 = await page.locator("canvas").first().boundingBox();
  await page.mouse.click(rect0.x + rect0.width / 2, rect0.y + rect0.height / 2);
  await page.waitForTimeout(250);
  const oneEvent = await probeSince(page, oneAt);
  const oneMax = oneEvent.events.reduce((max, row) => Math.max(max, row.dur), 0);
  check("B6 single mark", oneEvent.events.length === 0 || oneMax < 100, JSON.stringify({ max: oneMax, n: oneEvent.events.length }));
  const undoOne = page.getByRole("button", { name: /^Undo / });
  if (await undoOne.count()) {
    await undoOne.first().click();
    await waitDeadCount(page, 0, 4000);
    await waitSaved(page, 20000);
  }

  await page.locator("canvas").first().screenshot({ path: "/workspace/screenshots/9b2-b6-zoom-a.png" });
  const zoomBefore = await page.locator("canvas").first().screenshot();
  const canvas = page.locator("canvas").first();
  const rect = await canvas.boundingBox();
  await page.mouse.move(rect.x + rect.width / 2, rect.y + rect.height / 2);
  await page.mouse.wheel(0, -400);
  await page.waitForTimeout(250);
  await canvas.screenshot({ path: "/workspace/screenshots/9b2-b6-zoom-b.png" });
  await page.mouse.wheel(0, 400);
  await page.waitForTimeout(250);
  const zoomBack = await canvas.screenshot({ path: "/workspace/screenshots/9b2-b6-zoom-c.png" });
  check("B6 zoom shots", zoomBefore.length > 1000 && zoomBack.length > 1000, `a ${zoomBefore.length} c ${zoomBack.length}`);

  await resetProbes(page);
  const beforePosts = posts.length;
  const beforeHeap = await heap(page);
  await boxAll(page);
  const apply = await markSelection(page, "Dead");
  const label = await apply.innerText();
  const tapAt = await page.evaluate(() => performance.now());
  const tapWall = Date.now();
  await apply.click();
  const shown = await waitDeadCount(page, 5000, 2000);
  const snap = await probeSince(page, tapAt);
  let puts = snap.puts.length;
  if (puts < 1) {
    const until = Date.now() + 700;
    while (Date.now() < until && puts < 1) {
      await page.waitForTimeout(30);
      puts = (await probeSince(page, tapAt)).puts.length;
    }
  }
  const undo = await page.getByRole("button", { name: /^Undo / }).first().isVisible().catch(() => false);
  const heaps = [beforeHeap];
  for (let i = 0; i < 4; i += 1) {
    heaps.push(await heap(page));
    await page.waitForTimeout(200);
  }
  const growth = Math.max(...heaps) - beforeHeap;
  const longest = snap.tasks.reduce((max, row) => Math.max(max, row.dur), 0);
  const totalLong = snap.tasks.reduce((sum, row) => sum + row.dur, 0);
  check("B1 visible", shown.ok && undo, JSON.stringify({ ms: shown.ms, label, undo, dead: shown.dead, header: shown.header.replace(/\s+/g, " ").slice(0, 140) }));
  check("B1 tasks", longest < 300 && totalLong < 1000, JSON.stringify({ longest, totalLong, n: snap.tasks.length }));
  check("B1 writes", snap.journal.length === 1 && puts >= 1, JSON.stringify({ journal: snap.journal.length, puts, journalBytes: snap.journal.map((row) => row.bytes) }));
  check("B1 heap", growth < 150 * 1024 * 1024, JSON.stringify({ growth }));

  const b1Deadline = Date.now() + 45000;
  let b1Posts = [];
  while (Date.now() < b1Deadline) {
    b1Posts = posts.slice(beforePosts);
    if (b1Posts.length >= 5) break;
    await page.waitForTimeout(400);
  }
  const b1Bodies = b1Posts.map((row) => row.bytes);
  check("B1 requests", b1Posts.length === 5 && b1Bodies.every((n) => n < 120000), JSON.stringify(b1Posts.map((row) => ({ bytes: row.bytes, ids: row.ids }))));
  await page.screenshot({ path: "/workspace/screenshots/9b2-b1-map.png" });
  const saved6 = await waitSaved(page, 30000);
  check("B1 saved", saved6.ok, JSON.stringify({ ms: saved6.ms, ops: saved6.book?.ops }));

  await selectField(page, r5.id, "R5 Test");
  let ready5 = null;
  for (let i = 0; i < 30; i += 1) {
    ready5 = await counts(page, r5.id);
    const local = await readBook(page);
    if (ready5?.field && local.ops.length === 0) break;
    await page.waitForTimeout(1000);
  }
  check("R5 uploaded", !!ready5?.field, JSON.stringify(ready5));

  await resetProbes(page);
  const before5 = posts.length;
  const heap5 = await heap(page);
  await boxAll(page);
  const apply5 = await markSelection(page, "Dead");
  const label5 = await apply5.innerText();
  const tap5 = await page.evaluate(() => performance.now());
  const tap5Wall = Date.now();
  await apply5.click();
  const shown5 = await waitDeadCount(page, 14400, 3000);
  const snap5 = await probeSince(page, tap5);
  let puts5 = snap5.puts.length;
  if (puts5 < 1) {
    const until = Date.now() + 700;
    while (Date.now() < until && puts5 < 1) {
      await page.waitForTimeout(30);
      puts5 = (await probeSince(page, tap5)).puts.length;
    }
  }
  const undo5 = await page.getByRole("button", { name: /^Undo / }).first().isVisible().catch(() => false);
  const heaps5 = [heap5];
  for (let i = 0; i < 4; i += 1) {
    heaps5.push(await heap(page));
    await page.waitForTimeout(200);
  }
  const growth5 = Math.max(...heaps5) - heap5;
  const longest5 = snap5.tasks.reduce((max, row) => Math.max(max, row.dur), 0);
  check("B2 visible", shown5.ok && undo5, JSON.stringify({ ms: shown5.ms, label: label5, undo: undo5, dead: shown5.dead }));
  check("B2 tasks", longest5 < 500, JSON.stringify({ longest: longest5, total: snap5.tasks.reduce((sum, row) => sum + row.dur, 0), n: snap5.tasks.length }));
  check("B2 writes", snap5.journal.length === 1 && puts5 >= 1, JSON.stringify({ journal: snap5.journal.length, puts: puts5 }));
  check("B2 heap", growth5 < 250 * 1024 * 1024, JSON.stringify({ growth: growth5 }));

  const b3Deadline = Date.now() + 25000;
  while (Date.now() < b3Deadline && posts.slice(before5).length < 4) await page.waitForTimeout(30);
  let acked = 0;
  const ackUntil = Date.now() + 5000;
  while (Date.now() < ackUntil && posts.slice(before5).length < 5) {
    acked = await ackedCount(page);
    if (acked >= 4) break;
    await page.waitForTimeout(40);
  }
  const sentBeforeReload = posts.slice(before5).map((row) => row.ids[0] || "");
  check("B3 four acked", acked >= 4 && sentBeforeReload.length === 4, JSON.stringify({ acked, sent: sentBeforeReload }));
  let holdPaints = true;
  await page.route("**/_serverFn/**", async (route) => {
    const body = route.request().postData() || "";
    if (holdPaints && /:\d+\/12/.test(body)) {
      await route.abort();
      return;
    }
    await route.continue();
  });
  const reloadMark = posts.length;
  await page.reload({ waitUntil: "domcontentloaded" });
  const reloadAt = Date.now();
  await page.locator("main").first().waitFor({ timeout: 3000 });
  holdPaints = false;
  await page.unroute("**/_serverFn/**").catch(() => undefined);
  const usableMs = Date.now() - reloadAt;
  const afterReload = await readBook(page);
  const still = afterReload.ops.find((op) => op.type === "paint");
  check("B3 usable", usableMs < 3000 && !!still && still.acked.length >= 4, JSON.stringify({ usableMs, ops: afterReload.ops, active: afterReload.activeId }));
  const saved5 = await waitSaved(page, 60000);
  const afterPosts = posts.slice(reloadMark);
  const afterIds = afterPosts.map((row) => row.ids[0] || "");
  const resentEarly = afterIds.some((id) => /:(?:0|1|2|3)\/12$/.test(id));
  const uniqueAfter = [...new Set(afterIds)];
  check("B3 remaining", afterPosts.length === 8 && uniqueAfter.length === 8 && !resentEarly && afterPosts.every((row) => row.bytes < 120000), JSON.stringify({ n: afterPosts.length, unique: uniqueAfter, bytes: afterPosts.map((row) => row.bytes), before: sentBeforeReload }));
  check("B2 saved", saved5.ok && Date.now() - tap5Wall < 60000, JSON.stringify({ ms: Date.now() - tap5Wall, wait: saved5.ms, ops: saved5.book?.ops }));
  const allPosts = posts.slice(before5);
  const bigBodies = allPosts.filter((row) => /\/12$/.test(row.ids[0] || ""));
  const allIds = bigBodies.map((row) => row.ids[0] || "");
  check("B2 requests", bigBodies.length === 12 && new Set(allIds).size === 12 && bigBodies.every((row) => row.bytes < 120000), JSON.stringify({ n: bigBodies.length, unique: [...new Set(allIds)].length, bytes: bigBodies.map((row) => row.bytes) }));

  const finalCounts = await counts(page, r5.id);
  const final6 = await counts(page, r6.id);
  check("B2 marks", finalCounts?.marks === 14400, JSON.stringify(finalCounts));
  check("B1 marks", final6?.marks === 5000, JSON.stringify(final6));

  const contextB = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const pageB = await contextB.newPage();
  pageB.setDefaultTimeout(20000);
  await pageB.goto(base, { waitUntil: "domcontentloaded" });
  await pageB.locator("main").first().waitFor({ timeout: 20000 });
  await cookieSignIn(pageB);
  await pageB.reload({ waitUntil: "domcontentloaded" }).catch(async () => {
    await pageB.goto(base, { waitUntil: "domcontentloaded" });
  });
  await pageB.locator("main").first().waitFor({ timeout: 20000 });
  let dead5 = null;
  let dead6 = null;
  for (let i = 0; i < 8; i += 1) {
    dead5 = await shownDead(pageB, r5.id);
    if (!dead5.missing && dead5.dead === 14400) break;
    console.log("PAGEB R5", JSON.stringify(dead5));
    await pageB.waitForTimeout(1500);
  }
  dead6 = await shownDead(pageB, r6.id);
  console.log("PAGEB R6", JSON.stringify(dead6));
  check("B4 states", dead5?.dead === 14400 && dead6?.dead === 5000, JSON.stringify({ dead5, dead6 }));

  await page.bringToFront();
  await selectField(page, r5.id, "R5 Test");
  await page.getByRole("button", { name: "Data" }).click();
  const account = page.locator("button.fx-account");
  await account.click();
  const menu = page.getByRole("menu");
  await menu.waitFor({ timeout: 8000 });
  const menuText = await menu.innerText();
  check("All saved", menuText.includes("All saved"), menuText.replace(/\s+/g, " ").slice(0, 180));
  await page.getByRole("button", { name: /Changes/ }).click();
  await page.getByText("Painted 14,400 vines").first().waitFor({ timeout: 20000 });
  const historyText = await page.locator("body").innerText();
  const paintedLines = historyText.split("\n").map((line) => line.trim()).filter((line) => line.startsWith("Painted"));
  check("B4 history", paintedLines.includes("Painted 14,400 vines") && !paintedLines.some((line) => /x12|1,200 vines x/.test(line)), JSON.stringify(paintedLines.slice(0, 8)));

  await page.getByRole("button", { name: "Field", exact: true }).click();
  await selectField(page, r5.id, "R5 Test");
  await page.getByRole("button", { name: "Mark", exact: true }).click();
  const undoBig = page.getByRole("button", { name: "Undo", exact: true });
  await undoBig.waitFor({ timeout: 8000 });
  const beforeUndo = posts.length;
  await undoBig.click();
  const restored = await waitDeadCount(page, 0, 3000);
  check("B5 local undo", restored.ok, JSON.stringify({ ms: restored.ms, dead: restored.dead, header: restored.header.replace(/\s+/g, " ").slice(0, 140) }));
  const undoDeadline = Date.now() + 45000;
  while (Date.now() < undoDeadline && posts.slice(beforeUndo).filter((row) => /\/12$/.test(row.ids[0] || "")).length < 12) {
    await page.waitForTimeout(250);
  }
  const undoPosts = posts.slice(beforeUndo).filter((row) => /\/12$/.test(row.ids[0] || ""));
  check("B5 chunked", undoPosts.length === 12 && new Set(undoPosts.map((row) => row.ids[0])).size === 12 && undoPosts.every((row) => row.bytes < 120000), JSON.stringify({ n: undoPosts.length, unique: new Set(undoPosts.map((row) => row.ids[0])).size, bytes: undoPosts.map((row) => row.bytes) }));
  await pageB.reload({ waitUntil: "domcontentloaded" }).catch(async () => {
    await pageB.goto(base, { waitUntil: "domcontentloaded" });
  });
  await pageB.locator("main").first().waitFor({ timeout: 20000 });
  let afterUndo = null;
  for (let i = 0; i < 15; i += 1) {
    afterUndo = await shownDead(pageB, r5.id);
    if (afterUndo?.dead === 0 && afterUndo?.live === 0) break;
    await pageB.waitForTimeout(1500);
  }
  const marksAfter = await counts(page, r5.id);
  check("B5 remote", afterUndo?.dead === 0 && afterUndo?.live === 0 && marksAfter?.marks === 14400, JSON.stringify({ afterUndo, marksAfter }));
  await contextB.close();

  console.log(JSON.stringify({ results, r6: r6.id, r5: r5.id }, null, 2));
  if (results.some((row) => !row.ok)) process.exitCode = 1;
} catch (err) {
  console.error(err);
  await page.screenshot({ path: "/workspace/screenshots/9b2-fail.png" }).catch(() => undefined);
  const text = await page.locator("body").innerText().catch(() => "");
  console.log(text.slice(0, 1200));
  console.log(JSON.stringify({ results, posts: posts.slice(-8) }, null, 2));
  process.exitCode = 1;
} finally {
  await browser.close();
}
