// View only. No thresholds, no math. Fixes come from SOIL_CONFIG.path.
import { SOIL_CONFIG, addNote, readBook, writeBook, type ConditionNote } from "./soil-status.ts";

export const FIT_SPREAD = new Set(["Organic matter", "Cover crops"]);

export const fitTag = (rank: number) => `Site fit · fix ${rank}`;

export const fitDismissKey = (fieldId: string, zoneId: string) => `sitefit:${fieldId}:${zoneId}`;

export function condItems(notes: ConditionNote[]) {
  return notes.filter((n) => !n.id.startsWith("sample-"));
}

export function fitRows(notes: ConditionNote[]) {
  return SOIL_CONFIG.path.fixes.map((fix, i) => {
    const noteId = condItems(notes).find((n) => n.note === fitTag(i + 1))?.id ?? null;
    return {
      rank: i + 1,
      name: fix.name,
      cost: fix.cost,
      spread: FIT_SPREAD.has(fix.name),
      noteId,
      added: noteId != null,
    };
  });
}

export function addFix(input: { fieldId: string; zoneId: string; today: string; zoneName: string; rank: number; name: string }) {
  addNote({
    fieldId: input.fieldId,
    zoneId: input.zoneId,
    date: input.today,
    title: input.name,
    where: input.zoneName,
    note: fitTag(input.rank),
    laborHours: null,
    nudge: 0,
  });
}

export function removeFix(noteId: string) {
  const b = readBook();
  b.notes = b.notes.filter((n) => n.id !== noteId);
  writeBook(b);
}
