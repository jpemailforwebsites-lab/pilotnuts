import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

test("a 401 reload keeps all fields", () => {
  const book = readFileSync(new URL("../../components/field/use-book.ts", import.meta.url), "utf8");
  const signOut = book.slice(book.indexOf("if (prev && !next)"), book.indexOf("if (prev && !next)") + 300);
  assert.doesNotMatch(signOut, /fields:\s*\[\]/);
  const none = book.slice(book.indexOf('remote.access === "none"'), book.indexOf('remote.access === "none"') + 200);
  assert.match(none, /return \{ ok: true \}/);
  assert.doesNotMatch(none, /setFields\(\[\]\)/);
});
