// QF-21: send survives reload / sync-round rebuild when an earlier op fails or is held.
// Before the display-replay change, old replay() hides the later fert.upsert.
// After, replayForDisplay shows it. Every case (a)-(d) asserts.
import { test } from "node:test";
import assert from "node:assert/strict";
import { blankField } from "./doc.ts";
import { applyOp, replay, replayForDisplay } from "./ops.ts";
import { freshVarietal } from "./season.ts";
import { buildApplicationRecords, sendRecordId } from "./season-plan.ts";
import { stampOnto, stampSendRecord } from "./send-record.ts";
import { MAP_COLORS, type FieldDoc, type Op } from "./types.ts";

function step(doc: FieldDoc | null, op: Op): FieldDoc {
  const result = applyOp(doc, op);
  if (!result.ok) throw new Error(`${op.type}: ${result.reason}`);
  result.doc.version = (doc?.version ?? 0) + 1;
  return result.doc;
}

/** No exported 12×20 factory. Built with blankField + the real applyOp path (varietal box, one valve, acres override). */
function qaField(): FieldDoc {
  const seed = blankField({
    id: "qa-otter",
    name: "QA Otter",
    rows: 12,
    vinesPerRow: 20,
    vineFt: 6,
    rowFt: 10,
    headlandFt: 12,
    lat: 38.4,
    lon: -122.82,
    weatherZip: "95472",
    now: "2026-11-25T12:00:00.000Z",
  });
  let doc = step(null, { id: "create", fieldId: seed.id, type: "field.create", doc: seed, baseVersion: 0 });
  const box = [];
  for (let r = 1; r <= 4; r += 1) for (let v = 1; v <= 6; v += 1) box.push({ r, v, before: "" });
  doc = step(doc, {
    id: "var",
    fieldId: doc.id,
    type: "varietal.create",
    baseVersion: doc.version,
    varietal: freshVarietal({ id: "cab", name: "QA Varietal A", color: "#7a1f2b", use: "wine" }),
    cells: box,
  });
  doc = step(doc, {
    id: "valve",
    fieldId: doc.id,
    type: "valve.create",
    baseVersion: doc.version,
    valve: { id: "v1", name: "Valve 1", color: MAP_COLORS[0]!, notes: "", deletedAt: null, settings: [{ emitters: 2, gph: 0.5, from: "2020-01-01" }] },
    cells: box,
  });
  doc.acresOverride = 3.5;
  return doc;
}

function makeFertUpsert(field: FieldDoc): Extract<Op, { type: "fert.upsert" }> {
  const built = buildApplicationRecords({
    eventId: "evt-fert-qa",
    doc: field,
    route: "soil",
    date: "2026-11-25",
    varietalIds: ["cab"],
    lines: [{
      id: "uan",
      productId: "uan-32",
      product: "UAN-32",
      nutrients: { N: 7 },
      containers: 1,
      quantity: 1,
      reiHours: 0,
      phiDays: 0,
    }],
  });
  if (!built.ok) throw new Error(built.reason);
  const entry0 = built.fertilizers[0]!;
  const id = sendRecordId("evt-fert-qa", entry0.bottleId || entry0.id, entry0.varietalId);
  const entry = stampOnto({
    ...entry0,
    id,
    varietalId: entry0.varietalId,
    note: "",
    eventId: "evt-fert-qa",
  }, stampSendRecord({
    time: "12:00",
    method: "Fertigation",
    applicator: "",
    license: "",
    products: [{ epaRegNo: null, reiHours: 0, phiDays: 0 }],
    station: null,
  }));
  return {
    id: `fert-${id}`,
    fieldId: field.id,
    type: "fert.upsert",
    entry,
    baseVersion: field.version,
  };
}

function hasSend(rows: { id: string; eventId?: string }[] | undefined, fertOp: Extract<Op, { type: "fert.upsert" }>): boolean {
  return (rows ?? []).some((row) => row.id === fertOp.entry.id || row.eventId === "evt-fert-qa");
}

test("QF-21 (a) fert.upsert alone is on the rebuilt field", () => {
  const base = qaField();
  const fertOp = makeFertUpsert(base);
  const { doc } = replayForDisplay(base, [fertOp]);
  assert.ok(doc);
  assert.ok(hasSend(doc.fertilizers, fertOp));
});

test("QF-21 (b) earlier failing op does not hide later send on display rebuild (held and not-held)", () => {
  const base = qaField();
  const fertOp = makeFertUpsert(base);
  const badPatch: Op = {
    id: "patch-missing",
    fieldId: base.id,
    type: "varietal.patch",
    baseVersion: base.version,
    held: false,
    varietal: { ...base.varietals[0]!, id: "varietal-that-does-not-exist", name: "Gone" },
  };
  const old = replay(base, [badPatch, fertOp]);
  assert.equal(old.failed?.op.id, "patch-missing");
  assert.ok(old.doc);
  assert.equal(hasSend(old.doc.fertilizers, fertOp), false);

  const shown = replayForDisplay(base, [badPatch, fertOp]);
  assert.ok(shown.doc);
  assert.ok(hasSend(shown.doc.fertilizers, fertOp));
  assert.equal(shown.failed[0]?.op.id, "patch-missing");

  const heldPatch: Op = { ...badPatch, held: true };
  const shownHeld = replayForDisplay(base, [heldPatch, fertOp]);
  assert.ok(shownHeld.doc);
  assert.ok(hasSend(shownHeld.doc.fertilizers, fertOp));

  const capped = structuredClone(base);
  capped.rows = 120;
  const badExpand: Op = {
    id: "expand-old",
    fieldId: base.id,
    type: "field.expand",
    baseVersion: base.version,
    top: 0,
    bottom: 1,
    start: 0,
    end: 0,
    held: false,
  };
  const shownExpand = replayForDisplay(capped, [badExpand, fertOp]);
  assert.equal(shownExpand.failed[0]?.op.id, "expand-old");
  assert.ok(shownExpand.doc);
  assert.ok(hasSend(shownExpand.doc.fertilizers, fertOp));
});

test("QF-21 (c) droppedSends matching id or eventId hides the row (ok:true, row omitted)", () => {
  const base = qaField();
  const fertOp = makeFertUpsert(base);
  base.droppedSends = [{ id: fertOp.entry.id }, { id: fertOp.entry.eventId ?? "evt-fert-qa" }];
  const result = applyOp(base, fertOp);
  console.log("QF-21 (c) droppedSends result:", result.ok, result.ok ? result.doc.fertilizers.map((row) => row.id) : result.reason);
  assert.equal(result.ok, true);
  if (result.ok) assert.equal(result.doc.fertilizers.length, 0);
});

test("QF-21 (d) applyOp accepts the exact Apply entry", () => {
  const base = qaField();
  const fertOp = makeFertUpsert(base);
  const result = applyOp(base, fertOp);
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.ok(hasSend(result.doc.fertilizers, fertOp));
});
