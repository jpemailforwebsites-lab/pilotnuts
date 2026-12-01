import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

function read(path: string): string {
  return readFileSync(new URL(path, import.meta.url), "utf8");
}

const LINES = [
  "A station runs the water math. A ZIP is a heads-up only. Set either in Field setup.",
  "Projects and issues stay here until they're done.",
  "Post labor, an issue or a project. An issue can be pinned to a vine.",
  "Search the sample catalog or enter your own product.",
  "Load stock in Apply picks from these bottles.",
  "Each send in Apply takes the amount off the bottle.",
  "Fertigation, Broadcast or Foliar, then the varietal and stage.",
  "Load stock adds a bottle. The budget shows the pending change before you send.",
  "Takes it from Stock, counts it as Applied on Plan and logs it in Data.",
  "Planned, Applied and Left for each nutrient. Pick Whole field or a varietal.",
  "Crop says numbers are a starting point. A test or your own target replaces them.",
  "Moves the block to its next stage. Block age is set on the varietal.",
  "Every send, labor post, water test and harvest lands here.",
  "Pick a season, or compare it with another.",
  "Save the log as a CSV from the top right.",
];

test("each tab ? opens its own 3-tip sheet and nothing is stored", () => {
  const tips = read("../../components/field/tips-sheet.tsx");
  const focus = read("../../components/field/focus.tsx");
  const plan = read("../../components/field/plan-screen.tsx");
  const apply = read("../../components/apply/ApplyComposer.tsx");
  const data = read("../../components/field/data-landing.tsx");
  const stock = read("../../components/field/stock-screen.tsx");
  const cabinets = read("../../components/stock/StockCabinets.tsx");
  const card = read("../../components/field/no-field-card.tsx");
  const app = read("../../components/field/field-app.tsx");
  const map = read("../../components/field/map-canvas.tsx");
  const tray = read("../../components/field/vine-tray.tsx");
  const sheet = read("../../components/field/panels.tsx");

  for (const line of LINES) assert.match(tips, new RegExp(line.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
  for (const title of ["Weather", "The board", "Post with +", "+ Receive", "Used in Apply", "Sends take from it", "Pick how it goes on", "Load from Stock", "Send", "Season budget", "default", "Advance", "The log", "Seasons", "Export"]) {
    assert.match(tips, new RegExp(`title: "${title.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}"`));
  }
  assert.match(tips, /const shown = tips\.slice\(0, 3\)/);
  assert.match(tips, /useState\(false\)/);
  assert.doesNotMatch(tips, /useEffect|localStorage|setItem|indexedDB|onCommit/);
  assert.match(tips, /aria-label=\{`\$\{tab\} tips`\}/);
  assert.match(tips, /footer=\{<button type="button" className="btn btn-ghost btn-lg" onClick=\{onClose\}>Back<\/button>\}/);
  const sheetFn = sheet.slice(sheet.indexOf("export function Sheet"), sheet.indexOf("export function Confirm"));
  assert.match(sheetFn, /className="scrim is-open" onClick=\{onClose\}/);
  assert.match(sheetFn, /aria-label="Close"/);
  assert.match(sheetFn, /useBackLayer\("sheet"/);

  assert.match(focus, /\{doc \? <TipsButton tab="Home" tips=\{HOME_TIPS\} \/> : null\}/);
  assert.match(card, /aria-label="New field tips"/);
  assert.doesNotMatch(card, /Home tips|TipsButton/);
  const home = focus.slice(focus.indexOf("function HomeScreen"), focus.indexOf("function DataHub"));
  const empty = home.slice(home.indexOf('savedField === "no"'), home.indexOf(") : paint ? ("));
  assert.match(empty, /OnboardingScreen/);
  assert.doesNotMatch(empty, /TipsButton/);

  assert.match(apply, /<TipsButton tab="Apply" tips=\{APPLY_TIPS\} \/>/);
  const head = apply.slice(apply.indexOf('<header className="ap-head">'), apply.indexOf("</header>"));
  assert.doesNotMatch(head, /setLoaded|setDraftQty|setLooking|setPicked|setWhole|setDesignation/);

  assert.match(stock, /<TipsButton tab="Stock" tips=\{STOCK_TIPS\} \/>/);
  assert.match(cabinets, /<TipsButton tab="Stock" tips=\{STOCK_TIPS\} \/>/);
  assert.match(cabinets, /\{open \? null : <TipsButton tab="Stock"/);

  const planEmpty = plan.slice(plan.indexOf("if (!doc || !summary)"), plan.indexOf("const scopeName"));
  assert.match(planEmpty, /SetupFieldCard/);
  assert.doesNotMatch(planEmpty, /TipsButton|tab-help/);
  const setup = read("../../components/field/setup-field-card.tsx");
  assert.match(setup, /No field yet/);
  assert.match(setup, /Set up field/);
  assert.match(setup, /className="sp-head"/);
  assert.match(plan, /<TipsButton tab="Plan" tips=\{PLAN_TIPS\} \/>/);

  const dataHead = data.slice(data.indexOf('className="dt-top"'), data.indexOf("</header>", data.indexOf('className="dt-top"')));
  assert.match(dataHead, /<PageTitle>Data<\/PageTitle>/);
  assert.match(dataHead, /<TipsButton tab="Data" tips=\{DATA_TIPS\} \/>/);
  assert.match(dataHead, /className="dt-export"/);
  const dataBody = focus.slice(focus.indexOf("function DataBody"), focus.indexOf('if (route.name === "hub")'));
  assert.match(dataBody, /SetupFieldCard/);
  assert.doesNotMatch(dataBody, /TipsButton|DATA_TIPS/);
  assert.match(setup, /No field yet/);

  assert.doesNotMatch(app, /TipsButton|Field tips|tab-help/);
  assert.doesNotMatch(map, /TipsButton|Field tips|tab-help/);
  assert.doesNotMatch(tray, /TipsButton|Field tips|tab-help/);
});
