import { chromium } from "playwright";
import { mkdirSync } from "node:fs";
import { blankField } from "../src/lib/field/doc.ts";
import { DEFAULT_SETTINGS } from "../src/lib/field/types.ts";

const base = process.env.PREVIEW_URL || "http://127.0.0.1:8080";
const NOW = "2026-11-15T18:00:00.000Z";
const stamp = Date.now().toString(36);
const IRON_ID = `leaf-iron-${stamp}`;
const IRON_NAME = `Leaf iron ${stamp}`;
mkdirSync("/workspace/screenshots", { recursive: true });

const ZEROS = { N: 0, P: 0, K: 0, Ca: 0, Mg: 0, S: 0, Zn: 0, B: 0, Mn: 0, Fe: 0, Cu: 0 };

function field() {
  const doc = blankField({
    id: "r4-test",
    name: "R4 Test",
    rows: 4,
    vinesPerRow: 20,
    vineFt: 6,
    rowFt: 10,
    headlandFt: 0,
    lat: 33.9,
    lon: -112.1,
    weatherZip: "85340",
    timezone: "America/Phoenix",
    now: NOW,
  });
  doc.acresOverride = 2;
  doc.version = 1;
  doc.states = doc.states.map(() => "live");
  return doc;
}

function ironBottle() {
  return {
    id: IRON_ID,
    name: IRON_NAME,
    brand: "Label",
    form: "dry",
    size: 1,
    unit: "lb",
    onHand: 10,
    analysis: { ...ZEROS, Fe: 20 },
    density: null,
    notes: "",
    sample: false,
    updatedAt: "2026-01-01T00:00:00.000Z",
    pkBasis: "elemental",
  };
}

function book(doc) {
  return {
    fields: [doc],
    bases: [structuredClone(doc)],
    ops: [],
    rejected: [],
    paused: false,
    settings: DEFAULT_SETTINGS,
    activeId: doc.id,
    settingsDirty: false,
    markUndo: [],
    bottles: [ironBottle()],
    phoneRev: 4100 + Date.now() % 100000,
  };
}

async function reload(page) {
  let last = null;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      await page.reload({ waitUntil: "domcontentloaded", timeout: 20000 });
      await page.locator("main").first().waitFor({ timeout: 20000 });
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
  for (let attempt = 0; attempt < 4; attempt += 1) {
    try {
      await page.locator("main").first().waitFor({ timeout: 20000 });
      await page.evaluate(async (payload) => {
        localStorage.setItem("fv.preGateSwept", "1");
        localStorage.removeItem("fv.lastUser");
        localStorage.removeItem("fv.lastRole");
        localStorage.removeItem("fieldview.stock.ledger.v1");
        localStorage.removeItem("fieldview.stock.bottles.v1");
        sessionStorage.removeItem("fv.confirmedUser");
        sessionStorage.removeItem("grok-auth.bearer-token");
        const rev = Math.max(4100, Number(payload.phoneRev) || 0);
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
      await page.waitForTimeout(400);
    }
  }
  throw last;
}

async function cookieSignIn(page) {
  let last = null;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      await page.locator("main").first().waitFor({ timeout: 20000 });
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
      return result;
    } catch (err) {
      last = err;
      await page.waitForTimeout(500);
    }
  }
  throw last;
}

async function readStock(page) {
  return page.evaluate(async (id) => {
    const ledger = JSON.parse(localStorage.getItem("fieldview.stock.ledger.v1") || "[]");
    const bottles = JSON.parse(localStorage.getItem("fieldview.stock.bottles.v1") || "[]");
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
    const bookBottle = (state?.bottles || []).find((row) => row.id === id);
    const storedBottle = (Array.isArray(bottles) ? bottles : []).find((row) => row.id === id);
    const moves = (Array.isArray(ledger) ? ledger : []).filter((row) => row.productId === id && !row.deletedAt);
    const ledgerOnHand = moves.reduce((sum, row) => sum + Number(row.quantity || 0), 0);
    const doc = (state?.fields || []).find((row) => row.id === "r4-test");
    return {
      bookOnHand: bookBottle?.onHand ?? null,
      storedOnHand: storedBottle?.onHand ?? null,
      ledgerOnHand: moves.length ? ledgerOnHand : null,
      used: moves.filter((row) => row.type === "Used").length,
      sprays: (doc?.sprays || []).filter((row) => (row.bottleName || row.product) === id || (row.product || "").includes("Leaf iron")).map((row) => row.product),
    };
  }, IRON_ID);
}

function tab(page, name) {
  return page.locator("nav.tabs").getByRole("button", { name, exact: true });
}

async function openIron(page) {
  const row = page.locator("button.sp-row").filter({ hasText: "Iron" });
  await row.first().waitFor({ timeout: 15000 });
  const expanded = await row.first().getAttribute("aria-expanded");
  if (expanded !== "true") await row.first().click();
  await page.locator(".sp-fold").first().waitFor({ timeout: 8000 });
  return page.locator(".sp-open").first();
}

async function rowText(page, name) {
  const row = page.locator("button.sp-row").filter({ hasText: name }).first();
  return (await row.innerText()).replace(/\s+/g, " ").trim();
}

const STAGES = ["Dormant", "Budbreak", "Shoot", "Bloom", "Set", "Lag", "Veraison", "Harvest", "Post"];

async function viewStage(page, name) {
  for (let i = 0; i < 14; i += 1) {
    const chips = page.locator("button.fb-stage");
    const count = await chips.count();
    const texts = [];
    for (let n = 0; n < count; n += 1) texts.push(await chips.nth(n).innerText());
    const hit = texts.findIndex((text) => text.includes(name));
    if (hit >= 0) {
      await chips.nth(hit).click();
      return;
    }
    const shown = texts.map((text) => STAGES.find((stage) => text.includes(stage))).filter(Boolean);
    const want = STAGES.indexOf(name);
    const min = STAGES.indexOf(shown[0] || "Dormant");
    if (want < min) await page.getByRole("button", { name: "Earlier stages" }).click();
    else await page.getByRole("button", { name: "Later stages" }).click();
    await page.waitForTimeout(120);
  }
  throw new Error(`stage ${name} not on the rail`);
}

const results = [];
function check(name, ok, detail = "") {
  results.push({ name, ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? ` — ${detail}` : ""}`);
}

const browser = await chromium.launch({ headless: true });
try {
  const context = await browser.newContext({ viewport: { width: 420, height: 900 } });
  const page = await context.newPage();
  page.setDefaultTimeout(12000);
  await page.goto(base, { waitUntil: "domcontentloaded" });
  const doc = field();
  await seed(page, book(doc));
  await reload(page);
  await cookieSignIn(page);
  await seed(page, book(doc));
  await reload(page);
  await page.getByText("R4 Test").first().waitFor({ timeout: 20000 });

  await tab(page, "Plan").click();
  await page.locator("section.sp-page").waitFor({ timeout: 15000 });
  const nBefore = await rowText(page, "Nitrogen");
  const znBefore = await rowText(page, "Zinc");
  const iron = await openIron(page);
  const fold = (await iron.innerText()).replace(/\s+/g, " ");
  await page.screenshot({ path: "/workspace/screenshots/order-10-p1-iron.png" });
  check("P1 tap", fold.includes("Newest leaves yellow between green veins. Lab iron numbers aren't used."), fold.slice(0, 420));
  check("P1 crop", fold.includes("Crop says: no iron rate."), "");
  check("P1 vine", fold.includes("no vine-use figure"), "");
  check("P1 no study", !fold.includes("No uptake study for iron yet") && !fold.includes("Tests do not judge"), "");
  check("P1 no low tissue", !fold.includes("Low tissue") && !fold.includes("product label rate"), "");
  check("P1 no quiet label", !fold.includes("A Low petiole or leaf reading"), "");
  check("P1 no bloom petiole", !fold.includes("Bloom petiole"), "");
  check("P1 dose stays", fold.includes("Vine use is a reference, not a dose."), "");

  await tab(page, "Apply").click();
  await page.locator("section.ap-page").waitFor({ timeout: 15000 });
  await page.getByRole("button", { name: "Foliar", exact: true }).click();
  await page.getByRole("button", { name: "+ Load stock" }).click();
  await page.locator(".ap-picker").waitFor({ timeout: 8000 });
  const qty = page.getByRole("textbox", { name: `${IRON_NAME} quantity` });
  await qty.fill("2");
  await page.getByRole("button", { name: "Add to mix" }).click();
  await page.locator(".ap-picker").waitFor({ state: "hidden", timeout: 8000 });
  const send = page.getByRole("button", { name: /Send to Whole field|Send application/ });
  await send.click();
  await page.getByText("Stock was deducted once.").waitFor({ timeout: 15000 });
  await page.screenshot({ path: "/workspace/screenshots/order-10-p2-sent.png" });
  let stock = null;
  for (let i = 0; i < 20; i += 1) {
    stock = await readStock(page);
    const dropped = stock.bookOnHand === 8 || stock.storedOnHand === 8 || stock.ledgerOnHand === 8;
    if (dropped) break;
    await page.waitForTimeout(250);
  }
  check("P2 stock", stock?.bookOnHand === 8 || stock?.storedOnHand === 8 || stock?.ledgerOnHand === 8, JSON.stringify(stock));

  await tab(page, "Data").click();
  await page.getByText(IRON_NAME).first().waitFor({ timeout: 15000 });
  const data = await page.locator("main").innerText();
  check("P2 data", data.includes(IRON_NAME), "");

  await tab(page, "Plan").click();
  await page.locator("button.sp-row").filter({ hasText: "Iron" }).first().waitFor({ timeout: 15000 });
  const ironRow = await rowText(page, "Iron");
  const nAfter = await rowText(page, "Nitrogen");
  const znAfter = await rowText(page, "Zinc");
  check("P2 iron stays 0", /\b0\b/.test(ironRow) && !/over/i.test(ironRow), ironRow);
  check("P2 nitrogen same", nAfter === nBefore, `${nBefore} => ${nAfter}`);
  check("P2 zinc same", znAfter === znBefore, `${znBefore} => ${znAfter}`);
  const ironFold = await openIron(page);
  const after = (await ironFold.innerText()).replace(/\s+/g, " ");
  check("P2 no cap", !/\bcap\b/i.test(after) && !after.includes("expected"), after.slice(0, 320));
  await page.screenshot({ path: "/workspace/screenshots/order-10-p2-plan.png" });

  await tab(page, "Apply").click();
  await page.getByRole("button", { name: "Foliar", exact: true }).click();
  await viewStage(page, "Shoot");
  const shoot = page.locator("button.fb-row").filter({ hasText: "Iron" });
  await shoot.first().waitFor({ timeout: 8000 });
  await shoot.first().click();
  const shootText = (await page.locator(".fb-item").filter({ hasText: "Iron" }).first().innerText()).replace(/\s+/g, " ");
  check("P3 shoot open", shootText.includes("Open") && shootText.includes("First pass, about 2 weeks before bloom."), shootText.slice(0, 280));
  check("P3 shoot no rate", !/\d+(?:\.\d+)?\s*(?:lb|oz|g)\s*\/\s*ac/i.test(shootText), shootText.slice(0, 280));
  await viewStage(page, "Set");
  const setItem = page.locator(".fb-item").filter({ hasText: "Iron" }).first();
  if ((await setItem.locator("button.fb-row").getAttribute("aria-expanded")) !== "true") {
    await setItem.locator("button.fb-row").click();
  }
  const setText = (await setItem.innerText()).replace(/\s+/g, " ");
  check("P3 set open", setText.includes("Open") && setText.includes("Second pass, about 2 weeks after bloom."), setText.slice(0, 280));
  check("P3 set no rate", !/\d+(?:\.\d+)?\s*(?:lb|oz|g)\s*\/\s*ac/i.test(setText), "");
  await page.screenshot({ path: "/workspace/screenshots/order-10-p3-windows.png" });
} catch (err) {
  console.error(err);
  results.push({ name: "crash", ok: false, detail: String(err?.stack || err) });
} finally {
  await browser.close();
}

const failed = results.filter((row) => !row.ok);
console.log(JSON.stringify({ pass: results.length - failed.length, fail: failed.length, failed }, null, 2));
if (failed.length) process.exit(1);
