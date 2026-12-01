import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { blankField } from "./doc.ts";
import { applyOp } from "./ops.ts";
import { mergeFieldLogs, sendOpsMissingOnServer } from "./send-union.ts";
import { sameStockBody, unionById } from "../stock/merge.ts";
import type { FertilizerEntry, FieldDoc } from "./types.ts";

function read(path: string): string {
  return readFileSync(new URL(path, import.meta.url), "utf8");
}

function field(): FieldDoc {
  return blankField({
    id: "f",
    name: "Block",
    rows: 1,
    vinesPerRow: 1,
    vineFt: 6,
    rowFt: 10,
    headlandFt: 0,
    lat: 33.4,
    lon: -112,
    elevationFt: 1000,
    weatherZip: "85001",
    now: "2026-11-13T12:00:00.000Z",
  });
}

function fert(id: string, containers: number): FertilizerEntry {
  return {
    id,
    date: "2026-11-13",
    product: "R6 Urea",
    lbNPerAcre: 1,
    varietalId: "",
    note: `Broadcast · ${containers} lb total`,
    containers,
    eventId: `evt-${id}`,
  };
}

test("two 1 lb sends stay two rows and are not summed", () => {
  const local = field();
  const remote = field();
  local.fertilizers = [fert("send-a", 1)];
  remote.fertilizers = [fert("send-b", 1)];
  const merged = mergeFieldLogs(local, remote, "remote");
  assert.equal(merged.fertilizers.length, 2);
  assert.deepEqual(merged.fertilizers.map((row) => row.id).sort(), ["send-a", "send-b"]);
  assert.deepEqual(merged.fertilizers.map((row) => row.containers).sort(), [1, 1]);
  const other = mergeFieldLogs(remote, local, "remote");
  assert.deepEqual(other.fertilizers.map((row) => row.id).sort(), ["send-a", "send-b"]);
  assert.equal(other.fertilizers.reduce((sum, row) => sum + (row.containers ?? 0), 0), 2);
});

test("the same send id is kept once and not added together", () => {
  const local = field();
  const remote = field();
  local.fertilizers = [fert("send-a", 1)];
  remote.fertilizers = [fert("send-a", 2)];
  const merged = mergeFieldLogs(local, remote, "remote");
  assert.equal(merged.fertilizers.length, 1);
  assert.equal(merged.fertilizers[0]?.containers, 2);
  const replaced = applyOp(local, { id: "replace", fieldId: "f", type: "field.replace", baseVersion: 0, doc: { ...remote, fertilizers: [fert("send-b", 1)] } });
  assert.equal(replaced.ok, true);
  if (!replaced.ok) return;
  assert.deepEqual(replaced.doc.fertilizers.map((row) => row.id).sort(), ["send-a", "send-b"]);
  assert.equal(replaced.doc.fertilizers.find((row) => row.id === "send-a")?.containers, 1);
  assert.equal(replaced.doc.fertilizers.find((row) => row.id === "send-b")?.containers, 1);
});

test("missing sends are queued once and dropped or stored ids are skipped", () => {
  const local = field();
  const remote = field();
  local.fertilizers = [fert("send-a", 1), fert("send-b", 1), fert("send-c", 1)];
  local.droppedSends = [{ id: "send-c" }];
  remote.fertilizers = [fert("send-b", 1)];
  const ops = sendOpsMissingOnServer(local, remote);
  assert.equal(ops.length, 1);
  assert.equal(ops[0]?.id, "sync-fert-send-a");
  assert.equal(ops[0]?.type, "fert.upsert");
  assert.deepEqual(sendOpsMissingOnServer(local, remote).map((op) => op.id), ["sync-fert-send-a"]);
  remote.fertilizers = [fert("send-a", 1), fert("send-b", 1)];
  assert.equal(sendOpsMissingOnServer(local, remote).length, 0);
});

test("a stock bottle that only differs by updatedAt is not a conflict", () => {
  const older = { id: "r6", name: "R6 Urea", form: "dry", onHand: 10, unit: "lb", notes: "Route: soil", updatedAt: "2026-11-13T20:03:51.777Z" };
  const newer = { ...older, updatedAt: "2026-11-13T20:03:52.000Z" };
  assert.equal(sameStockBody(older, newer), true);
  const merged = unionById([older], [newer]);
  assert.equal(merged.conflicts.length, 0);
  assert.equal(merged.rows.length, 1);
  assert.equal(merged.rows[0]?.updatedAt, newer.updatedAt);
  const clash = unionById([older], [{ ...older, notes: "Route: foliar" }]);
  assert.equal(clash.conflicts.length, 1);
});

test("round 7 screens stop dumping json and title the empty states", () => {
  const conflict = read("../../components/sync/ConflictMerge.tsx");
  assert.equal(conflict.includes("JSON.stringify"), false);
  assert.match(conflict, /Stock conflict/);
  assert.doesNotMatch(conflict, /Conflict · \{collection\}/);

  const plan = read("../../components/field/plan-screen.tsx");
  const planEmpty = plan.slice(plan.indexOf("if (!doc || !summary)"), plan.indexOf("const scopeName"));
  assert.match(planEmpty, /SetupFieldCard/);
  assert.doesNotMatch(planEmpty, /TipsButton/);
  const setup = read("../../components/field/setup-field-card.tsx");
  assert.match(setup, /sp-head/);
  assert.match(setup, /No field yet/);

  const apply = read("../../components/apply/ApplyComposer.tsx");
  const applyEmpty = apply.slice(apply.lastIndexOf("if (!doc)"));
  assert.match(applyEmpty, /SetupFieldCard/);
  assert.match(applyEmpty, /ap-head/);

  const css = read("../../season-ui.css");
  assert.match(css, /\.nf-empty-wrap \{ padding-top: calc\(60px \+ env\(safe-area-inset-top, 0px\)\); \}/);

  const server = read("./server.ts");
  const skip = server.slice(server.indexOf('op.type === "field.replace" && doc && op.baseVersion === 0'));
  assert.match(skip, /unionSends/);
});
