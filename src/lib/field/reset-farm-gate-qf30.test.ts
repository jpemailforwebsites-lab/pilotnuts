import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { canResetFarm, resetCandidates, type ResetField } from "./reset-farm.ts";

describe("QF-30 reset farm gate", () => {
  it("owner is shown", () => {
    assert.equal(canResetFarm({ owner: true, admin: true }), true);
  });

  it("admin who is not the owner is shown", () => {
    assert.equal(canResetFarm({ owner: false, admin: true }), true);
  });

  it("editor is hidden", () => {
    assert.equal(canResetFarm({ owner: false, admin: false }), false);
  });

  it("viewer is hidden", () => {
    assert.equal(canResetFarm({ owner: false, admin: false }), false);
  });

  it("signed out is hidden", () => {
    assert.equal(canResetFarm(null), false);
    assert.equal(canResetFarm(undefined), false);
    assert.equal(canResetFarm({}), false);
  });

  it("with no real fields the candidates are empty (block renders nothing)", () => {
    const sample: ResetField = { id: "s", version: 1, name: "Sample block", property: "Sample data" };
    const deleted: ResetField = { id: "d", version: 1, deletedAt: "2026-01-01" };
    const purged: ResetField = { id: "p", version: 1, purgedAt: "2026-01-01" };
    assert.deepEqual(resetCandidates([sample, deleted, purged]), []);
    assert.deepEqual(resetCandidates([]), []);
  });
});
