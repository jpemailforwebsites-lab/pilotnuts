import { chromium } from "playwright";
import { mkdirSync } from "node:fs";
import { blankField } from "../src/lib/field/doc.ts";
import { freshVarietal } from "../src/lib/field/season.ts";
import { DEFAULT_SETTINGS } from "../src/lib/field/types.ts";

const base = process.env.PREVIEW_URL || "http://127.0.0.1:8080";
const NOW = "2026-11-15T18:00:00.000Z";
mkdirSync("/workspace/screenshots", { recursive: true });

const REPORTS = [
  "Flags",
  "Nitrogen",
  "Issues",
  "Labor",
  "Spray log",
  "Applied vs budget",
  "Copper and boron caps",
  "Water use",
  "Stock usage",
  "Test history",
];

function field() {
  const doc = blankField({
    id: "r4-o11",
    name: "R4 Test",
    rows: 4,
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
  doc.version = 1;
  doc.varietals = [freshVarietal({ id: "cab", name: "Cabernet", color: "#7a1f2b" })];
  doc.states = doc.states.map(() => "live");
  doc.varietalIds = doc.varietalIds.map(() => "cab");
  doc.scouts = [{
    id: "flag-pierces",
    kind: "watch",
    date: "2026-11-01",
    scope: "vines",
    varietalId: "",
    valveId: "",
    cells: [{ r: 1, v: 1 }, { r: 1, v: 2 }],
    note: "Pierces",
    photos: [],
    pest: "other",
    pestOther: "flag_walk",
    severityMode: "",
    incidencePct: null,
    severityPct: null,
    scale: null,
    replant: "",
  }];
  return doc;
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
    bottles: [],
    phoneRev: 1000,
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

async function ensureField(page, depth = 0) {
  const active = await page.evaluate(() => {
    try {
      const journal = JSON.parse(localStorage.getItem("fv.phone.book.v1") || "null");
      const state = journal?.state || {};
      const doc = (state.fields || []).find((row) => row.id === "r4-o11");
      return { activeId: state.activeId || "", names: (doc?.varietals || []).map((row) => row.name), scouts: (doc?.scouts || []).length };
    } catch {
      return { activeId: "", names: [], scouts: 0 };
    }
  });
  if (active.activeId === "r4-o11" && active.names.includes("Cabernet") && active.scouts > 0) return active;
  if (depth > 2) throw new Error(`field missing ${JSON.stringify(active)}`);
  await seed(page, book(field()));
  await reload(page);
  return ensureField(page, depth + 1);
}

function tab(page, name) {
  return page.locator("nav.tabs").getByRole("button", { name, exact: true });
}

async function openField(page) {
  await tab(page, "Field").click();
  await page.locator("canvas").first().waitFor({ timeout: 20000 });
  const fit = page.getByRole("button", { name: "Fit field" });
  if (await fit.count()) await fit.click().catch(() => undefined);
  await page.waitForTimeout(200);
}

async function closeTool(page) {
  const close = page.getByRole("button", { name: /^Close / });
  if (await close.count()) await close.first().click();
}

async function openView(page) {
  await closeTool(page);
  await page.locator("nav[aria-label='Map tools']").getByRole("button", { name: "View", exact: true }).click();
  await page.getByRole("button", { name: "Close view" }).waitFor({ timeout: 8000 });
}

function viewDock(page) {
  return page.locator("nav.map-dock");
}

async function dockLabels(page) {
  const buttons = viewDock(page).locator("button.dock-toggle");
  const count = await buttons.count();
  const labels = [];
  for (let i = 0; i < count; i += 1) labels.push((await buttons.nth(i).innerText()).replace(/\s+/g, " ").trim());
  return labels;
}

async function boxAll(page) {
  await closeTool(page);
  await page.locator("nav[aria-label='Map tools']").getByRole("button", { name: "Box", exact: true }).click();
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
}

async function reportNames(page) {
  const rows = page.locator("section[aria-label='Reports'] .rp-row b");
  await rows.first().waitFor({ timeout: 15000 });
  const count = await rows.count();
  const names = [];
  for (let i = 0; i < count; i += 1) names.push((await rows.nth(i).innerText()).trim());
  return names;
}

async function tapLabel(page) {
  const spots = [];
  for (let y = 120; y <= 220; y += 16) {
    for (let x = 140; x <= 300; x += 18) spots.push({ x, y });
  }
  for (const spot of spots) {
    await page.mouse.click(spot.x, spot.y);
    await page.waitForTimeout(360);
    if (await page.getByRole("button", { name: "Test", exact: true }).count()) return true;
  }
  return false;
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
  await ensureField(page);

  await openField(page);
  await openView(page);
  const plain = await dockLabels(page);
  await page.screenshot({ path: "/workspace/screenshots/order-11-view.png" });
  check("P1 dock", plain.join("|") === "Valves|Varietals|Info|Report|Clear", plain.join("|"));
  check("P1 no test", !plain.includes("Test") && !(await viewDock(page).getByRole("button", { name: "Test", exact: true }).count()), "");
  check("P1 no build empty", !plain.includes("Build"), "");

  await boxAll(page);
  await openView(page);
  const boxed = await dockLabels(page);
  await page.screenshot({ path: "/workspace/screenshots/order-11-view-boxed.png" });
  check("P1 boxed dock", boxed.join("|") === "Valves|Varietals|Info|Report|Clear", boxed.join("|"));

  await viewDock(page).getByRole("button", { name: "Report", exact: true }).click();
  const fromView = await reportNames(page);
  await page.screenshot({ path: "/workspace/screenshots/order-11-reports.png" });
  check("P1 ten reports", fromView.join("|") === REPORTS.join("|"), fromView.join("|"));
  await page.locator("section[aria-label='Reports']").getByRole("button", { name: /Flags/ }).click();
  await page.getByRole("button", { name: "Share", exact: true }).click();
  const sheet = page.getByRole("dialog");
  await sheet.waitFor({ timeout: 8000 });
  const shareText = (await sheet.innerText()).replace(/\s+/g, " ");
  check("P1 share pdf csv", shareText.includes("PDF") && shareText.includes("CSV") && /Share PDF|Share CSV/.test(shareText), shareText.slice(0, 220));
  await sheet.getByRole("button", { name: "Close", exact: true }).click().catch(async () => {
    await page.keyboard.press("Escape");
  });
  await page.locator("section[aria-label='Reports']").getByRole("button", { name: "‹ Reports" }).click();
  await page.locator("section[aria-label='Reports']").getByRole("button", { name: "‹ Data" }).click();
  const feed = page.locator("section[aria-label='Data']");
  await feed.waitFor({ timeout: 8000 });
  check("P1 back to data", await feed.getByRole("button", { name: /Reports/ }).count() > 0, "");

  await feed.locator("button.dt-reports").click();
  const fromData = await reportNames(page);
  check("P1 data reports", fromData.join("|") === REPORTS.join("|"), fromData.join("|"));
  await page.locator("section[aria-label='Reports']").getByRole("button", { name: "‹ Data" }).click();
  await feed.waitFor({ timeout: 8000 });

  await tab(page, "Plan").click();
  await page.locator("section[aria-label='Plan']").waitFor({ timeout: 15000 });
  await page.getByRole("button", { name: "Tests & reports" }).click();
  const tests = page.locator("section[aria-label='Plan']");
  await tests.getByRole("heading", { name: "Tests" }).waitFor({ timeout: 8000 }).catch(() => undefined);
  const testsText = (await tests.innerText()).replace(/\s+/g, " ");
  check("P1 plan tests", testsText.includes("Soil lab") && testsText.includes("Petiole / crop lab"), testsText.slice(0, 240));

  await tab(page, "Data").click();
  await feed.waitFor({ timeout: 8000 });
  await feed.getByRole("button", { name: /Varietals/ }).first().click();
  await page.locator("section[aria-label='Varietals']").getByRole("button", { name: /Cabernet/ }).click();
  await page.getByRole("button", { name: "Test", exact: true }).click();
  await page.locator("section[aria-label='Plan']").waitFor({ timeout: 15000 });
  check("P1 varietal test", (await page.locator("section[aria-label='Plan']").innerText()).includes("Plan"), "");

  await openField(page);
  await openView(page);
  const varietalToggle = viewDock(page).getByRole("button", { name: "Varietals", exact: true });
  if ((await varietalToggle.getAttribute("aria-pressed")) !== "true") await varietalToggle.click();
  await page.waitForTimeout(300);
  await page.screenshot({ path: "/workspace/screenshots/order-11-label-before.png" });
  const labeled = await tapLabel(page);
  if (labeled) {
    await page.getByRole("button", { name: "Test", exact: true }).click();
    await page.locator("section[aria-label='Plan']").waitFor({ timeout: 15000 });
    check("P1 label test", true, "");
  } else {
    await page.screenshot({ path: "/workspace/screenshots/order-11-label-miss.png" });
    check("P1 label test", false, "varietal label did not open");
  }

  await openField(page);
  await closeTool(page);
  await page.locator("nav[aria-label='Map tools']").getByRole("button", { name: "Walk", exact: true }).click();
  await page.getByRole("button", { name: "Flag", exact: true }).click();
  const saved = page.getByRole("region", { name: "Saved reports" }).or(page.locator("[aria-label='Saved reports']"));
  await saved.waitFor({ timeout: 8000 });
  check("P1 walk list", (await saved.innerText()).includes("Pierces"), (await saved.innerText()).replace(/\s+/g, " ").slice(0, 180));
  await saved.getByRole("button", { name: /Pierces/ }).click();
  await page.getByText("Viewing report: Pierces").waitFor({ timeout: 8000 });
  check("P1 walk report", true, "");
  await page.screenshot({ path: "/workspace/screenshots/order-11-walk.png" });
} catch (err) {
  console.error(err);
  results.push({ name: "crash", ok: false, detail: String(err).slice(0, 500) });
} finally {
  await browser.close();
}

const failed = results.filter((row) => !row.ok);
console.log(`\n${results.length - failed.length} pass, ${failed.length} fail`);
if (failed.length) process.exit(1);
