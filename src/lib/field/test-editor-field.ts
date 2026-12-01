import { buildDemoFields, FIELD_N_ID } from "./demo.ts";
import { tallyField } from "./math.ts";
import type { FieldDoc } from "./types.ts";

export const TEST_EDITOR_EMAIL = "test@fieldview.test";
export const TEST_EDITOR_NAME = "Test Editor";
export const TEST_EDITOR_FIELD_ID = "field-n-test-editor";

/** Field N copied off the sample, not the shared sample itself. */
export function testEditorField(today: string): FieldDoc {
  const source = buildDemoFields(today).find((field) => field.id === FIELD_N_ID);
  if (!source) throw new Error("Field N sample is missing");
  const tally = tallyField(source);
  if (tally.live !== 1033 || tally.dead !== 437 || tally.baby !== 192 || tally.vacant !== 1093) {
    throw new Error("Field N census is not the repaired book");
  }
  return {
    ...structuredClone(source),
    id: TEST_EDITOR_FIELD_ID,
    name: "Field N",
    version: 1,
    deletedAt: null,
  };
}
