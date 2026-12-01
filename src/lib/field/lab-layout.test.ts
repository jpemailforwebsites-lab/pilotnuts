import assert from "node:assert/strict";
import test from "node:test";
import { layoutPageMarkdown, textIsThin } from "./lab-layout.ts";

test("positioned items become a column-aligned table", () => {
  const markdown = layoutPageMarkdown([
    { str: "Sample A", x: 10, y: 140, width: 60, height: 10 },
    { str: "N", x: 10, y: 100, width: 10, height: 10 },
    { str: "P", x: 90, y: 101, width: 10, height: 10 },
    { str: "K", x: 170, y: 99, width: 10, height: 10 },
    { str: "ppm", x: 10, y: 86, width: 24, height: 10 },
    { str: "ppm", x: 90, y: 86, width: 24, height: 10 },
    { str: "ppm", x: 170, y: 86, width: 24, height: 10 },
    { str: "1.2", x: 10, y: 72, width: 18, height: 10 },
    { str: ".74", x: 90, y: 72, width: 18, height: 10 },
    { str: "140", x: 170, y: 72, width: 18, height: 10 },
  ]);
  assert.match(markdown, /Sample A/);
  assert.match(markdown, /\| N \| P \| K \|/);
  assert.match(markdown, /\| 1\.2 \| \.74 \| 140 \|/);
  assert.equal(textIsThin(markdown), false);
});

test("a page with almost no numbers is thin", () => {
  assert.equal(textIsThin(""), true);
  assert.equal(textIsThin("Laboratory report\nPage 1"), true);
  assert.equal(textIsThin("N 1"), true);
});
