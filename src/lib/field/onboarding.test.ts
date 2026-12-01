import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

function read(path: string): string {
  return readFileSync(new URL(path, import.meta.url), "utf8");
}

test("First-run onboarding shows New field and Import field", () => {
  const screen = read("../../components/field/onboarding.tsx");
  const focus = read("../../components/field/focus.tsx");
  const css = read("../../styles.css");
  const app = read("../../components/field/field-app.tsx");
  assert.match(screen, /aria-label="Add your first field"/);
  assert.match(screen, /\{props\.email \? <p className="ob-email">\{props\.email\}<\/p> : null\}/);
  assert.match(screen, /<h1 className="ob-title">TerraVine<\/h1>/);
  assert.match(screen, /<p className="ob-sub">Add your first field<\/p>/);
  assert.match(screen, /onClick=\{props\.onNewField\}>New field</);
  assert.match(screen, /onClick=\{props\.onImport\}>Import field</);
  assert.match(screen, /Import does not require a field first/);
  assert.doesNotMatch(screen, /farm|Name your/i);
  const home = focus.slice(focus.indexOf("function HomeScreen"), focus.indexOf("function DataHub"));
  const at = home.indexOf('savedField === "no"', home.indexOf("wx-hero"));
  const empty = home.slice(at, home.indexOf("Opening saved field"));
  assert.match(empty, /<OnboardingScreen email=\{props\.userEmail \?\? ""\} onNewField=\{props\.onNewField\} onImport=\{props\.onImport\} \/>/);
  assert.doesNotMatch(empty, /NoFieldCard|wx-hero/);
  assert.match(home, /<HomeCalendar/);
  assert.match(app, /onNewField=\{\(\) => setSheet\("newfield"\)\}/);
  assert.match(app, /onImport=\{\(\) => fileRef\.current\?\.click\(\)\}/);
  assert.match(css, /\.ob-title \{ color: #C9A227;/);
  assert.match(css, /\.ob-btn \{ display: block;/);
  assert.match(css, /\.ob-note \{ color: #8A8173;/);
});
