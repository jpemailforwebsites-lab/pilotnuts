import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const src = readFileSync(new URL("../../components/field/labor-sheet.tsx", import.meta.url), "utf8");
const chip = readFileSync(new URL("../../components/field/scope-chip.tsx", import.meta.url), "utf8");
const css = readFileSync(new URL("../../labor-compact.css", import.meta.url), "utf8");
const root = readFileSync(new URL("../../routes/__root.tsx", import.meta.url), "utf8");
const fieldStart = src.indexOf("function SpecificVarietalField(");
const field = src.slice(fieldStart, src.indexOf("export function CategoryGrid(", fieldStart));
const sheetStart = src.indexOf('aria-label={existing ? "Edit labor" : "Post labor"}');
const sheet = src.slice(sheetStart, src.indexOf("<footer", sheetStart));

test("LNV varietal chips use the shared wrapping scope-chip row, not one button per line", () => {
  assert.match(chip, /className="scope-row"/);
  assert.match(chip, /className="scope-chip"/);
  const varietals = field.slice(field.indexOf("<ScopeRow"), field.indexOf("</ScopeRow>"));
  assert.match(varietals, /<ScopeRow label="Varietal">/);
  assert.match(varietals, /varietals\.map\(\(item\) => \(\s*<ScopeChip key=\{item\.id\} label=\{item\.name\} color=\{item\.color\} dot/);
  assert.doesNotMatch(varietals, /<button/);
  assert.doesNotMatch(sheet, /fx-post-split">\s*<div>\s*<SpecificVarietalField/, "varietals must not sit in a half-width column");
  assert.match(css, /\.fx-labor-compact/);
  assert.doesNotMatch(css, /scope-(row|chip)\s*\{/, "scope-chip look is reused, not restyled");
  assert.doesNotMatch(css, /#[0-9a-f]{3,8}\b|rgba?\(|font(-family|-size)?\s*:/i, "no new colors, fonts or sizes");
  assert.match(root, /import "\.\.\/labor-compact\.css";/);
  assert.match(root, /restoreProcInline \+ "\\n" \+ laborCompactInline/);
});

test("LNV Valve chips render only for the Irrigation category", () => {
  const at = sheet.indexOf('<ScopeRow label="Valve worked">');
  assert.ok(at > 0);
  assert.equal((src.match(/label="Valve worked"/g) ?? []).length, 1);
  const before = sheet.slice(0, at);
  assert.ok(before.lastIndexOf('{category === "irrigation" ? (') > before.lastIndexOf(") : null}"), "valve row must be inside the irrigation guard");
  assert.match(sheet, /\{category === "irrigation" \? <p className="fx-k">Valve<\/p> : null\}/);
});

test("LNV saved fields unchanged (valveId still written, old entries still load)", () => {
  assert.match(src, /valveId: valve,/);
  assert.match(src, /useState\(existing\?\.valveId \|\| props\.initialValveId \|\| project0\?\.valveId \|\| ""\)/);
});

test("labor and project sheets have no free-text varietal", () => {
  assert.doesNotMatch(src, /Specify varietal/);
  assert.doesNotMatch(src, /Use varietal/);
  assert.doesNotMatch(src, /VARIETAL_CHIPS/);
  assert.doesNotMatch(src, /resolveOrCreateVarietal/);
  assert.doesNotMatch(src, /\+ Specific varietal/);
  assert.match(src, /All of \$\{props\.doc\.name\}/);
  assert.match(src, /<SpecificVarietalField doc=\{doc\} varietalId=\{target\}/);
  assert.match(src, /<SpecificVarietalField doc=\{props\.doc\} varietalId=\{varietalId\}/);
});
