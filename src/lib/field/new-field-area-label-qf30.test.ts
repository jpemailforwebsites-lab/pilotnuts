import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import assert from "node:assert/strict";

describe("QF-30 new-field area label", () => {
  it("New field passes noneLabel=\"Area\" and no noneLabel=\"None\" call remains", () => {
    const news = readFileSync("src/components/field/new-field-sheet.tsx", "utf8");
    const book = readFileSync("src/components/field/book-pages.tsx", "utf8");
    assert.ok(news.includes('noneLabel="Area"'), "New field passes Area");
    assert.ok(!news.includes('noneLabel="None"'), "New field no longer passes None");
    assert.ok(book.includes('noneLabel="Area"'), "Field setup passes Area");
    assert.ok(!book.includes('noneLabel="None"'), "Field setup no longer passes None");
  });

  it("station-editor type still accepts both labels", () => {
    const ed = readFileSync("src/components/field/station-editor.tsx", "utf8");
    assert.ok(ed.includes('noneLabel: "None" | "Area"'), "type union kept");
  });
});
