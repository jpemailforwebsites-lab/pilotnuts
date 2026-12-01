import { NUTRIENT_KEYS, type NutrientKey } from "../field/types";
import { noteDeviceWrite } from "../field/device-queue";
import { addReading, attachLabPdf, readBook, type SoilReading } from "../field/soil-status";

export type TestSource = "Home" | "Lab" | "AI" | "Tissue";

export interface LabTestValue {
  element: string;
  amount: number;
  unit: string;
}

export interface LabTest {
  id: string;
  blockId: string;
  source: TestSource;
  kind: "soil" | "tissue";
  date: string;
  values: LabTestValue[];
  fileName?: string;
  labName?: string;
}

const KEY = "fieldview.soil.labtests.v1";

export function toLabTest(
  blockId: string,
  kind: "soil" | "tissue",
  date: string,
  values: LabTestValue[],
  fileName: string,
  labName: string,
): LabTest {
  return {
    id: crypto.randomUUID(),
    blockId,
    source: "Lab",
    kind,
    date,
    values,
    fileName,
    labName,
  };
}

export function testsForBlock(tests: LabTest[], blockId: string): LabTest[] {
  return tests.filter((t) => t.blockId === blockId).sort((a, b) => a.date.localeCompare(b.date));
}

export function seriesForElement(tests: LabTest[], element: string): { date: string; amount: number; source: TestSource }[] {
  const out: { date: string; amount: number; source: TestSource }[] = [];
  for (const t of tests) {
    const v = t.values.find((x) => x.element === element);
    if (v && Number.isFinite(v.amount)) {
      out.push({ date: t.date, amount: v.amount, source: t.source });
    }
  }
  return out;
}

/** ppm and mg/kg are the same number. Anything else is not passed into the cap. */
export function sameNumberFeedsBudget(unit: string): boolean {
  const u = unit.trim().toLowerCase();
  return u === "ppm" || u === "mg/kg";
}

export function readLabTests(): LabTest[] {
  if (typeof localStorage === "undefined") return [];
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || "[]") as LabTest[];
    return Array.isArray(raw) ? raw : [];
  } catch {
    return [];
  }
}

export function appendLabTest(test: LabTest): void {
  if (typeof localStorage === "undefined") return;
  const next = [...readLabTests(), test];
  localStorage.setItem(KEY, JSON.stringify(next));
  noteDeviceWrite();
  window.dispatchEvent(new Event("fv-lab-tests"));
}

function sourceOf(reading: SoilReading): TestSource {
  if (reading.side === "plant") return "Tissue";
  if (reading.method === "Lab") return "Lab";
  if (reading.method === "AI") return "AI";
  return "Home";
}

/** Imported lab tests plus older readings. Import rows are not copied twice. Unit stays blank when the reading never had one. */
export function testsForChart(blockId: string): LabTest[] {
  const imported = readLabTests().filter((t) => t.blockId === blockId);
  const fromReadings: LabTest[] = [];
  for (const reading of readBook().readings) {
    if (reading.fieldId !== blockId) continue;
    if (reading.test === "lab-import") continue;
    if (reading.status === "suggested" || reading.status === "skipped") continue;
    if (reading.method === "Theory") continue;
    if (!reading.date) continue;
    fromReadings.push({
      id: reading.id,
      blockId,
      source: sourceOf(reading),
      kind: reading.side === "plant" ? "tissue" : "soil",
      date: reading.date,
      values: [{ element: reading.element, amount: reading.value, unit: "" }],
    });
  }
  return testsForBlock([...fromReadings, ...imported], blockId);
}

/**
 * Saves the lab test, then hands ppm / mg/kg numbers to addReading unchanged.
 * Other units stay on the test. Mo is not a budget element, so it stays on the test too.
 */
export function landLabTest(test: LabTest): { scored: string[]; held: string[] } {
  appendLabTest(test);
  const scored: string[] = [];
  const held: string[] = [];
  for (const value of test.values) {
    const element = value.element as NutrientKey;
    if (!(NUTRIENT_KEYS as readonly string[]).includes(element) || !sameNumberFeedsBudget(value.unit)) {
      held.push(value.element);
      continue;
    }
    addReading({
      fieldId: test.blockId,
      zoneId: "",
      side: test.kind === "tissue" ? "plant" : "soil",
      element,
      value: value.amount,
      method: "Lab",
      date: test.date,
      test: "lab-import",
      lockedLab: false,
      note: value.unit,
    });
    scored.push(value.element);
  }
  if (test.fileName) attachLabPdf(test.blockId, "", test.fileName);
  return { scored, held };
}
