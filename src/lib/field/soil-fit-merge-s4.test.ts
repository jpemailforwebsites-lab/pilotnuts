import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import { SOIL_CONFIG, type ConditionNote } from "./soil-status.ts";
import { fitRows } from "./soil-fit.ts";

function note(partial: Pick<ConditionNote, "id" | "note"> & { title?: string }): ConditionNote {
  return {
    id: partial.id,
    fieldId: "f",
    zoneId: "",
    date: "2026-11-01",
    title: partial.title ?? "Organic matter",
    where: "Whole field",
    note: partial.note,
    laborHours: null,
    nudge: 0,
  };
}

test("fitRows keeps the path order and marks only the spreads", () => {
  const rows = fitRows([]);
  assert.equal(rows.length, 5);
  assert.deepEqual(rows.map((row) => row.name), SOIL_CONFIG.path.fixes.map((fix) => fix.name));
  assert.deepEqual(rows.map((row) => row.cost), SOIL_CONFIG.path.fixes.map((fix) => fix.cost));
  assert.deepEqual(rows.map((row) => row.spread), [true, true, false, false, false]);
});

test("a site-fit note marks its row, and a sample id does not", () => {
  const added = fitRows([note({ id: "n1", note: "Site fit · fix 1" })]);
  assert.equal(added[0].added, true);
  assert.equal(added[0].noteId, "n1");
  assert.equal(added[1].added, false);

  const hidden = fitRows([note({ id: "sample-n1", note: "Site fit · fix 1" })]);
  assert.equal(hidden[0].added, false);
  assert.equal(hidden[0].noteId, null);
});

test("soil-fit does not hardcode costs or the path title", () => {
  const src = readFileSync(new URL("./soil-fit.ts", import.meta.url), "utf8");
  assert.equal(src.includes("CHEAP"), false);
  assert.equal(src.includes("MID"), false);
  assert.equal(src.includes("COSTLY"), false);
  assert.equal(src.includes("Clay holds"), false);
});

test("overview markup has the site-fit and conditioning rows", () => {
  const screen = readFileSync(new URL("../../components/field/soil-screen.tsx", import.meta.url), "utf8");
  for (const text of ["sl-fit", "sl-fix", "sl-cov-item", "Details ▸", "Structure looks good", " broadcast"]) {
    assert.equal(screen.includes(text), true, text);
  }
  for (const text of ["sample case", "From Jar test", "From Slake", "Table ▸"]) {
    assert.equal(screen.includes(text), false, text);
  }
  assert.equal(screen.split('className="sl-row"').length - 1, 1);
});

test("the conditioning slice is unchanged", () => {
  const screen = readFileSync(new URL("../../components/field/soil-screen.tsx", import.meta.url), "utf8");
  const slice = screen.slice(screen.indexOf("function BroadcastList("), screen.indexOf("function LabFacts("));
  assert.equal(createHash("sha256").update(slice).digest("hex"), "f9c65c56e7dc30b06018b841fe593035d9790ba2a843e5bb493702e021e35094");
});

test("calc files stay locked", () => {
  const hash = (name: string) => createHash("sha256").update(readFileSync(new URL(name, import.meta.url))).digest("hex");
  assert.equal(hash("./soil-status.ts"), "34d925c8739f537d1f42c7fdd184fe3465edfc45654b626863423bdffb8c8790");
  assert.equal(hash("./conditioning.ts"), "4a88c5231169da4d65290ae8f6416264c2721e04bf1b947ec92483d76e2eb804");
  assert.equal(hash("./soil-unit.ts"), "876b4aedc0dc5eece1323d5edf405dc9a77f812e30a2ee47b431df524dcfbcfa");
  assert.equal(hash("./crop-pack.ts"), "119cfea86f7fece94c28fae341ee2b5c565ead639dd5395586f634e9ed377b83");
});

test("styles.css keeps the build-10 prefix and a balanced S4 block", () => {
  const css = readFileSync(new URL("../../styles.css", import.meta.url), "utf8");
  const marker = "\n/* S4 SOIL-FIT-MERGE */";
  const i = css.indexOf(marker);
  assert.equal(i > 0, true);
  assert.equal(createHash("sha256").update(css.slice(0, i)).digest("hex"), "9ab1ba468063f6cb4de539bc06ac6bf01f112973986ed1c6a244de2176cfffa6");
  assert.equal(css.split("/* S4 SOIL-FIT-MERGE */").length - 1, 1);
  assert.equal(css.split("{").length, css.split("}").length);
});
