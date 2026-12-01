import { chromium } from "playwright";
import { blankField } from "../src/lib/field/doc.ts";
import { DEFAULT_SETTINGS } from "../src/lib/field/types.ts";

const base = process.env.PREVIEW_URL || "http://127.0.0.1:8080";
const NOW = "2026-11-14T18:00:00.000Z";

function field(id, name) {
  return blankField({
    id,
    name,
    rows: 1,
    vinesPerRow: 2,
    vineFt: 6,
    rowFt: 10,
    headlandFt: 0,
    lat: 33.9,
    lon: -112.1,
    weatherZip: "85340",
    timezone: "America/Phoenix",
    now: NOW,
  });
}

function labor(id) {
  return {
    id,
    date: "2026-11-14",
    task: "Tying",
    crew: 1,
    workers: "",
    hours: 2,
    category: "canopy",
  };
}

function book(doc, ops, activeId) {
  const blank = structuredClone(doc);
  blank.states = blank.states.map(() => "vacant");
  blank.labor = [];
  return {
    fields: [doc],
    bases: [blank],
    ops,
    rejected: [],
    paused: false,
    settings: DEFAULT_SETTINGS,
    activeId: activeId || doc.id,
    settingsDirty: false,
    markUndo: [],
    bottles: [],
    phoneRev: 1,
  };
}

function r4Ops(doc) {
  const blank = structuredClone(doc);
  blank.states = blank.states.map(() => "vacant");
  blank.labor = [];
  return [
    { id: "create-r4", fieldId: doc.id, type: "field.create", baseVersion: 0, doc: blank },
    { id: "paint-r4", fieldId: doc.id, type: "paint", baseVersion: 0, at: NOW, cells: [{ r: 1, v: 1, state: "live" }] },
    { id: "labor-r4", fieldId: doc.id, type: "labor.add", baseVersion: 0, at: NOW, entry: labor("lab-r4") },
  ];
}

async function seed(page, state) {
  let last = null;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      await page.evaluate(async (payload) => {
        localStorage.setItem("fv.preGateSwept", "1");
        localStorage.removeItem("fv.lastUser");
        localStorage.removeItem("fv.lastRole");
        sessionStorage.removeItem("fv.confirmedUser");
        sessionStorage.removeItem("grok-auth.bearer-token");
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
      await page.waitForTimeout(400);
    }
  }
  throw last;
}

async function cookieSignIn(page, role) {
  const result = await page.evaluate(async (nextRole) => {
    const response = await fetch("/api/test-sign-in", {
      method: "POST",
      credentials: "include",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(nextRole ? { role: nextRole } : {}),
    });
    const body = await response.json().catch(() => ({}));
    sessionStorage.removeItem("grok-auth.bearer-token");
    return {
      ok: response.ok,
      role: body.role || "",
      bearer: sessionStorage.getItem("grok-auth.bearer-token"),
      gate: document.cookie.includes("__Host-grok_gate_session"),
    };
  }, role || "");
  if (!result.ok) throw new Error(`sign-in failed (${role || "editor"})`);
  if (result.bearer) throw new Error("bearer was stored");
  if (result.gate) throw new Error("gate marker was set");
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

async function markMissing(page, fieldId) {
  const body = await page.evaluate(async (id) => {
    const response = await fetch("/api/test-sign-in", {
      method: "POST",
      credentials: "include",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action: "mark-applied-missing", fieldId: id }),
    });
    return response.json();
  }, fieldId);
  if (!body.ok) throw new Error(`mark missing failed for ${fieldId}`);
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
    return {
      ops: state?.ops?.length ?? 0,
      names: (state?.fields || []).map((field) => field.name),
      activeId: state?.activeId || "",
      labor: (state?.fields || []).flatMap((field) => (field.labor || []).map((entry) => entry.task)),
      live: (state?.fields || []).map((field) => ({ name: field.name, live: (field.states || []).filter((cell) => cell === "live").length })),
    };
  });
}

async function openFresh(browser) {
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto(base, { waitUntil: "domcontentloaded" });
  await page.locator("main").first().waitFor({ timeout: 20000 });
  await page.waitForTimeout(1200);
  await page.locator("main").first().waitFor({ timeout: 20000 });
  return { context, page };
}

const results = [];
function check(name, ok, detail) {
  results.push({ name, ok, detail: detail || "" });
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? ` — ${detail}` : ""}`);
}

const browser = await chromium.launch({ headless: true });
try {
  const r4 = field("r4-test", "R4 Test");
  const seen = structuredClone(r4);
  seen.states[0] = "live";
  seen.labor = [labor("lab-r4")];

  const phone1 = await openFresh(browser);
  const posts = [];
  phone1.page.on("request", (request) => {
    if (request.method() !== "POST") return;
    const body = request.postData() || "";
    if (body.includes("create-r4") || body.includes("upload-")) posts.push({ url: request.url(), headers: request.headers(), body });
  });
  await seed(phone1.page, book(seen, r4Ops(r4), r4.id));
  await phone1.page.reload({ waitUntil: "domcontentloaded" });
  await phone1.page.getByText("Sign in to save").first().waitFor({ timeout: 15000 });
  check("A banner", true);
  await cookieSignIn(phone1.page);
  await phone1.page.reload({ waitUntil: "domcontentloaded" });
  let saved = null;
  for (let i = 0; i < 30; i += 1) {
    saved = await counts(phone1.page, r4.id);
    const local = await readOps(phone1.page);
    if (saved?.field && saved.labor >= 1 && saved.marks >= 1 && local.ops === 0) break;
    await phone1.page.waitForTimeout(1000);
  }
  const afterReload = await readOps(phone1.page);
  await phone1.page.reload({ waitUntil: "domcontentloaded" });
  await phone1.page.getByText("R4 Test").first().waitFor({ timeout: 15000 });
  const still = await counts(phone1.page, r4.id);
  check("A saved", !!(saved?.field && saved.labor >= 1 && saved.marks >= 1 && afterReload.ops === 0 && still?.field), JSON.stringify({ saved, ops: afterReload.ops }));

  const version = saved?.field?.version ?? 0;
  const syncPost = posts.find((row) => row.body.includes("create-r4")) || posts[0];
  if (syncPost) {
    await phone1.page.evaluate(async (call) => {
      await Promise.all([
        fetch(call.url, { method: "POST", credentials: "include", headers: { "content-type": call.headers["content-type"] || "application/json" }, body: call.body }),
        fetch(call.url, { method: "POST", credentials: "include", headers: { "content-type": call.headers["content-type"] || "application/json" }, body: call.body }),
      ]);
    }, { url: syncPost.url, headers: syncPost.headers, body: syncPost.body });
  }
  await phone1.page.waitForTimeout(1500);
  const twice = await counts(phone1.page, r4.id);
  check("C idempotent", !!syncPost && twice?.labor === 1 && twice?.marks === 1 && twice?.field?.version === version, JSON.stringify({ version, twice, posted: !!syncPost }));

  const phone2 = await openFresh(browser);
  await cookieSignIn(phone2.page);
  await phone2.page.reload({ waitUntil: "domcontentloaded" });
  let on2 = { names: [], labor: [], activeId: "", live: [] };
  try {
    const nameBtn = phone2.page.locator(".fx-fname-btn");
    await nameBtn.first().waitFor({ timeout: 30000 });
    await nameBtn.first().click();
    await phone2.page.locator(".fx-switch-list").getByRole("button", { name: "R4 Test" }).click();
    await phone2.page.waitForTimeout(800);
    on2 = await readOps(phone2.page);
  } catch (err) {
    const text = await phone2.page.locator("body").innerText().catch(() => "");
    on2 = { ...(await readOps(phone2.page).catch(() => on2)), error: String(err).slice(0, 180), text: text.slice(0, 400) };
  }
  const active = on2.live?.find((row) => row.name === "R4 Test");
  check("B second phone", on2.names?.includes("R4 Test") && on2.labor?.includes("Tying") && on2.activeId === "r4-test" && active?.live === 1, JSON.stringify(on2));

  await phone2.page.getByRole("button", { name: "Data" }).click();
  const menu = phone2.page.locator(".fx-account");
  if (await menu.count()) await menu.first().click();
  const status = phone2.page.getByText(/Signed in as .+ · (All saved|\d+ waiting)/);
  check("status line", await status.count() > 0, await status.first().textContent().catch(() => ""));
  await phone2.context.close();

  const orphan = field("r5-test", "R5 Test");
  const phoneD = await openFresh(browser);
  await seed(phoneD.page, { ...book(orphan, [], orphan.id), bases: [] });
  await phoneD.page.reload({ waitUntil: "domcontentloaded" });
  await cookieSignIn(phoneD.page);
  await phoneD.page.reload({ waitUntil: "domcontentloaded" });
  let once = null;
  for (let i = 0; i < 20; i += 1) {
    once = await counts(phoneD.page, orphan.id);
    if (once?.field) break;
    await phoneD.page.waitForTimeout(1000);
  }
  const versionD = once?.field?.version ?? 0;
  await phoneD.page.waitForTimeout(2500);
  const later = await counts(phoneD.page, orphan.id);
  check("D orphan once", !!once?.field && later?.field?.version === versionD, JSON.stringify({ once, later }));
  await phoneD.context.close();

  const dropped = field("r5b-test", "R5 Test");
  const phoneE = await openFresh(browser);
  await seed(phoneE.page, { ...book(dropped, [], dropped.id), bases: [] });
  await markMissing(phoneE.page, dropped.id);
  await phoneE.page.reload({ waitUntil: "domcontentloaded" });
  await cookieSignIn(phoneE.page);
  await phoneE.page.reload({ waitUntil: "domcontentloaded" });
  let restored = null;
  for (let i = 0; i < 20; i += 1) {
    restored = await counts(phoneE.page, dropped.id);
    if (restored?.field) break;
    await phoneE.page.waitForTimeout(1000);
  }
  check("E applied without row", !!restored?.field, JSON.stringify(restored));
  await phoneE.context.close();

  const viewerField = field("r6-view", "R6 Test");
  const phoneF = await openFresh(browser);
  await seed(phoneF.page, book(viewerField, [], viewerField.id));
  await phoneF.page.reload({ waitUntil: "domcontentloaded" });
  await cookieSignIn(phoneF.page, "viewer");
  await phoneF.page.reload({ waitUntil: "domcontentloaded" });
  const line = phoneF.page.getByText(/This account can only view\. \d+ fields? on this phone/);
  let shown = false;
  let snap = "";
  for (let i = 0; i < 25; i += 1) {
    if (await line.count().catch(() => 0)) { shown = true; break; }
    snap = await phoneF.page.locator("body").innerText().catch(() => "");
    if (snap.includes("This account can only view.")) { shown = true; break; }
    await phoneF.page.waitForTimeout(1000);
  }
  const posted = await counts(phoneF.page, viewerField.id);
  const kept = await readOps(phoneF.page);
  const role = await phoneF.page.evaluate(() => localStorage.getItem("fv.lastRole")).catch(() => "");
  if (shown) snap = await phoneF.page.locator("body").innerText().catch(() => snap);
  const exact = snap.includes("This account can only view. 1 field on this phone isn't saved.");
  check("F viewer", shown && exact && !posted?.field && kept.names.includes("R6 Test"), JSON.stringify({ shown, exact, role, posted, names: kept.names, snap: snap.slice(0, 240) }));
  await phoneF.context.close();

  const keep = field("r6-keep", "R6 Test");
  const phoneG = await openFresh(browser);
  await seed(phoneG.page, book(keep, [
    { id: "create-r6", fieldId: keep.id, type: "field.create", baseVersion: 0, doc: keep },
  ], keep.id));
  await phoneG.page.reload({ waitUntil: "domcontentloaded" });
  await cookieSignIn(phoneG.page);
  await phoneG.page.reload({ waitUntil: "domcontentloaded" });
  await phoneG.page.getByText("R6 Test").first().waitFor({ timeout: 20000 }).catch(() => undefined);
  await phoneG.page.reload({ waitUntil: "domcontentloaded" });
  await phoneG.page.locator("main").first().waitFor({ timeout: 20000 }).catch(() => undefined);
  const both = await readOps(phoneG.page);
  check("G never wipe", both.names.includes("R6 Test") && both.names.includes("R4 Test"), both.names.join(", "));
  await phoneG.context.close();

  const extra = labor("lab-offline");
  await phone1.context.setOffline(true);
  const queuedCount = await phone1.page.evaluate(async (entry) => {
    const state = await new Promise((resolve, reject) => {
      const req = indexedDB.open("fieldview");
      req.onerror = () => reject(req.error);
      req.onsuccess = () => {
        const db = req.result;
        const tx = db.transaction("kv", "readonly");
        const get = tx.objectStore("kv").get("state");
        get.onsuccess = () => { db.close(); resolve(get.result); };
      };
    });
    const fieldId = "r4-test";
    state.ops = [...(state.ops || []), {
      id: "labor-offline",
      fieldId,
      type: "labor.add",
      baseVersion: state.fields.find((row) => row.id === fieldId)?.version || 1,
      at: "2026-11-14T18:05:00.000Z",
      entry,
    }];
    state.phoneRev = (state.phoneRev || 1) + 2;
    localStorage.setItem("fv.phone.book.v1", JSON.stringify({ rev: state.phoneRev, state }));
    localStorage.setItem("fv.lastRole", "admin");
    localStorage.setItem("fv.preGateSwept", "1");
    await new Promise((resolve, reject) => {
      const req = indexedDB.open("fieldview");
      req.onerror = () => reject(req.error);
      req.onsuccess = () => {
        const db = req.result;
        const tx = db.transaction("kv", "readwrite");
        tx.objectStore("kv").put(state, "state");
        tx.oncomplete = () => { db.close(); resolve(); };
        tx.onerror = () => reject(tx.error);
      };
    });
    return state.ops.length;
  }, extra);
  await phone1.page.reload({ waitUntil: "domcontentloaded" }).catch(() => undefined);
  await phone1.context.setOffline(false);
  await phone1.page.reload({ waitUntil: "domcontentloaded" });
  let online = null;
  let localOps = -1;
  for (let i = 0; i < 25; i += 1) {
    online = await counts(phone1.page, r4.id);
    const local = await readOps(phone1.page);
    localOps = local.ops;
    if ((online?.labor ?? 0) >= 2 && local.ops === 0) break;
    await phone1.page.waitForTimeout(1000);
  }
  check("I offline", (online?.labor ?? 0) >= 2 && queuedCount >= 1 && localOps === 0, JSON.stringify({ queued: queuedCount, labor: online?.labor, ops: localOps }));

  await phone1.context.close();
} finally {
  await browser.close();
}

const failed = results.filter((row) => !row.ok);
console.log(JSON.stringify({ pass: results.length - failed.length, fail: failed.length, results }, null, 2));
if (failed.length) process.exit(1);
