import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { initials, peopleLine, reminderFace, roleChip, seasonStartLabel, syncFace, waitingTitle, zoneCity } from "./account-menu.ts";
import { clearErrors, errorLogText, loadErrors } from "./error-log.ts";
import { cleanFarmName, settingsFromRow } from "./farm-name.ts";

function read(path: string): string {
  return readFileSync(new URL(path, import.meta.url), "utf8");
}

function fn(src: string, name: string): string {
  const start = src.indexOf(`function ${name}(`);
  assert.ok(start >= 0, name);
  const next = src.indexOf("\nfunction ", start + 1);
  return src.slice(start, next === -1 ? src.length : next);
}

const focus = read("../../components/field/focus.tsx");
const app = read("../../components/field/field-app.tsx");
const book = read("../../components/field/use-book.ts");
const server = read("./server.ts");
const signedIn = fn(focus, "SignedInMenu");
const signedOut = fn(focus, "SignedOutMenu");
const settings = fn(focus, "SettingsPage");
const logPage = fn(focus, "ErrorLogPage");

test("signed-in menu is identity, sync, people, settings, and sign out", () => {
  assert.match(signedIn, /initials\(props\.userName/);
  assert.match(signedIn, /props\.userName/);
  assert.match(signedIn, /props\.userEmail/);
  assert.doesNotMatch(signedIn, /roleChip\(!!props\.owner/);
  assert.match(signedIn, /roleChip\(f\.role === "owner", f\.role\)/);
  assert.match(signedIn, /syncFace\(/);
  assert.match(signedIn, /sync\.dest === "pending"/);
  assert.match(signedIn, /name: "changes"/);
  assert.match(signedIn, /"People"/);
  assert.match(signedIn, /\+ New farm/);
  assert.match(signedIn, /peopleLine\(/);
  assert.match(signedIn, /SettingsRow/);
  assert.match(signedIn, /Sign out/);
  assert.doesNotMatch(signedIn, /Export|Import|Privacy|Area|Volume|Temperature|Length|acres|Language|saveLine|viewerLine/);
  assert.equal(roleChip(true, "admin"), "Owner");
  assert.equal(roleChip(false, "admin"), "Admin");
  assert.equal(roleChip(false, "editor"), "Editor");
  assert.equal(roleChip(false, "viewer"), "Viewer");
  assert.equal(initials("Morgan Reyes"), "MR");
  assert.equal(peopleLine(5), "5 people");
  assert.equal(peopleLine(1), "1 person");

  const red = syncFace({ rejected: 1, queued: 3, offline: true });
  assert.equal(red.tone, "bad");
  assert.equal(red.label, "1 change needs a look");
  assert.equal(red.action, "Fix");
  assert.equal(red.dest, "pending");
  assert.equal(syncFace({ rejected: 2, queued: 0, offline: false }).label, "2 changes need a look");
  const waiting = syncFace({ rejected: 0, queued: 3, offline: false });
  assert.equal(waiting.tone, "wait");
  assert.equal(waiting.label, "3 waiting");
  assert.equal(waiting.dest, "changes");
  assert.equal(syncFace({ rejected: 0, queued: 0, offline: true }).tone, "wait");
  assert.equal(syncFace({ rejected: 0, queued: 0, offline: true }).label, "0 waiting");
  const saved = syncFace({ rejected: 0, queued: 0, offline: false });
  assert.equal(saved.tone, "ok");
  assert.equal(saved.label, "All saved");
  assert.equal(saved.dest, "changes");
});

test("signed-out menu is Google, X, and Settings", () => {
  assert.match(signedOut, /Not signed in/);
  assert.match(signedOut, /Fields are on this phone only/);
  assert.match(signedOut, /GROK_PROVIDERS/);
  assert.match(signedOut, /signIn\(provider\.providerId/);
  assert.match(signedOut, /Continue with \$\{provider\.label\}/);
  assert.match(signedOut, /SettingsRow/);
  assert.doesNotMatch(signedOut, /People and roles/);
  assert.match(fn(focus, "AccountMenu"), /props\.signedIn \? jsx\(SignedInMenu, props\) : jsx\(SignedOutMenu, props\)/);
});

test("settings has four unit rows, no account card, and the general values", () => {
  assert.equal(focus.includes("AccountSheet"), false);
  assert.equal(settings.includes("fx-settings-account"), false);
  assert.match(settings, /Area/);
  assert.match(settings, /Volume/);
  assert.match(settings, /volumeUnit/);
  assert.match(settings, /Temperature/);
  assert.match(settings, /Length/);
  assert.match(settings, /lengthUnit/);
  assert.match(settings, /disabled: !props\.editor/);
  assert.match(settings, /if \(!props\.editor \|\| props\.settings\[key\] === id\) return/);
  assert.match(settings, /props\.onSettings/);
  assert.match(settings, /Time zone/);
  assert.match(settings, /zoneCity\(props\.settings\.timezone\)/);
  assert.match(settings, /Season starts/);
  assert.match(settings, /seasonStartLabel\(props\.settings\.waterSeasonStart, props\.settings\.laborSeasonStart\)/);
  assert.match(settings, /Reminders/);
  assert.match(settings, /reminderFace\(/);
  assert.doesNotMatch(settings, /Language/);
  assert.equal(zoneCity("America/Phoenix"), "Phoenix");
  assert.equal(seasonStartLabel("01-01", "01-01"), "Jan 1");
  assert.equal(seasonStartLabel("01-01", "03-01"), "Water Jan 1 · Hours Mar 1");
  assert.equal(reminderFace("granted", { emailOn: true }), "Phone · email");
  assert.equal(reminderFace("granted", { emailOn: false }), "Phone");
  assert.equal(reminderFace("denied", { emailOn: true }), "Email");
  assert.equal(reminderFace("default", { emailOn: false }), "Off");
  assert.match(fn(focus, "TimeZonePage"), /disabled: !props\.editor/);
  assert.match(fn(focus, "SeasonPage"), /disabled: !props\.editor/);
  assert.match(fn(focus, "SeasonPage"), /isMonthDay\(monthDay\)/);
  assert.match(fn(focus, "RemindersPage"), /ReminderSetup/);
  assert.match(focus, /onOpenExport\?\.\("field"\)/);
  assert.equal(app.includes('sheet === "settings"'), false);
  assert.match(app, /function MorePage/);
  assert.match(read("../../components/field/AccountSheet.tsx"), /export function AccountSheet/);
  assert.match(read("../../components/field/panels.tsx"), /export function SettingsPanel/);
  assert.match(read("../../components/field/panels.tsx"), /export function ReminderSetup/);
});

test("sign-out ask names the waiting changes and offers Stay", () => {
  assert.match(app, /title=\{waitingTitle\(waitingChangeCount\(book\.ops, book\.fields\)\)\}/);
  assert.match(app, /body="They stay on this phone\. Sign in again to send them\. Nothing is thrown away\."/);
  assert.match(app, /cancel="Stay"/);
  assert.match(app, /confirm="Sign out"/);
  assert.match(app, /tone="signout"/);
  assert.equal(waitingTitle(3), "3 changes are waiting");
  assert.equal(waitingTitle(1), "1 change is waiting");
  assert.match(book, /setOwnerId\(result\.ownerId \?\? null\)/);
  assert.match(book, /owner: !!user\?\.id && !!ownerId && ownerId === user\.id/);
  assert.match(app, /owner=\{book\.owner\}/);
  assert.match(app, /rejectedCount=\{book\.rejected\.length\}/);
});

test("error log copy includes every entry and clear empties it", () => {
  assert.match(logPage, /errorLogText\(loadErrors\(\)\)/);
  assert.match(logPage, /clearErrors\(\)/);
  assert.match(logPage, /setEntries\(\[\]\)/);
  assert.match(logPage, /No errors\./);
  assert.match(logPage, /Copy/);
  assert.match(logPage, /Clear/);
  const had = Object.prototype.hasOwnProperty.call(globalThis, "localStorage");
  const previous = (globalThis as { localStorage?: Storage }).localStorage;
  const store = new Map<string, string>();
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: {
      getItem: (key: string) => (store.has(key) ? store.get(key)! : null),
      setItem: (key: string, value: string) => { store.set(key, value); },
      removeItem: (key: string) => { store.delete(key); },
      clear: () => store.clear(),
      key: () => null,
      length: 0,
    },
  });
  try {
    const older = new Date(2026, 10, 12, 16, 3);
    const newer = new Date(2026, 10, 15, 21, 12);
    const now = new Date(2026, 10, 15, 22, 0);
    store.set("farm.error.log", JSON.stringify([
      { at: older.toISOString(), tab: "data", message: "Export failed: storage full" },
      { at: newer.toISOString(), tab: "field", message: "Sync paused: network request failed" },
    ]));
    const text = errorLogText(loadErrors(), now);
    assert.match(text, /Sync paused: network request failed/);
    assert.match(text, /Export failed: storage full/);
    assert.match(text, /Field/);
    assert.match(text, /Data/);
    assert.ok(text.indexOf("Field") < text.indexOf("Data"));
    assert.match(text, /Today /);
    assert.match(text, /Nov 12 /);
    clearErrors();
    assert.deepEqual(loadErrors(), []);
    assert.equal(store.has("farm.error.log"), false);
  } finally {
    if (had) Object.defineProperty(globalThis, "localStorage", { configurable: true, value: previous });
    else delete (globalThis as { localStorage?: Storage }).localStorage;
  }
});

test("farmName round-trips and old rows read as empty", () => {
  assert.equal(cleanFarmName("  North Lot  "), "North Lot");
  assert.equal(cleanFarmName(`  ${"a".repeat(80)}  `).length, 60);
  assert.equal(cleanFarmName(null), "");
  const saved = cleanFarmName("  Cedar Hill  ");
  const loaded = settingsFromRow({
    timezone: "America/Phoenix",
    area_unit: "acres",
    volume_unit: "L",
    temp_unit: "F",
    length_unit: "ft",
    water_season_start: "01-01",
    labor_season_start: "01-01",
    headland_ft: 12,
    farm_name: saved,
  });
  assert.equal(loaded.farmName, "Cedar Hill");
  assert.equal(loaded.volumeUnit, "L");
  const old = settingsFromRow({
    timezone: "America/Denver",
    area_unit: "ha",
    volume_unit: "gal",
    temp_unit: "C",
    length_unit: "m",
    water_season_start: "03-01",
    labor_season_start: "01-01",
    headland_ft: 8,
  });
  assert.equal(old.farmName, "");
  assert.equal(old.areaUnit, "ha");
  assert.equal(old.tempUnit, "C");
  assert.equal(settingsFromRow(undefined).farmName, "");
  assert.equal(settingsFromRow(null).farmName, "");
  assert.match(server, /farm_name from settings where farm_id =/);
  assert.match(server, /farm_name = \$\{cleanFarmName\(data\.farmName\)\}/);
  assert.match(read("../../../migrations/0017_farm_name.sql"), /add column if not exists farm_name text not null default ''/);
  assert.match(read("../../routes/__root.tsx"), /import "\.\.\/account-menu\.css"/);
  assert.match(read("../../components/field/water-panel.tsx"), /settings\.volumeUnit/);
  assert.match(read("../../components/apply/ApplyComposer.tsx"), /settings\.volumeUnit/);
});
