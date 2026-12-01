import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { shouldAutoFit } from "./map-view.ts";
import { journalOps, syncFace } from "./sync-face.ts";
import { parseHoursText } from "./units.ts";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");

test("hours text keeps one decimal from 0.25 to 24", () => {
  assert.equal(parseHoursText("1.5"), 1.5);
  assert.equal(parseHoursText("1,5"), 1.5);
  assert.equal(parseHoursText("0.25"), 0.25);
  assert.equal(parseHoursText("24"), 24);
  assert.equal(parseHoursText("1."), null);
  assert.equal(parseHoursText("0.2"), null);
  assert.equal(parseHoursText("24.5"), null);
});

test("sync face never says synced before the ack or while edits are waiting", () => {
  const base = { onLine: true, reachable: true, signedIn: true, pending: 0, acked: false };
  assert.equal(syncFace(base), "syncing");
  assert.equal(syncFace({ ...base, acked: true }), "synced");
  assert.equal(syncFace({ ...base, acked: true, pending: 4 }), "syncing");
  assert.equal(syncFace({ ...base, onLine: false, pending: 4, acked: true }), "offline");
  assert.equal(syncFace({ ...base, reachable: false, pending: 4 }), "offline");
  assert.equal(syncFace({ ...base, signedIn: false }), "local");
  assert.equal(journalOps({ state: { ops: [{ id: "a" }, { id: "b" }, { nope: true }, null] } }).length, 2);
  assert.equal(journalOps(null).length, 0);
});

test("a short first map measure refits when the real box arrives, a tray does not", () => {
  assert.equal(shouldAutoFit({ prevW: 390, prevH: 80, width: 390, height: 700, userAdjusted: false, walking: false }), "fit");
  assert.equal(shouldAutoFit({ prevW: 390, prevH: 80, width: 390, height: 700, userAdjusted: true, walking: false }), "keep");
  assert.equal(shouldAutoFit({ prevW: 390, prevH: 760, width: 390, height: 420, userAdjusted: false, walking: false }), "keep");
  assert.equal(shouldAutoFit({ prevW: 390, prevH: 420, width: 390, height: 760, userAdjusted: false, walking: true }), "keep");
});

test("order 20 wires the queue, the hours draft, an empty task, and a still map", () => {
  const book = read("../../components/field/use-book.ts");
  const header = read("../../components/field/FieldHeader.tsx");
  const app = read("../../components/field/field-app.tsx");
  const sheet = read("../../components/field/labor-sheet.tsx");
  const map = read("../../components/field/map-canvas.tsx");
  const scheduler = read("../sync/scheduler.ts");
  assert.match(book, /useLayoutEffect/);
  assert.match(book, /journalOps\(readPhoneJournal\(/);
  assert.match(book, /setAcked\(true\)/);
  assert.match(book, /noteOnline\(\)/);
  assert.match(scheduler, /arm\(task, 0\)/);
  assert.doesNotMatch(scheduler, /Math\.random\(\) \* 1_500/);
  assert.doesNotMatch(header, /#9caf88/);
  assert.doesNotMatch(header, /syncState|syncLabel|showSync/);
  assert.doesNotMatch(header, /pending > 99 \? "99" : pending/);
  assert.doesNotMatch(header, /status-pill|fx-sync-pill|className="led"/);
  assert.match(header, /aria-label="New field"/);
  assert.match(header, /#C4A035/);
  assert.match(header, /#c45c4a/);
  assert.match(app, /syncFace\(/);
  assert.doesNotMatch(sheet, /if \(!task\.trim\(\)\) setTask\(next\.notes \|\| next\.name\)/);
  assert.match(sheet, /task\.trim\(\) \|\| chosen\?\.name/);
  assert.match(sheet, /placeholder=\{project \? `e\.g\. \$\{project\.notes \|\| project\.name\}`/);
  assert.match(sheet, /hoursDraft/);
  assert.match(sheet, /parseHoursText/);
  assert.match(map, /fittedReal/);
  assert.match(map, /Math\.abs\(prev\.w - width\) < 64/);
  const start = app.indexOf('{tool === "mark" && selection.length === 0');
  const chips = app.slice(start, app.indexOf('{tool === "group"', start));
  assert.match(chips, /setArmed\(state\)/);
  assert.doesNotMatch(chips, /mapRef|\.fit\(|\bframe\(|\breveal\(/);
});
