// View only. Which Site fit fix a note came from, read from its own text (addFix stores note = fitTag(rank)).
import { fitTag } from "./soil-fit.ts";
import { SOIL_CONFIG, type ConditionNote } from "./soil-status.ts";

export function fitRank(note: Pick<ConditionNote, "note">): number {
  return SOIL_CONFIG.path.fixes.findIndex((_, i) => note.note === fitTag(i + 1)) + 1;
}
