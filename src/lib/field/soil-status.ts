import type { BudgetKind, Nutrient } from "./budget.ts";
import { noteDeviceWrite } from "./device-queue.ts";
import { MACRO, MICRO } from "./budget.ts";
import { capMultiplierForClass, classifyPublished, GRAPE_PACK } from "./crop-pack.ts";

/** Sample structure only. Every number below is a placeholder, not a lab cutoff. */
export const SOIL_ELEMENTS = [...MACRO, ...MICRO] as const;

export const METHOD_TIER = { Lab: 5, Meter: 4, Kit: 3, Jar: 2, AI: 1, Theory: 0 } as const;
export type SoilMethod = keyof typeof METHOD_TIER;
export type SoilSide = "soil" | "plant";
export type ReadingStatus = "logged" | "suggested" | "accepted" | "skipped" | "locked";
export type LabStatus = "bagged" | "sent" | "back";

export const CATEGORIES = ["Very Low", "Low", "Medium", "High", "Very High"] as const;
export type Sufficiency = (typeof CATEGORIES)[number];

export const ELEMENT_NAME: Record<Nutrient, string> = {
  N: "Nitrogen",
  P: "Phosphorus",
  K: "Potassium",
  Ca: "Calcium",
  Mg: "Magnesium",
  S: "Sulfur",
  Zn: "Zinc",
  B: "Boron",
  Mn: "Manganese",
  Fe: "Iron",
  Cu: "Copper",
};

type Band = { cat: Sufficiency; from: number; to: number };

export const SOIL_CONFIG = {
  sample: true as const,
  label: "Sample placeholders",
  texture: "Clay loam",
  extraction: "Olsen P",
  crop: "Cabernet",
  /** 0–100 display index only. Not a lab cutoff and not a Cap multiplier. */
  bands: [
    { cat: "Very Low", from: 0, to: 20 },
    { cat: "Low", from: 20, to: 40 },
    { cat: "Medium", from: 40, to: 65 },
    { cat: "High", from: 65, to: 82 },
    { cat: "Very High", from: 82, to: 101 },
  ] as Band[],
  targetCat: "Medium" as Sufficiency,
  excessFromCat: "High" as Sufficiency,
  nitratePpmToIndex: 0.4,
  path: {
    title: "Clay holds water · Cabernet wants drain",
    sub: "Sample mismatch · ranked cheap → costly",
    foot: "Path · sample case only",
    fixes: [
      { name: "Organic matter", cost: "CHEAP" },
      { name: "Cover crops", cost: "CHEAP" },
      { name: "Berms / raised rows", cost: "MID" },
      { name: "Drainage", cost: "COSTLY" },
      { name: "Rootstock · new plantings", cost: "COSTLY" },
    ],
  },
};

/** One sample row. Crop, extraction, and texture pick this table. */
export const SUFFICIENCY_TABLE = [
  {
    sample: true,
    crop: SOIL_CONFIG.crop,
    texture: SOIL_CONFIG.texture,
    method: SOIL_CONFIG.extraction,
    bands: SOIL_CONFIG.bands,
  },
];

export type SoilReading = {
  id: string;
  fieldId: string;
  zoneId: string;
  side: SoilSide;
  element: Nutrient;
  value: number;
  method: SoilMethod;
  date: string;
  status: ReadingStatus;
  test: string;
};

export type TestLog = {
  id: string;
  fieldId: string;
  zoneId: string;
  test: string;
  date: string;
  status: "logged" | "suggested";
  note: string;
};

export type ConditionNote = {
  id: string;
  fieldId: string;
  zoneId: string;
  date: string;
  title: string;
  where: string;
  note: string;
  laborHours: number | null;
  nudge: number;
};

export type LabRecord = {
  fieldId: string;
  zoneId: string;
  status: LabStatus;
  pdfName: string;
  backDate: string;
  /** Lab-report texture. Blank until a report gives one. */
  texture?: string;
  /** Lab-report CEC. Null until a report gives one. */
  cec?: number | null;
  /** Extraction method named on the lab report. */
  extraction?: string;
  /** True only when a lab report confirms sodic soil. */
  sodic?: boolean | null;
};

export const SOIL_TEST_IDS = ["jar", "slake", "infiltration", "fizz", "ecph"] as const;
export type SoilTestId = (typeof SOIL_TEST_IDS)[number];

/** An open staged test on the Home projects board. */
export type ProcedureRun = {
  id: string;
  fieldId: string;
  zoneId: string;
  test: SoilTestId;
  step: number;
  status: "attention" | "waiting";
  startedAt: string;
  waitingSince: string;
  settleUntil?: string;
};

/** A finished staged test, saved on the field or zone soil unit. */
export type SoilTestResult = {
  id: string;
  fieldId: string;
  zoneId: string;
  test: SoilTestId;
  date: string;
  method: string;
  sand?: number;
  silt?: number;
  clay?: number;
  texture?: string;
  score?: number;
  minutes?: number;
  positive?: boolean;
  ec?: number;
  ph?: number;
  /** JAR-PLUS optional readings. Info on the jar row. EC and pH copies also land as their own results. */
  source?: "jar-slurry" | "1:1 cup";
  ratio?: string;
  dispersant?: boolean;
  water?: "distilled" | "rain" | "tap";
  tapEc?: number;
  tdsPpm?: number;
  tdsFactor?: number;
  cloudy?: boolean;
  colorNote?: "normal" | "black + greasy/oily surface" | "white crust" | "gray/mottled";
  smellNote?: "earthy" | "rotten egg" | "none noted";
  /** Suspicion only. Never a lab sodic flag and never a ConditionFacts field. */
  sodicSuspect?: boolean;
};

export type SoilBook = {
  readings: SoilReading[];
  tests: TestLog[];
  notes: ConditionNote[];
  dismissed: string[];
  labs: LabRecord[];
  /** Missing on books saved before staged tests. */
  runs?: ProcedureRun[];
  results?: SoilTestResult[];
};

const KEY = "fv.soil.v1";
const EMPTY: SoilBook = { readings: [], tests: [], notes: [], dismissed: [], labs: [], runs: [], results: [] };

export const HOME_TESTS = [
  { id: "jar", name: "Jar texture", hint: "one step", element: "P" as Nutrient, method: "Kit" as SoilMethod },
  { id: "ec", name: "EC + pH", hint: "Last run", element: null, method: "Meter" as SoilMethod },
  { id: "infiltration", name: "Infiltration", hint: "Ring · minutes to drain", element: null, method: "Kit" as SoilMethod },
  { id: "slake", name: "Slake", hint: "Aggregate stability", element: null, method: "Kit" as SoilMethod },
  { id: "fizz", name: "Fizz", hint: "Carbonates check", element: null, method: "Kit" as SoilMethod },
  { id: "kit", name: "Soil kit", hint: "N-P-K color card", element: "K" as Nutrient, method: "Kit" as SoilMethod },
  { id: "worms", name: "Earthworm count", hint: "Spade square · sample", element: null, method: "Kit" as SoilMethod },
  { id: "color", name: "Soil color photo", hint: "Munsell-ish · camera", element: null, method: "Kit" as SoilMethod },
] as const;

export const PLANT_TESTS = [
  { id: "bloom-petiole", name: "Bloom petiole", hint: "Keyed to bloom", element: "N" as Nutrient, method: "Lab" as SoilMethod },
  { id: "petiole", name: "Petiole or blades", hint: "Tissue", element: "K" as Nutrient, method: "Lab" as SoilMethod },
  { id: "nitrate", name: "Nitrate meter", hint: "Dilution · NO3-N ppm · Sap K ppm", element: "N" as Nutrient, method: "Meter" as SoilMethod },
  { id: "prune", name: "Pruning weight", hint: "Pounds of cane", element: null, method: "Kit" as SoilMethod },
  { id: "vigor", name: "Vigor class", hint: "Class only", element: null, method: "Kit" as SoilMethod },
  { id: "yield", name: "Weighed yield", hint: "Pounds picked", element: null, method: "Kit" as SoilMethod },
] as const;

function dayNumber(iso: string): number {
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  return Math.floor(Date.UTC(y || 1970, (m || 1) - 1, d || 1) / 86400000);
}

export function shiftDay(iso: string, days: number): string {
  const dt = new Date((dayNumber(iso) + days) * 86400000);
  return dt.toISOString().slice(0, 10);
}

export function ageDays(date: string, today: string): number {
  if (!date || !today) return 0;
  return Math.max(0, dayNumber(today) - dayNumber(date));
}

export function ageLabel(date: string, today: string): string {
  if (!date) return "—";
  const days = ageDays(date, today);
  if (days < 14) return `${days} d`;
  if (days < 60) return `${Math.round(days / 7)} wk`;
  const months = Math.max(1, Math.round(days / 30));
  return `${months} mo`;
}

export function bandsFor(): Band[] {
  return SUFFICIENCY_TABLE[0]?.bands ?? SOIL_CONFIG.bands;
}

export function categoryOf(value: number): Sufficiency {
  const bands = bandsFor();
  const found = bands.find((band) => value >= band.from && value < band.to);
  return found?.cat ?? "Very High";
}

export function bandSpan(cat: Sufficiency): { from: number; to: number } {
  const band = bandsFor().find((item) => item.cat === cat) ?? bandsFor()[2];
  return { from: band.from, to: Math.min(100, band.to) };
}

export function midpoint(cat: Sufficiency): number {
  const span = bandSpan(cat);
  return (span.from + Math.min(span.to, cat === "Very High" ? 100 : span.to) - (cat === "Very High" ? 0 : 1)) / 2;
}

export function oneStep(from: Sufficiency, toward: Sufficiency): Sufficiency {
  const i = CATEGORIES.indexOf(from);
  const j = CATEGORIES.indexOf(toward);
  if (i < 0 || j < 0 || i === j) return from;
  return CATEGORIES[i + Math.sign(j - i)] ?? from;
}

export function shortCat(cat: Sufficiency): string {
  if (cat === "Medium") return "Med";
  if (cat === "Very Low") return "V.Low";
  if (cat === "Very High") return "V.High";
  return cat;
}

const TISSUE_FIRST = new Set<Nutrient>(["N", "Zn", "B", "Mn", "Fe", "Cu"]);

function preferredSide(element: Nutrient): SoilSide {
  return TISSUE_FIRST.has(element) ? "plant" : "soil";
}

/** Step window. Undated is not a window. No half-life. */
export function readingFreshness(reading: SoilReading, today: string, book?: SoilBook): "valid" | "stale" | "undated" {
  if (!reading.date) return "undated";
  if (book && amendedAfter(book, reading)) return "stale";
  const age = ageDays(reading.date, today);
  const sameSeason = reading.date.slice(0, 4) === today.slice(0, 4) && reading.date.slice(0, 4).length === 4;
  if (reading.side === "plant") return sameSeason ? "valid" : "stale";
  if (reading.element === "N" && /nitrate/i.test(reading.test)) return sameSeason ? "valid" : "stale";
  if (reading.element === "P" || reading.element === "K") {
    return age <= GRAPE_PACK.valid.soil_pk_ph_cec_yr * 365 ? "valid" : "stale";
  }
  return "valid";
}

function amendedAfter(book: SoilBook, reading: SoilReading): boolean {
  if (reading.element !== "P" && reading.element !== "K" && reading.element !== "N") return false;
  return book.notes.some((note) => (
    inZone(note, reading.fieldId, reading.zoneId)
    && note.date > reading.date
    && /lime|manure|phosphorus|potassium/i.test(note.title)
  ));
}

function inZone(reading: { fieldId: string; zoneId: string }, fieldId: string, zoneId: string): boolean {
  return reading.fieldId === fieldId && (reading.zoneId === zoneId || reading.zoneId === "" || zoneId === "");
}

export type ElementView = {
  element: Nutrient;
  value: number | null;
  shown: number | null;
  roll: number;
  category: Sufficiency | null;
  method: SoilMethod | null;
  age: string;
  rolled: boolean;
  locked: boolean;
  freshness: "valid" | "stale" | "undated" | "none";
};

function rankReading(reading: SoilReading, element: Nutrient, today: string, book: SoilBook): number {
  const fresh = readingFreshness(reading, today, book) === "valid";
  const preferred = reading.side === preferredSide(element);
  if (fresh && preferred) return 3;
  if (fresh && !preferred) return 2;
  if (!fresh && preferred) return 1;
  return 0;
}

function pickReading(rows: SoilReading[], element: Nutrient, today: string, book: SoilBook): SoilReading | null {
  if (!rows.length) return null;
  return rows.slice().sort((a, b) => {
    const group = rankReading(b, element, today, book) - rankReading(a, element, today, book);
    if (group) return group;
    const tier = METHOD_TIER[b.method] - METHOD_TIER[a.method];
    if (tier) return tier;
    if (a.date === b.date) return 0;
    return a.date < b.date ? 1 : -1;
  })[0] ?? null;
}

export function elementView(
  book: SoilBook,
  fieldId: string,
  zoneId: string,
  _side: SoilSide,
  element: Nutrient,
  today: string,
  _kind: BudgetKind,
  _varietalIds?: readonly string[],
): ElementView {
  const lab = book.labs.find((item) => item.fieldId === fieldId && (item.zoneId === zoneId || item.zoneId === ""));
  const pool = book.readings.filter((reading) => (
    inZone(reading, fieldId, zoneId)
    && reading.element === element
    && reading.status !== "suggested"
    && reading.status !== "skipped"
  ));
  const accepted = pool.filter((reading) => reading.status === "accepted");
  const winner = accepted.length ? pickReading(accepted, element, today, book) : pickReading(pool, element, today, book);
  const freshness = winner ? readingFreshness(winner, today, book) : "none";
  const shown = winner ? Math.max(0, Math.min(100, winner.value)) : null;
  const labBack = lab?.status === "back";
  return {
    element,
    value: winner?.value ?? null,
    shown,
    roll: 0,
    category: shown == null ? null : categoryOf(shown),
    method: winner?.method ?? null,
    age: winner?.date ? ageLabel(winner.date, today) : "—",
    rolled: false,
    locked: winner?.method === "Lab" && freshness === "valid" && (winner.side === "plant" || !!labBack),
    freshness,
  };
}

export function capFactor(fieldId: string, kind: BudgetKind, zoneId: string, nutrient: Nutrient, today: string, varietalIds?: readonly string[]): number {
  const book = readBook();
  const side: SoilSide = kind === "foliar" ? "plant" : "soil";
  const view = elementView(book, fieldId, zoneId, side, nutrient, today, kind, varietalIds);
  const tableClass = classifyPublished(GRAPE_PACK, nutrient, view.value);
  return capMultiplierForClass(nutrient, tableClass, GRAPE_PACK);
}

export type Suggestion = {
  reading: SoilReading;
  from: Sufficiency;
  to: Sufficiency;
  element: Nutrient;
};

export function suggestions(book: SoilBook, fieldId: string, zoneId: string, today: string): Suggestion[] {
  const pending = book.readings.filter((reading) => reading.status === "suggested" && inZone(reading, fieldId, zoneId) && reading.side === "soil");
  return pending.flatMap((reading) => {
    const current = elementView(book, fieldId, zoneId, "soil", reading.element, today, "soil");
    const from = current.category ?? categoryOf(reading.value);
    const toward = categoryOf(reading.value);
    const to = oneStep(from, toward);
    if (to === from) return [];
    return [{ reading, from, to, element: reading.element }];
  });
}

export function targetBand(): { from: number; to: number } {
  return bandSpan(SOIL_CONFIG.targetCat);
}

export function excessFrom(): number {
  return bandSpan(SOIL_CONFIG.excessFromCat).from;
}

function uid(): string {
  return typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID() : `soil-${Date.now()}`;
}

export function readBook(): SoilBook {
  if (typeof window === "undefined") return structuredClone(EMPTY);
  try {
    const raw = JSON.parse(window.localStorage.getItem(KEY) || "null") as SoilBook | null;
    if (!raw || !Array.isArray(raw.readings)) return structuredClone(EMPTY);
    return {
      readings: raw.readings,
      tests: Array.isArray(raw.tests) ? raw.tests : [],
      notes: Array.isArray(raw.notes) ? raw.notes : [],
      dismissed: Array.isArray(raw.dismissed) ? raw.dismissed : [],
      labs: Array.isArray(raw.labs) ? raw.labs : [],
      runs: Array.isArray(raw.runs) ? raw.runs : [],
      results: Array.isArray(raw.results) ? raw.results : [],
    };
  } catch {
    return structuredClone(EMPTY);
  }
}

export function writeBook(book: SoilBook) {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(KEY, JSON.stringify(book));
  noteDeviceWrite();
  window.dispatchEvent(new Event("fv-soil"));
}

export function listenSoil(onChange: () => void): () => void {
  if (typeof window === "undefined") return () => undefined;
  window.addEventListener("fv-soil", onChange);
  return () => window.removeEventListener("fv-soil", onChange);
}

function hasField(book: SoilBook, fieldId: string): boolean {
  return book.readings.some((item) => item.fieldId === fieldId) || book.notes.some((item) => item.fieldId === fieldId) || book.labs.some((item) => item.fieldId === fieldId);
}

const TISSUE_ELEMENTS = new Set<Nutrient>(["N", "Zn", "B", "Mn", "Fe"]);

function sampleReadingRows(fieldId: string, today: string): SoilReading[] {
  const labDate = shiftDay(today, -240);
  const kitDate = shiftDay(today, -21);
  const meterDate = shiftDay(today, -5);
  const aiDate = shiftDay(today, -2);
  const tissueDate = shiftDay(today, -12);
  const values: { id: string; element: Nutrient; value: number; method: SoilMethod; date: string; side: SoilSide }[] = [
    { id: "sample-P", element: "P", value: 28, method: "Lab", date: labDate, side: "soil" },
    { id: "sample-K", element: "K", value: 58, method: "Lab", date: labDate, side: "soil" },
    { id: "sample-Ca", element: "Ca", value: 46, method: "Lab", date: labDate, side: "soil" },
    { id: "sample-Mg", element: "Mg", value: 44, method: "Lab", date: labDate, side: "soil" },
    { id: "sample-S", element: "S", value: 32, method: "Kit", date: kitDate, side: "soil" },
    { id: "sample-Cu", element: "Cu", value: 45, method: "Theory", date: "", side: "soil" },
    { id: "sample-tissue-N", element: "N", value: 48, method: "Lab", date: tissueDate, side: "plant" },
    { id: "sample-tissue-Zn", element: "Zn", value: 47, method: "Lab", date: tissueDate, side: "plant" },
    { id: "sample-tissue-B", element: "B", value: 30, method: "Meter", date: meterDate, side: "plant" },
    { id: "sample-tissue-Mn", element: "Mn", value: 43, method: "Kit", date: kitDate, side: "plant" },
    { id: "sample-tissue-Fe", element: "Fe", value: 62, method: "AI", date: aiDate, side: "plant" },
  ];
  return values.map((row) => ({
    id: row.id,
    fieldId,
    zoneId: "",
    side: row.side,
    element: row.element,
    value: row.value,
    method: row.method,
    date: row.date,
    status: row.method === "Lab" ? "locked" as const : "logged" as const,
    test: row.side === "plant" ? "bloom-petiole" : row.method === "Lab" ? "lab" : row.method.toLowerCase(),
  }));
}

/** Seed the sample field once. Numbers are the placeholders in SOIL_CONFIG. */
export function seedSample(fieldId: string, today: string) {
  const book = readBook();
  let dirty = false;
  const have = new Set(book.readings.filter((item) => item.fieldId === fieldId).map((item) => item.id));
  for (const row of sampleReadingRows(fieldId, today)) {
    if (have.has(row.id)) continue;
    if (TISSUE_ELEMENTS.has(row.element) && book.readings.some((item) => item.fieldId === fieldId && item.element === row.element && item.side === "plant" && item.status !== "suggested")) continue;
    book.readings.push(row);
    dirty = true;
  }
  const legacy = book.readings.filter((item) => item.fieldId === fieldId && item.id.startsWith("sample-") && !item.id.startsWith("sample-tissue-") && TISSUE_ELEMENTS.has(item.element) && item.side === "soil");
  if (legacy.length && book.readings.some((item) => item.fieldId === fieldId && item.side === "plant")) {
    book.readings = book.readings.filter((item) => !legacy.includes(item));
    dirty = true;
  }
  const lab = book.labs.find((item) => item.fieldId === fieldId && item.zoneId === "");
  if (!lab) {
    book.labs.push({ fieldId, zoneId: "", status: "back", pdfName: "", backDate: "2026-10-22", texture: SOIL_CONFIG.texture, extraction: SOIL_CONFIG.extraction });
    dirty = true;
  } else if (!lab.texture || !lab.extraction) {
    if (!lab.texture) lab.texture = SOIL_CONFIG.texture;
    if (!lab.extraction) lab.extraction = SOIL_CONFIG.extraction;
    dirty = true;
  }
  if (!book.tests.some((item) => item.fieldId === fieldId)) {
    book.tests.push(
      { id: "sample-ec", fieldId, zoneId: "", test: "ec", date: shiftDay(today, -14), status: "logged", note: "sample" },
      { id: "sample-fizz", fieldId, zoneId: "", test: "fizz", date: shiftDay(today, -20), status: "logged", note: "sample" },
      { id: "sample-jar-log", fieldId, zoneId: "", test: "jar", date: shiftDay(today, -2), status: "suggested", note: "sample" },
    );
    dirty = true;
  }
  if (!book.notes.some((item) => item.fieldId === fieldId)) {
    book.notes.push(
      { id: "sample-compost", fieldId, zoneId: "", date: shiftDay(today, -20), title: "Compost", where: "Whole field · sample · ~2 yd³", note: "Top-dressed mid-rows before rain.", laborHours: 3.5, nudge: 0 },
      { id: "sample-cover", fieldId, zoneId: "", date: shiftDay(today, -59), title: "Cover crop", where: "Crimson clover · Cabernet alleys", note: "Seeded after harvest pass.", laborHours: null, nudge: 0 },
      { id: "sample-gypsum", fieldId, zoneId: "", date: shiftDay(today, -73), title: "Gypsum", where: "Valve 1 · sample · Stock bottle", note: "Broadcast on clay patches.", laborHours: 1.5, nudge: 0 },
    );
    dirty = true;
  }
  const runs = book.runs ?? [];
  const jarDone = (book.results ?? []).some((item) => item.fieldId === fieldId && item.test === "jar");
  const sampleJar = runs.find((run) => run.id === "sample-jar-run" && run.fieldId === fieldId);
  if (!jarDone && !runs.some((run) => run.fieldId === fieldId && run.test === "jar")) {
    book.runs = [...runs, {
      id: "sample-jar-run",
      fieldId,
      zoneId: "",
      test: "jar",
      step: 2,
      status: "attention",
      startedAt: `${today}T08:00:00.000Z`,
      waitingSince: `${today}T08:00:00.000Z`,
    }];
    dirty = true;
  } else if (sampleJar && sampleJar.step === 0 && sampleJar.status === "attention") {
    sampleJar.step = 2;
    dirty = true;
  }
  if (!book.readings.some((item) => item.id === "sample-jar" && item.fieldId === fieldId)) {
    book.readings.push({
      id: "sample-jar",
      fieldId,
      zoneId: "",
      side: "soil",
      element: "P",
      value: 70,
      method: "Kit",
      date: shiftDay(today, -2),
      status: "suggested",
      test: "jar",
    });
    dirty = true;
  }
  if (dirty || !hasField(book, fieldId)) writeBook(book);
}

export function acceptSuggestion(id: string) {
  const book = readBook();
  const reading = book.readings.find((item) => item.id === id);
  if (!reading) return;
  const current = elementView(book, reading.fieldId, reading.zoneId, "soil", reading.element, reading.date, "soil");
  const from = current.category ?? categoryOf(reading.value);
  const to = oneStep(from, categoryOf(reading.value));
  reading.status = "accepted";
  reading.value = midpoint(to);
  const log = book.tests.find((item) => item.fieldId === reading.fieldId && item.test === reading.test && item.status === "suggested");
  if (log) log.status = "logged";
  writeBook(book);
}

export function skipSuggestion(id: string) {
  const book = readBook();
  const reading = book.readings.find((item) => item.id === id);
  if (!reading) return;
  reading.status = "skipped";
  book.tests = book.tests.filter((item) => !(item.test === reading.test && item.fieldId === reading.fieldId && item.status === "suggested"));
  writeBook(book);
}

export function dismissPath(key: string) {
  const book = readBook();
  if (!book.dismissed.includes(key)) book.dismissed.push(key);
  writeBook(book);
}

export function setLabStatus(fieldId: string, zoneId: string, status: LabStatus) {
  const book = readBook();
  const found = book.labs.find((item) => item.fieldId === fieldId && item.zoneId === zoneId);
  if (found) {
    if (found.status === "back") return;
    found.status = status;
  } else {
    book.labs.push({ fieldId, zoneId, status, pdfName: "", backDate: "" });
  }
  writeBook(book);
}

export function attachLabPdf(fieldId: string, zoneId: string, name: string) {
  const book = readBook();
  const found = book.labs.find((item) => item.fieldId === fieldId && item.zoneId === zoneId);
  if (found) found.pdfName = name.slice(0, 120);
  else book.labs.push({ fieldId, zoneId, status: "bagged", pdfName: name.slice(0, 120), backDate: "" });
  writeBook(book);
}

export function addReading(input: Omit<SoilReading, "id" | "status"> & { lockedLab: boolean; note?: string }): void {
  const book = readBook();
  const { lockedLab, note, ...rest } = input;
  const status: ReadingStatus = lockedLab && input.side === "soil" ? "suggested" : "logged";
  book.readings.push({ ...rest, id: uid(), status });
  book.tests.push({ id: uid(), fieldId: input.fieldId, zoneId: input.zoneId, test: input.test, date: input.date, status: status === "suggested" ? "suggested" : "logged", note: (note ?? "").slice(0, 160) });
  writeBook(book);
}

export function addTestLog(input: Omit<TestLog, "id">) {
  const book = readBook();
  book.tests.push({ ...input, id: uid() });
  writeBook(book);
}

export function addNote(note: Omit<ConditionNote, "id">) {
  const book = readBook();
  book.notes.unshift({ ...note, id: uid() });
  writeBook(book);
}

export function patchLab(
  fieldId: string,
  zoneId: string,
  patch: { texture?: string; cec?: number | null; extraction?: string; sodic?: boolean | null },
) {
  const book = readBook();
  const found = book.labs.find((item) => item.fieldId === fieldId && item.zoneId === zoneId);
  if (found) Object.assign(found, patch);
  else book.labs.push({ fieldId, zoneId, status: "bagged", pdfName: "", backDate: "", ...patch });
  writeBook(book);
}

export function labRecord(book: SoilBook, fieldId: string, zoneId: string): LabRecord {
  return book.labs.find((item) => item.fieldId === fieldId && item.zoneId === zoneId)
    ?? book.labs.find((item) => item.fieldId === fieldId && item.zoneId === "")
    ?? { fieldId, zoneId, status: "bagged", pdfName: "", backDate: "" };
}
