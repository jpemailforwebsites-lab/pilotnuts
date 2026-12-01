import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { VIEW_ONLY, viewerWrite } from "./write-gate.ts";

test("a viewer cannot write stock or apply, and an editor can", () => {
  assert.deepEqual(viewerWrite("viewer", true), { ok: false, reason: VIEW_ONLY });
  assert.deepEqual(viewerWrite("editor", true), { ok: true });
  assert.deepEqual(viewerWrite("admin", true), { ok: true });
  assert.deepEqual(viewerWrite(null, false), { ok: true });
  assert.equal(VIEW_ONLY, "View only. Ask for editor access in Settings.");
  const receive = readFileSync(new URL("../../components/stock/ReceiveSheet.tsx", import.meta.url), "utf8");
  const apply = readFileSync(new URL("../../components/apply/ApplyComposer.tsx", import.meta.url), "utf8");
  const app = readFileSync(new URL("../../components/field/field-app.tsx", import.meta.url), "utf8");
  assert.match(receive, /if \(writeBlocked\)/);
  assert.ok(receive.indexOf("if (writeBlocked)") < receive.indexOf("onReceive("));
  assert.match(apply, /if \(props\.writeBlocked\)/);
  assert.match(app, /writeBlocked=\{book\.user && book\.role === "viewer" \? VIEW_ONLY : null\}/);
  assert.match(app, /if \(book\.user && book\.role === "viewer"\) \{ setNotice\(VIEW_ONLY\); return; \}/);
});
