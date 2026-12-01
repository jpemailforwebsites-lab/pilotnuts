import assert from "node:assert/strict";
import test from "node:test";
import { clearConfirmedSession, isSignedIn, noteConfirmedSession } from "../auth/safe-server.ts";
import { blankField } from "./doc.ts";
import { phoneOnlyUploadOps, replayAppliedWithoutRow, signedInStatus, viewerPhoneLine } from "./order-8.ts";
import type { FieldDoc, Op } from "./types.ts";

function memoryStorage() {
  const data = new Map<string, string>();
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => { data.set(key, value); },
    removeItem: (key: string) => { data.delete(key); },
    clear: () => { data.clear(); },
  };
}

function field(id: string, name: string): FieldDoc {
  return blankField({
    id,
    name,
    rows: 1,
    vinesPerRow: 2,
    vineFt: 6,
    rowFt: 10,
    headlandFt: 0,
    lat: null,
    lon: null,
    weatherZip: null,
    now: "2026-11-14T12:00:00.000Z",
  });
}

test("isSignedIn is true for a confirmed cookie session and false for a remembered user", () => {
  const session = memoryStorage();
  const local = memoryStorage();
  const previous = globalThis.window;
  Object.defineProperty(globalThis, "window", {
    value: { sessionStorage: session, localStorage: local },
    configurable: true,
  });
  try {
    local.setItem("fv.lastUser", JSON.stringify({ id: "user-1", displayName: "Jordin", primaryEmail: "jordin@gmail.com" }));
    assert.equal(isSignedIn(), false);
    noteConfirmedSession("user-1");
    assert.equal(isSignedIn(), true);
    clearConfirmedSession();
    assert.equal(isSignedIn(), false);
    assert.equal(local.getItem("fv.lastUser")?.includes("user-1"), true);
    assert.equal(isSignedIn(), false);
  } finally {
    if (previous === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      Object.defineProperty(globalThis, "window", { value: previous, configurable: true });
    }
  }
});

test("phone-only fields upload once, and a viewer line counts them", () => {
  const local = field("r5", "R5 Test");
  const server = field("field-n", "Field N");
  const ops = phoneOnlyUploadOps([local, server], new Set(["field-n"]), []);
  assert.deepEqual(ops.map((op) => op.id), ["upload-r5"]);
  assert.equal(ops[0]?.type, "field.replace");
  assert.equal(ops[0]?.baseVersion, 0);
  const again = phoneOnlyUploadOps([local], new Set(["field-n"]), ops as Op[]);
  assert.equal(again.length, 0);
  const queued = phoneOnlyUploadOps([local], new Set(), [{ id: "c", fieldId: "r5", type: "field.create", baseVersion: 0, doc: local }]);
  assert.equal(queued.length, 0);
  assert.equal(viewerPhoneLine(0), null);
  assert.equal(viewerPhoneLine(1), "This account can only view. 1 field on this phone isn't saved.");
  assert.equal(viewerPhoneLine(2), "This account can only view. 2 fields on this phone aren't saved.");
  assert.equal(signedInStatus("Jordin", 0), "Signed in as Jordin · All saved");
  assert.equal(signedInStatus("Jordin", 2), "Signed in as Jordin · 2 waiting");
});

test("an applied field write with no row is inserted again and a live row is not", () => {
  assert.equal(replayAppliedWithoutRow({ id: "upload-r5", type: "field.replace" }, false), true);
  assert.equal(replayAppliedWithoutRow({ id: "create-1", type: "field.create" }, false), true);
  assert.equal(replayAppliedWithoutRow({ id: "upload-r5", type: "field.replace" }, true), false);
  assert.equal(replayAppliedWithoutRow({ id: "paint-1", type: "paint" }, false), false);
});
