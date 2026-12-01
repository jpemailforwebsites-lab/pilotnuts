import assert from "node:assert/strict";
import test from "node:test";
import { blankField } from "./doc.ts";
import { healthPayload, signInToSaveBody, signInToSaveResponse } from "./health.ts";
import { applyOp, applyPaintNewest, replay } from "./ops.ts";
import { stateAt } from "./doc.ts";
import type { CellState, Op } from "./types.ts";

test("/api/health shape", () => {
  const up = healthPayload({
    db: "up",
    database: "permanent",
    sha: "abc1234def56",
    source: "github.com/jpemailforwebsites-lab/jdp1133",
    builtAt: "2026-10-06T06:00:00.000Z",
    migrations: ["0001_auth.sql", "0002_fieldview.sql", "0007_daily_backup.sql"],
  });
  assert.equal(up.ok, true);
  assert.equal(up.db, "up");
  assert.equal(up.database, "permanent");
  assert.equal(up.sha, "abc1234def56");
  assert.equal(up.source, "github.com/jpemailforwebsites-lab/jdp1133");
  assert.ok(up.builtAt.includes("T"));
  assert.deepEqual(up.migrations[0], "0001_auth.sql");
  assert.equal(up.migrations.at(-1), "0007_daily_backup.sql");
  const down = healthPayload({
    db: "down",
    database: "temporary",
    sha: "abc1234def56",
    source: "github.com/jpemailforwebsites-lab/jdp1133",
    builtAt: "2026-10-06T06:00:00.000Z",
    migrations: [],
  });
  assert.equal(down.ok, false);
  assert.equal(down.db, "down");
  assert.equal(down.database, "temporary");
  assert.deepEqual(signInToSaveBody(), { error: "Sign in to save" });
});

test("a signed-out write is refused", async () => {
  const refused = signInToSaveResponse();
  assert.equal(refused.status, 401);
  assert.equal(refused.headers.get("cache-control"), "no-store");
  assert.deepEqual(await refused.json(), { error: "Sign in to save" });
});

test("outbox replay after reload keeps every mark", () => {
  const base = blankField({
    id: "f",
    name: "North",
    rows: 2,
    vinesPerRow: 3,
    vineFt: 5,
    rowFt: 6,
    headlandFt: 0,
    lat: null,
    lon: null,
    elevationFt: null,
    weatherZip: null,
    timezone: "America/Phoenix",
    property: "",
    now: "2026-10-06T00:00:00.000Z",
  });
  const ops: Op[] = [
    { id: "a", fieldId: "f", type: "paint", baseVersion: 0, at: "2026-10-06T01:00:00.000Z", cells: [{ r: 1, v: 1, state: "dead", before: "vacant" }] },
    { id: "b", fieldId: "f", type: "paint", baseVersion: 0, at: "2026-10-06T01:01:00.000Z", cells: [{ r: 1, v: 2, state: "baby", before: "vacant" }] },
  ];
  const first = replay(base, ops);
  const reloaded = replay(structuredClone(base), ops);
  assert.equal(reloaded.failed, null);
  assert.deepEqual(reloaded.doc?.states, first.doc?.states);
  assert.equal(stateAt(reloaded.doc!, 1, 1), "dead");
  assert.equal(stateAt(reloaded.doc!, 1, 2), "baby");
  assert.equal(ops.length, 2);
});

test("undo restores live, dead, young, and empty", () => {
  let doc = blankField({
    id: "f",
    name: "North",
    rows: 1,
    vinesPerRow: 4,
    vineFt: 5,
    rowFt: 6,
    headlandFt: 0,
    lat: null,
    lon: null,
    elevationFt: null,
    weatherZip: null,
    timezone: "America/Phoenix",
    property: "",
    now: "2026-10-06T00:00:00.000Z",
  });
  const classes: CellState[] = ["live", "dead", "baby", "vacant"];
  doc.states = ["dead", "live", "vacant", "baby"];
  classes.forEach((state, index) => {
    const before = stateAt(doc, 1, index + 1);
    const marked = applyOp(doc, {
      id: `m${index}`,
      fieldId: "f",
      type: "paint",
      baseVersion: 0,
      at: "2026-10-06T02:00:00.000Z",
      cells: [{ r: 1, v: index + 1, state, before }],
    });
    assert.equal(marked.ok, true);
    if (!marked.ok) return;
    assert.equal(stateAt(marked.doc, 1, index + 1), state);
    const undone = applyOp(marked.doc, {
      id: `u${index}`,
      fieldId: "f",
      type: "paint",
      baseVersion: 0,
      at: "2026-10-06T02:01:00.000Z",
      cells: [{ r: 1, v: index + 1, state: before, before: state }],
    });
    assert.equal(undone.ok, true);
    if (!undone.ok) return;
    assert.equal(stateAt(undone.doc, 1, index + 1), before);
    doc = undone.doc;
  });
});

test("a newer device keeps the cell", () => {
  const doc = blankField({
    id: "f",
    name: "North",
    rows: 1,
    vinesPerRow: 1,
    vineFt: 5,
    rowFt: 6,
    headlandFt: 0,
    lat: null,
    lon: null,
    elevationFt: null,
    weatherZip: null,
    timezone: "America/Phoenix",
    property: "",
    now: "2026-10-06T00:00:00.000Z",
  });
  doc.states = ["live"];
  const merged = applyPaintNewest(
    doc,
    {
      id: "old",
      fieldId: "f",
      type: "paint",
      baseVersion: 1,
      at: "2026-10-06T01:00:00.000Z",
      cells: [{ r: 1, v: 1, state: "dead", before: "live" }],
    },
    new Map([["1:1", "2026-10-06T03:00:00.000Z"]]),
  );
  assert.deepEqual(merged.skipped, ["1:1"]);
  assert.equal(stateAt(merged.doc, 1, 1), "live");
  const won = applyPaintNewest(
    doc,
    {
      id: "new",
      fieldId: "f",
      type: "paint",
      baseVersion: 1,
      at: "2026-10-06T04:00:00.000Z",
      cells: [{ r: 1, v: 1, state: "dead", before: "live" }],
    },
    new Map([["1:1", "2026-10-06T03:00:00.000Z"]]),
  );
  assert.equal(won.skipped.length, 0);
  assert.equal(stateAt(won.doc, 1, 1), "dead");
});
