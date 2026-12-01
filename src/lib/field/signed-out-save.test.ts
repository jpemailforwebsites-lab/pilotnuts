import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

function read(path: string): string {
  return readFileSync(new URL(path, import.meta.url), "utf8");
}

test("Signed-out saves skip auth server functions", () => {
  const app = read("../../components/field/field-app.tsx");
  const book = read("../../components/field/use-book.ts");
  assert.match(app, /import \{ isSignedIn \} from "@\/lib\/auth\/safe-server"/);
  const stock = app.slice(app.indexOf('name: "stock"'), app.indexOf('name: "sends"'));
  assert.match(stock, /if \(dead\) return \{ ok: true \};\n\s*if \(!isSignedIn\(\)\) return \{ ok: true \};\n\s*if \(typeof navigator !== "undefined" && navigator\.onLine === false\) return \{ ok: true, offline: true \}/);
  assert.match(stock, /syncStock\(/);
  assert.match(book, /if \(!isSignedIn\(\)\)/);
  assert.match(book, /if \(!isSignedIn\(\)\) return \{ ok: true \}/);
});
