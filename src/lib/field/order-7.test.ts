import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

function read(path: string): string {
  return readFileSync(new URL(path, import.meta.url), "utf8");
}

test("empty cards sign in, and a local field is kept on pull", () => {
  const card = read("../../components/field/no-field-card.tsx");
  const setup = read("../../components/field/setup-field-card.tsx");
  const app = read("../../components/field/field-app.tsx");
  const focus = read("../../components/field/focus.tsx");
  const plan = read("../../components/field/plan-screen.tsx");
  const apply = read("../../components/apply/ApplyComposer.tsx");
  const book = read("../../components/field/use-book.ts");
  const map = read("../../components/field/map-canvas.tsx");
  const phone = read("../sync/phone-keep.ts");

  assert.match(card, /Already use FieldView\?/);
  assert.match(card, />Sign in</);
  assert.match(card, /to load your fields\./);
  assert.match(card, /window\.location\.assign\("\/login"\)/);
  assert.match(card, /className="text-btn"/);
  assert.match(card, /if \(signedIn\) return null/);
  assert.match(card, /\+ New field/);
  assert.match(card, /Start by mapping your rows\./);
  assert.doesNotMatch(card, /useEffect|localStorage/);

  assert.match(setup, /EmptySignIn/);
  assert.match(setup, /Set up field/);
  assert.match(setup, /Start by mapping your rows on the Field tab\./);
  assert.match(setup, /signedIn=\{props\.signedIn\}/);

  assert.match(app, /<NoFieldCard onNew=\{\(\) => setSheet\("newfield"\)\} signedIn=\{!!book\.user\} \/>/);
  assert.doesNotMatch(app, /phoneWaitingBanner/);
  assert.doesNotMatch(app, /waitingNote/);
  assert.match(focus, /className="hub-sync-line is-signin"/);
  assert.match(focus, /Sign in to sync/);
  assert.match(app, /window\.location\.assign\("\/login"\)/);
  assert.match(app, /onNewField=\{\(\) => setSheet\("newfield"\)\}\s+signedIn=\{!!book\.user\}/);
  assert.match(app, /PlanScreen doc=\{null\}[\s\S]*signedIn=\{!!book\.user\}/);
  assert.match(app, /if \(!book\.hydrated \|\| !book\.user \|\| !book\.editor\) return;\s*return startDeviceSync\(\)/);
  assert.match(focus, /<OnboardingScreen email=\{props\.userEmail \?\? ""\} onNewField=\{props\.onNewField\} onImport=\{props\.onImport\} \/>/);
  assert.match(focus, /SetupFieldCard, \{ title: "Data", onNewField: props\.onNewField, signedIn: props\.signedIn \}/);
  assert.match(focus, /onClick: props\.onSignIn/);
  assert.match(plan, /SetupFieldCard title="Plan" onNewField=\{props\.onNewField\} signedIn=\{props\.signedIn\}/);
  assert.match(apply, /SetupFieldCard title="Apply" onNewField=\{props\.onNewField\} signedIn=\{props\.signedIn\}/);

  assert.match(book, /unionLocalFields\(current\.fields, keepPhoneOnlyFields\(current\.fields, nextFields\)\)/);
  assert.match(book, /unionLocalFields\(latest\.fields, keepPhoneOnlyFields\(latest\.fields, nextFields\)\)/);
  assert.match(phone, /export function unionLocalFields/);
  assert.match(phone, /\(row\.version \?\? 0\) !== 0/);
  assert.doesNotMatch(map, /Already use FieldView/);
  assert.doesNotMatch(map, /EmptySignIn/);
});
