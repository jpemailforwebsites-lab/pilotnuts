import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { activeFields, activeVarietals } from "./doc.ts";
import type { FieldDoc } from "./types.ts";

describe("QF-5 active selectors", () => {
  it("activeVarietals returns a varietal made on the map (name + color)", () => {
    const doc = {
      varietals: [
        { id: "qa-v1", name: "QA Varietal 1", color: "#ff69b4", deletedAt: null },
        { id: "gone", name: "Deleted", color: "#000", deletedAt: "2026-11-25T00:00:00Z" },
      ],
    } as unknown as FieldDoc;
    const list = activeVarietals(doc);
    assert.equal(list.length, 1);
    assert.equal(list[0]!.id, "qa-v1");
    assert.equal(list[0]!.name, "QA Varietal 1");
    assert.equal(list[0]!.color, "#ff69b4");
  });

  it("activeFields excludes deleted/trashed fields and includes them again after restore", () => {
    const live = { id: "live", name: "Live", deletedAt: null, purgedAt: null } as unknown as FieldDoc;
    const trashed = { id: "trash", name: "QA deleted", deletedAt: "2026-11-25T00:00:00Z", purgedAt: null } as unknown as FieldDoc;
    const purged = { id: "purged", name: "Purged", deletedAt: "2026-11-25T00:00:00Z", purgedAt: "2026-11-25T01:00:00Z" } as unknown as FieldDoc;
    const fields = [live, trashed, purged];

    assert.deepEqual(activeFields(fields).map((f) => f.id), ["live"]);

    // restore (same as Changes restore: clear deletedAt)
    (trashed as { deletedAt: string | null }).deletedAt = null;
    assert.deepEqual(activeFields(fields).map((f) => f.id), ["live", "trash"]);
  });
});
