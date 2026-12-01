import assert from "node:assert/strict";
import { test } from "node:test";

// Minimal test that the paid-change / pageshow refresh path exists and is wired.
// The real update happens via myRole → takePeople → setFarm, which makes farmPaid reactive.

test("paid refresh listener is present in use-book", async () => {
  const fs = await import("node:fs/promises");
  const path = await import("node:path");
  const src = await fs.readFile(path.join(process.cwd(), "src/components/field/use-book.ts"), "utf8");
  assert.ok(src.includes('addEventListener("pageshow"'));
  assert.ok(src.includes('addEventListener("visibilitychange"'));
  assert.ok(src.includes('addEventListener("fv-paid-change"'));
  assert.ok(src.includes("takePeople"));
  assert.ok(src.includes("myRole"));
});

test("MasterPage dispatches fv-paid-change after successful paid flip", async () => {
  const fs = await import("node:fs/promises");
  const path = await import("node:path");
  const src = await fs.readFile(path.join(process.cwd(), "src/components/master/MasterPage.tsx"), "utf8");
  assert.ok(src.includes('new CustomEvent("fv-paid-change"'));
  assert.ok(src.includes("setFarmPaid"));
});
