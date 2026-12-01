import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { issueAge } from "./labor.ts";

function read(rel: string): string {
  return readFileSync(new URL(rel, import.meta.url), "utf8");
}

test("IssueSheet imports and calls issueAge so tapping a Home board issue does not crash", () => {
  const sheet = read("../../components/field/labor-sheet.tsx");
  // Must import the real name (the old alias caused ReferenceError: issueAge is not defined)
  assert.match(sheet, /import \{[^}]*\bissueAge\b[^}]*\} from "@\/lib\/field\/labor"/);
  assert.doesNotMatch(sheet, /issueAge as noteAge/);
  // Call site must use the imported name
  assert.match(sheet, /const age = issueAge\(props\.issue\.date, props\.today\)/);
  // Function itself is defined and returns a label
  assert.equal(issueAge("2026-11-20", "2026-11-25"), "5d");
  assert.equal(issueAge("2026-11-25", "2026-11-25"), "Today");
});
