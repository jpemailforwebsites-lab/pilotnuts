import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

test("Plan and New field label estimated acres with est.", () => {
  const plan = readFileSync(new URL("../../components/field/plan-screen.tsx", import.meta.url), "utf8");
  assert.match(plan, /planVarietal\.name\} · \{summary\.vines\.toLocaleString\("en-US"\)\} \{summary\.vines === 1 \? "vine" : "vines"\} · \{summary\.acres\.toFixed\(2\)\} ac\{summary\.override \? "" : " est\."\}/);
  assert.match(plan, /scopeName\} · \{summary\.vines\.toLocaleString\("en-US"\)\} \{summary\.vines === 1 \? "vine" : "vines"\} · \{summary\.acres\.toFixed\(2\)\} ac\{summary\.override \? "" : " est\."\}/);
  const sheet = readFileSync(new URL("../../components/field/new-field-sheet.tsx", import.meta.url), "utf8");
  assert.match(sheet, /acres != null \? ` · \$\{acres\.toFixed\(2\)\} ac est\.` : ""/);
  assert.match(sheet, /countAcres != null \? ` · \$\{countAcres\.toFixed\(2\)\} ac est\.` : ""/);
  const apply = readFileSync(new URL("../../components/apply/ApplyComposer.tsx", import.meta.url), "utf8");
  assert.match(apply, /const estLabel = doc && !scopeSummary\(doc, "field"\)\.override \? " est\." : "";/);
  assert.match(apply, /\$\{areaSuffix\(props\.settings\.areaUnit\)\}\$\{estLabel\}/);
});
