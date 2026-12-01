import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import { fitRank } from "./cond-notes.ts";
import { addFix, fitTag } from "./soil-fit.ts";
import { readBook, seedSample } from "./soil-status.ts";

const SCREEN = new URL("../../components/field/soil-screen.tsx", import.meta.url);
const CSS = new URL("../../styles.css", import.meta.url);
const STYLES_BEFORE = "0170a6595e4406ad80332ae32b92aca44466c4ff33e165e1f2bdd9a5c1a7b377";
const SLICE_HASH = "f9c65c56e7dc30b06018b841fe593035d9790ba2a843e5bb493702e021e35094";
const LINE_274 = '  const notes = book.notes.filter((note) => note.fieldId === doc.id && (note.zoneId === zoneId || note.zoneId === "" || zoneId === ""));';
const COUNT = "{notes.length} notes · {notes.filter((note) => note.laborHours).length} with labor";

const LOCKS: Record<string, string> = {
  "./soil-status.ts": "34d925c8739f537d1f42c7fdd184fe3465edfc45654b626863423bdffb8c8790",
  "./conditioning.ts": "4a88c5231169da4d65290ae8f6416264c2721e04bf1b947ec92483d76e2eb804",
  "./soil-unit.ts": "876b4aedc0dc5eece1323d5edf405dc9a77f812e30a2ee47b431df524dcfbcfa",
  "./crop-pack.ts": "119cfea86f7fece94c28fae341ee2b5c565ead639dd5395586f634e9ed377b83",
  "./croppack-rules.json": "1d09cfe44b1e2095f8feed79c252d6f6235129d5bb9032b0e506205a3588eae0",
  "./budget.ts": "bd75d070688a2f8b5a555a4c3ed71a62675cf12a9e70a0547c4c59653c392c5e",
  "./sends.ts": "2d86d3fec6c40ba8a74bb72fa9c32143e5cb3a635aa76bb2f97da3ffbfae81b7",
  "./budget-stage.ts": "85d0232fc550ce9215aae78583d3addcd5a4f133785a576fbaec7dc604458136",
  "./stock.ts": "3856bd17932a5f2de1546f496cfa8f06b149d78751e7f70a181582c6cb038663",
  "./soil-sources.ts": "64a3650c13db07225b59b3941e493553621fa170d1930215d650c97dfb413953",
  "./soil-fit.ts": "8225770a43c1f443b188277ea10e022c465e1372196e0047b4727122a2ecb8d9",
  "./soil-overview.ts": "f3d99984e83927f6e292f050360354046be40a5a812a33b7c63186fa03791e3b",
  "./units.ts": "5634ca3da82b0866ca5f7beb376ecfa79269fd987be4ebf19edab4e7aa293a81",
};

function hash(path: string): string {
  return createHash("sha256").update(readFileSync(new URL(path, import.meta.url))).digest("hex");
}

function screenText(): string {
  return readFileSync(SCREEN, "utf8");
}

function notesList(screen = screenText()): string {
  return screen.slice(screen.indexOf("function CondNotes("), screen.indexOf("function BroadcastList("));
}

function stubWindow() {
  const store = new Map<string, string>();
  globalThis.window = {
    localStorage: {
      getItem: (key: string) => (store.has(key) ? store.get(key)! : null),
      setItem: (key: string, value: string) => { store.set(key, String(value)); },
      removeItem: (key: string) => { store.delete(key); },
      clear: () => { store.clear(); },
    },
    dispatchEvent: () => true,
  } as unknown as Window & typeof globalThis;
}

test("condition lists the same notes the overview counts", () => {
  const screen = screenText();
  const list = notesList(screen);
  assert.equal(screen.split(LINE_274).length - 1, 1);
  assert.equal(screen.includes(`<small>${COUNT}</small>`), true);
  assert.equal(list.includes(`<span>{props.notes.length} notes · {props.notes.filter((note) => note.laborHours).length} with labor</span>`), true);
  assert.equal(screen.split('<CondNotes notes={notes} facts={facts} zoneId={zoneId} onPostLabor={props.onPostLabor} />').length - 1, 1);
  assert.equal(screen.includes("notes={[]}"), true);
  assert.equal(list.includes("props.notes.map((note) =>"), true);
  assert.equal(list.includes("sample-"), false);
  stubWindow();
  seedSample("s7a-field", "2026-11-01");
  const notes = readBook().notes.filter((note) => note.fieldId === "s7a-field");
  assert.deepEqual(notes.map((note) => note.id), ["sample-compost", "sample-cover", "sample-gypsum"]);
  assert.equal(`${notes.length} notes · ${notes.filter((note) => note.laborHours).length} with labor`, "3 notes · 2 with labor");
});

test("locked labor is text and the open list has one button", () => {
  const list = notesList();
  assert.equal(list.includes("const locked = conditioningPlan(props.facts).locked;"), true);
  assert.equal(list.includes('<span className="sl-labor is-text">'), true);
  assert.equal(list.split("<button").length - 1, 1);
  assert.equal(list.includes("plan.locked"), false);
  const span = list.slice(list.indexOf('<span className="sl-labor is-text">'), list.indexOf("</span>", list.indexOf("sl-labor is-text")) + "</span>".length);
  assert.equal(span.includes("onClick"), false);
  assert.equal(span.includes("href"), false);
});

test("an empty book says there are no notes", () => {
  const list = notesList();
  assert.equal(list.includes('<p className="sl-notes-empty">No notes yet.</p>'), true);
  const notes: { laborHours: number | null }[] = [];
  assert.equal(`${notes.length} notes · ${notes.filter((note) => note.laborHours).length} with labor`, "0 notes · 0 with labor");
});

test("a site-fit note keeps the rank stored in its text", () => {
  assert.equal(fitRank({ note: fitTag(1) }), 1);
  assert.equal(fitRank({ note: fitTag(5) }), 5);
  for (const body of ["Top-dressed mid-rows before rain.", "Seeded after harvest pass.", "Broadcast on clay patches.", "Site fit · fix 9", "", "my note"]) {
    assert.equal(fitRank({ note: body }), 0, body);
  }
  stubWindow();
  seedSample("s7a-fit", "2026-11-01");
  addFix({ fieldId: "s7a-fit", zoneId: "", today: "2026-11-01", zoneName: "Whole field", rank: 1, name: "Organic matter" });
  const added = readBook().notes.find((note) => note.fieldId === "s7a-fit" && note.title === "Organic matter");
  assert.equal(added?.note, "Site fit · fix 1");
  assert.equal(added ? fitRank(added) : 0, 1);
  assert.equal(notesList().includes('{rank > 0 ? <em className="sl-fit-tag">{fitTag(rank)}</em> : null}'), true);
});

test("note bodies stay out and the locked slice is unchanged", () => {
  const screen = screenText();
  const list = notesList(screen);
  assert.equal(list.includes("note.note"), false);
  assert.equal(screen.includes("<span>{props.cond.length} broadcast</span>"), true);
  assert.equal(screen.split('<p className="sl-foot">Crop + texture unlock Conditioning.</p>').length - 1, 1);
  const slice = screen.slice(screen.indexOf("function BroadcastList("), screen.indexOf("function LabFacts("));
  assert.equal(createHash("sha256").update(slice).digest("hex"), SLICE_HASH);
});

test("styles.css keeps the S6 file and a balanced S7a block", () => {
  const css = readFileSync(CSS, "utf8");
  const marker = "\n/* S7a COND-COUNT */";
  const i = css.indexOf(marker);
  assert.equal(i > 0, true);
  assert.equal(createHash("sha256").update(css.slice(0, i)).digest("hex"), STYLES_BEFORE);
  assert.equal(css.split("/* S7a COND-COUNT */").length - 1, 1);
  assert.equal(css.includes("/* S6 APPLY-SOIL-TABLE */"), false);
  assert.equal(css.split("{").length, css.split("}").length);
  const block = css.slice(i);
  assert.equal(block.includes("Rate"), false);
  const sizes = [...block.matchAll(/font:\s*\d+\s+(\d+)px/g)].map((match) => Number(match[1]));
  assert.equal(sizes.length > 0, true);
  for (const size of sizes) assert.equal(size >= 11 && size <= 14, true, String(size));
});

test("soil engines stay locked", () => {
  for (const [path, expected] of Object.entries(LOCKS)) assert.equal(hash(path), expected, path);
});
