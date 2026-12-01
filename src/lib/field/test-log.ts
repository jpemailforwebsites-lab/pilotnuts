import { capMultiplierForClass, classifyPublished, type CropPack } from "./crop-pack.ts";
import { elementView, type SoilBook, type SoilReading } from "./soil-status.ts";
import type { FieldDoc, SoilEntry } from "./types.ts";
import { isDateOnly } from "./units.ts";

/** LOG-TRACE-2. One field log per reading that feeds the Cap. Id is "test-" + reading id. */
export function testLogId(readingId: string): string {
  return `test-${readingId}`.slice(0, 80);
}

/** Same steps as capFactor, on a given book and crop pack. */
function capWith(book: SoilBook, pack: CropPack, reading: SoilReading, today: string): number {
  const kind = reading.side === "plant" ? "foliar" : "soil";
  const view = elementView(book, reading.fieldId, reading.zoneId, reading.side, reading.element, today, kind);
  return capMultiplierForClass(reading.element, classifyPublished(pack, reading.element, view.value), pack);
}

function feedsCap(reading: SoilReading): boolean {
  return !!reading.element && reading.status !== "suggested" && reading.status !== "skipped";
}

function round(n: number): number {
  return Math.round(n * 100) / 100;
}

/**
 * Readings on this field with no matching "test-<id>" row, or whose value changed since it was logged.
 * LOG-TRACE-4: only when the reading changes the Cap (capBefore != capAfter). A row already written is never
 * deleted or rewritten to "no change"; if a rerun no longer moves the Cap, the old row stays as history.
 */
export function testLogEntries(doc: FieldDoc, book: SoilBook, today: string, pack: CropPack): SoilEntry[] {
  const have = new Map(doc.soils.map((entry) => [entry.id, entry]));
  const live = new Set(doc.varietals.filter((item) => !item.deletedAt).map((item) => item.id));
  const out: SoilEntry[] = [];
  for (const reading of book.readings) {
    if (reading.fieldId !== doc.id || !feedsCap(reading)) continue;
    const id = testLogId(reading.id);
    const prev = have.get(id);
    if (prev && prev.value === reading.value) continue;
    const without: SoilBook = { ...book, readings: book.readings.filter((item) => item.id !== reading.id) };
    const capBefore = round(capWith(without, pack, reading, today));
    const capAfter = round(capWith(book, pack, reading, today));
    if (capBefore === capAfter) continue;
    out.push({
      id,
      date: isDateOnly(reading.date) ? reading.date : today,
      kind: reading.side === "plant" ? "petiole" : "soil",
      varietalId: live.has(reading.zoneId) ? reading.zoneId : "",
      lab: "",
      note: `cap x${capBefore} to x${capAfter}`,
      testId: reading.id,
      test: reading.test,
      method: reading.method,
      element: reading.element,
      value: reading.value,
      route: reading.side === "plant" ? "foliar" : "soil",
      capBefore,
      capAfter,
    });
  }
  return out;
}
