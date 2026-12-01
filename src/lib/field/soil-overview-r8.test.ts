import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import { elementView, shiftDay, type SoilBook, type SoilReading } from "./soil-status.ts";
import { overviewFlag, overviewRow, sourceTag } from "./soil-overview.ts";

const today = "2026-11-01";

function book(readings: SoilReading[] = []): SoilBook {
  return { readings, tests: [], notes: [], dismissed: [], labs: [], runs: [], results: [] };
}

function reading(partial: Pick<SoilReading, "element" | "value" | "method" | "date"> & { id?: string }): SoilReading {
  return {
    id: partial.id ?? partial.element,
    fieldId: "f",
    zoneId: "",
    side: "soil",
    element: partial.element,
    value: partial.value,
    method: partial.method,
    date: partial.date,
    status: "logged",
    test: "lab",
  };
}

function viewOf(row: SoilReading) {
  return elementView(book([row]), "f", "", "soil", row.element, today, "soil");
}

test("index uses the existing 0-100 shown value", () => {
  const p28 = viewOf(reading({ element: "P", value: 28, method: "Lab", date: "2026-03-01" }));
  const row = overviewRow(p28);
  assert.equal(row.number, "28");
  assert.equal(row.nowPct, p28.shown);

  const capped = overviewRow(viewOf(reading({ element: "P", value: 101, method: "Lab", date: "2026-03-01" })));
  assert.equal(capped.number, "100");

  const empty = overviewRow(elementView(book(), "f", "", "soil", "P", today, "soil"));
  assert.equal(empty.number, "—");
  assert.equal(empty.nowPct, null);
});

test("tags and flags come from the view, not a hardcoded list", () => {
  const src = readFileSync(new URL("./soil-overview.ts", import.meta.url), "utf8");
  assert.equal(src.includes("Lab · 8 mo"), false);
  assert.equal(src.includes("Kit · 3 wk"), false);

  const lab = viewOf(reading({ element: "P", value: 28, method: "Lab", date: shiftDay(today, -240) }));
  assert.equal(overviewRow(lab).tag, sourceTag(lab));
  assert.equal(overviewRow(lab).tag, "Lab · 8 mo");
  assert.equal(overviewFlag(lab), "Low");

  const kit = viewOf(reading({ element: "S", value: 32, method: "Kit", date: shiftDay(today, -21) }));
  assert.equal(overviewRow(kit).tag, sourceTag(kit));
  assert.equal(overviewRow(kit).tag, "Kit · 3 wk");

  const theory = viewOf(reading({ element: "Cu", value: 45, method: "Theory", date: today }));
  assert.equal(overviewRow(theory).tag, "Theory");
  assert.equal(overviewFlag(theory), null);

  const deficient = viewOf(reading({ element: "P", value: 10, method: "Lab", date: today }));
  assert.equal(overviewFlag(deficient), "Deficient");

  const high = viewOf(reading({ element: "P", value: 70, method: "Lab", date: today }));
  assert.equal(overviewFlag(high), "High");
});

test("a row tap still opens Apply on that nutrient", () => {
  const screen = readFileSync(new URL("../../components/field/soil-screen.tsx", import.meta.url), "utf8");
  const rows = screen.split('className="sl-row"');
  assert.equal(rows.length, 2);
  assert.match(screen, /onClick=\{\(\) => props\.onGap\?\.\(view\.element\)\}/);
  assert.equal(screen.includes('className="sl-el"'), false);

  const app = readFileSync(new URL("../../components/field/field-app.tsx", import.meta.url), "utf8");
  assert.match(app, /setApplyFocus\(\{ nutrient, nonce: Date\.now\(\) \}\)/);
  assert.match(app, /setTab\("apply"\)/);
});

test("overview has no method line and no rolled-forward copy", () => {
  const screen = readFileSync(new URL("../../components/field/soil-screen.tsx", import.meta.url), "utf8");
  assert.equal(/rolled/i.test(screen), false);
  assert.equal(screen.includes("sl-method"), false);
  assert.equal(screen.includes("labMethodLine"), false);
  assert.equal(screen.includes("Lab method"), false);
  assert.equal(screen.includes("view.rolled"), false);
});

test("conditioning block is unchanged", () => {
  const screen = readFileSync(new URL("../../components/field/soil-screen.tsx", import.meta.url), "utf8");
  const slice = screen.slice(screen.indexOf("function BroadcastList("), screen.indexOf("function LabFacts("));
  assert.equal(createHash("sha256").update(slice).digest("hex"), "f9c65c56e7dc30b06018b841fe593035d9790ba2a843e5bb493702e021e35094");
  assert.equal(
    screen.includes("<span><b>Conditioning</b><small>{notes.length} notes · {notes.filter((note) => note.laborHours).length} with labor</small></span>"),
    true,
  );
});

test("soil engines are untouched", () => {
  const hash = (name: string) => createHash("sha256").update(readFileSync(new URL(name, import.meta.url))).digest("hex");
  assert.equal(hash("./soil-status.ts"), "34d925c8739f537d1f42c7fdd184fe3465edfc45654b626863423bdffb8c8790");
  assert.equal(hash("./conditioning.ts"), "4a88c5231169da4d65290ae8f6416264c2721e04bf1b947ec92483d76e2eb804");
  assert.equal(hash("./soil-unit.ts"), "876b4aedc0dc5eece1323d5edf405dc9a77f812e30a2ee47b431df524dcfbcfa");
});
