import { weekBounds } from "./agenda.ts";
import { mapBudgetGroups } from "./budget.ts";
import type { Nutrient } from "./budget.ts";
import { runConditioning, type ConditionFacts, type ConditionResult } from "./conditioning.ts";
import { classifyPublished, grapePack, type CropPack } from "./crop-pack.ts";
import { SOIL_ELEMENTS } from "./soil-status.ts";
import { stagesText } from "./budget-stage.ts";
import { activeVarietals } from "./doc.ts";
import { planAcres } from "./math.ts";
import { sendsFor } from "./sends.ts";
import {
  elementView,
  METHOD_TIER,
  readBook,
  writeBook,
  type ProcedureRun,
  type SoilBook,
  type SoilTestId,
  type SoilTestResult,
  type TestLog,
} from "./soil-status.ts";
import type { StockBottle } from "./stock.ts";
import type { FieldDoc } from "./types.ts";
import { runGallons, vinesOnValveAndVarietal } from "./water.ts";

/**
 * Procedure limits only. Agronomy lives on the grape crop pack, not in these timers.
 * Soil writes a sufficiency class onto the budget (see capFactor). It does not invent a rate.
 */
export const SOIL_RULES = {
  sample: true as const,
  label: "Procedure timers only",
  maxBroadcast: 2,
  jarSettleMin: 1,
  slakeWaitMin: 1,
  slakeScoreMax: 5,
  layerSumMin: 95,
  layerSumMax: 105,
} as const;

export const AMENDMENT_IDS = ["lime", "gypsum", "compost", "mulch", "sulfur", "cover", "manure", "biochar"] as const;
export type AmendmentId = (typeof AMENDMENT_IDS)[number];

export type ProcedureStep =
  | { id: string; label: string; kind: "mark" }
  | { id: string; label: string; kind: "timer"; minutes: number }
  | { id: string; label: string; kind: "layers" | "score" | "minutes" | "fizz" | "meters" };

export type ProcedureSpec = {
  id: SoilTestId;
  name: string;
  method: string;
  steps: ProcedureStep[];
};

export const SOIL_PROCEDURES: ProcedureSpec[] = [
  {
    id: "jar",
    name: "Jar",
    method: "Jar",
    steps: [
      { id: "shake", label: "Shake", kind: "mark" },
      { id: "settle", label: "Settle", kind: "timer", minutes: SOIL_RULES.jarSettleMin },
      { id: "layers", label: "Read the layers", kind: "layers" },
    ],
  },
  {
    id: "slake",
    name: "Slake",
    method: "Kit",
    steps: [
      { id: "soak", label: "Soak", kind: "mark" },
      { id: "wait", label: "Wait", kind: "timer", minutes: SOIL_RULES.slakeWaitMin },
      { id: "score", label: "Score the crumb", kind: "score" },
    ],
  },
  {
    id: "infiltration",
    name: "Infiltration",
    method: "Kit",
    steps: [
      { id: "ring", label: "Set the ring", kind: "mark" },
      { id: "drain", label: "Time the drain", kind: "minutes" },
    ],
  },
  {
    id: "fizz",
    name: "Fizz",
    method: "Kit",
    steps: [
      { id: "acid", label: "Add acid", kind: "mark" },
      { id: "read", label: "Read fizz", kind: "fizz" },
    ],
  },
  {
    id: "ecph",
    name: "EC + pH",
    method: "Meter",
    steps: [
      { id: "mix", label: "Mix the sample", kind: "mark" },
      { id: "read", label: "Read the meters", kind: "meters" },
    ],
  },
];

export function procedureSpec(id: SoilTestId): ProcedureSpec {
  return SOIL_PROCEDURES.find((item) => item.id === id) ?? SOIL_PROCEDURES[0];
}

export type TextureFact = { name: string; source: "jar" | "lab"; date: string };

export type SoilFacts = {
  zoneId: string;
  zoneName: string;
  acres: number;
  crop: string;
  rootstock: string;
  zip: string;
  stage: string;
  yieldTons: number;
  valveGallons: number;
  laborHours: number;
  /** Apply sends for roll-forward. Nutrient, amount, date. Never a product. */
  sends: { nutrient: Nutrient; amount: number; date: string }[];
  /** Stock guaranteed analysis only. Names stay out. */
  analyses: { nutrient: Nutrient; percent: number }[];
  texture: TextureFact | null;
  cec: number | null;
  extraction: string;
  sodic: boolean | null;
  fizzPositive: boolean | null;
  ph: number | null;
  ec: number | null;
  slake: number | null;
  infiltrationMin: number | null;
  lowNutrients: Nutrient[];
  sar: number | null;
  esp: number | null;
  om: number | null;
  calcareous: boolean | null;
};

export type BroadcastPick = {
  id: AmendmentId;
  name: string;
  rate: string;
  because: string;
};

export type ConditionPlan = ConditionResult;

type TriggerInput = ConditionFacts & { zip?: string };

function uid(): string {
  return typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID() : `soil-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function addMinutes(iso: string, minutes: number): string {
  const at = Date.parse(iso);
  const base = Number.isFinite(at) ? at : Date.now();
  return new Date(base + minutes * 60000).toISOString();
}

function runsOf(book: SoilBook): ProcedureRun[] {
  return book.runs ?? [];
}

function resultsOf(book: SoilBook): SoilTestResult[] {
  return book.results ?? [];
}

function latestResult(book: SoilBook, fieldId: string, zoneId: string, test: SoilTestId): SoilTestResult | null {
  const rows = resultsOf(book).filter((item) => item.fieldId === fieldId && item.zoneId === zoneId && item.test === test);
  rows.sort((a, b) => (a.date < b.date ? 1 : -1));
  return rows[0] ?? null;
}

/** Higher method tier, then newest date. Callers pass the methods that may feed the engine. */
function pickResult(book: SoilBook, fieldId: string, zoneId: string, test: SoilTestId, allowedMethods: readonly string[]): SoilTestResult | null {
  const rows = resultsOf(book).filter((item) => item.fieldId === fieldId && item.zoneId === zoneId && item.test === test && allowedMethods.includes(item.method));
  if (rows.length === 0) return null;
  rows.sort((a, b) => {
    const tier = (METHOD_TIER[b.method as keyof typeof METHOD_TIER] ?? 0) - (METHOD_TIER[a.method as keyof typeof METHOD_TIER] ?? 0);
    if (tier) return tier;
    return a.date < b.date ? 1 : -1;
  });
  return rows[0] ?? null;
}

/**
 * JAR-FIX-C. USDA soil texture triangle, 12 classes, boundaries from the NRCS soil texture calculator
 * (https://www.nrcs.usda.gov/resources/education-and-teaching-materials/soil-texture-calculator).
 * Layers are scaled to a 100% total first (the jar allows a 95-105 sum).
 */
export function textureFromLayers(sand: number, silt: number, clay: number): string {
  const total = sand + silt + clay;
  const scale = total > 0 ? 100 / total : 1;
  const sa = sand * scale;
  const si = silt * scale;
  const cl = clay * scale;
  if (si + 1.5 * cl < 15) return "Sand";
  if (si + 2 * cl < 30) return "Loamy sand";
  if ((cl >= 7 && cl < 20 && sa > 52) || (cl < 7 && si < 50)) return "Sandy loam";
  if (cl >= 7 && cl < 27 && si >= 28 && si < 50 && sa <= 52) return "Loam";
  if (si >= 80 && cl < 12) return "Silt";
  if (si >= 50 && cl < 27) return "Silt loam";
  if (cl >= 20 && cl < 35 && si < 28 && sa > 45) return "Sandy clay loam";
  if (cl >= 27 && cl < 40 && sa > 20 && sa <= 45) return "Clay loam";
  if (cl >= 27 && cl < 40 && sa <= 20) return "Silty clay loam";
  if (cl >= 35 && sa > 45) return "Sandy clay";
  if (cl >= 40 && si >= 40) return "Silty clay";
  return "Clay";
}

/** JAR-FIX-A. Whole field ("") reads the newest jar in any zone. A zone reads its own jar, then a Whole field jar. */
function scopeJar(book: SoilBook, fieldId: string, zoneId: string): SoilTestResult | null {
  const rows = resultsOf(book).filter((item) => item.fieldId === fieldId && item.test === "jar" && item.texture);
  rows.sort((a, b) => (a.date < b.date ? 1 : -1));
  if (zoneId === "") return rows[0] ?? null;
  return rows.find((item) => item.zoneId === zoneId) ?? rows.find((item) => item.zoneId === "") ?? null;
}

function unitTexture(book: SoilBook, fieldId: string, zoneId: string): TextureFact | null {
  const jar = scopeJar(book, fieldId, zoneId);
  const lab = book.labs.find((item) => item.fieldId === fieldId && item.zoneId === zoneId);
  const jarFact = jar?.texture ? { name: jar.texture, source: "jar" as const, date: jar.date } : null;
  const labName = lab?.texture?.trim() ?? "";
  const labFact = labName ? { name: labName, source: "lab" as const, date: (lab?.backDate || "").slice(0, 10) } : null;
  // JAR-FIX-A. The seeded sample lab (no PDF, back 2026-10-22) never beats a real jar.
  const seededLab = !!lab && !lab.pdfName && lab.backDate === "2026-10-22";
  if (jarFact && labFact) return seededLab || jarFact.date >= labFact.date ? jarFact : labFact;
  return jarFact ?? labFact;
}

/** NRCS EC1:1 nonsaline tops. Silt and sandy clay loam sit in the silt-loam-to-clay-loam group. */
function saltTop(name: string): number {
  const key = name.trim().toLowerCase();
  if (key === "sand" || key === "loamy sand") return 1.1;
  if (key === "sandy loam" || key === "loam") return 1.2;
  if (key === "silt" || key === "silt loam" || key === "clay loam" || key === "sandy clay loam") return 1.3;
  if (key === "silty clay loam" || key === "sandy clay" || key === "silty clay" || key === "clay") return 1.4;
  return 0.98;
}

/** JAR-PLUS display flags. Reads the jar row only. Never writes ConditionFacts. */
export function jarFlags(book: SoilBook, fieldId: string, zoneId: string): { saltCheck: boolean; sodicSuspect: boolean; messages: string[] } {
  const jar = scopeJar(book, fieldId, zoneId);
  if (!jar) return { saltCheck: false, sodicSuspect: false, messages: [] };
  const messages: string[] = [];
  let saltCheck = false;
  if (jar.source === "1:1 cup" && typeof jar.ec === "number") {
    if (jar.ec > saltTop(jar.texture || "") || jar.ec > 2) {
      saltCheck = true;
      messages.push("Salt check: send a saturated-paste test");
    }
  } else if (jar.source === "jar-slurry" && typeof jar.ec === "number") {
    saltCheck = true;
    messages.push("Salt check: send a saturated-paste test");
  }
  const sodic = jar.sodicSuspect === true
    || (jar.cloudy === true && jar.dispersant === false)
    || (typeof jar.ph === "number" && jar.ph > 8.5)
    || jar.colorNote === "black + greasy/oily surface";
  if (sodic) messages.push("Possible sodium problem. Send a lab sample for SAR/ESP.");
  if (jar.colorNote === "white crust") messages.push("White crust is a saline sign.");
  if (jar.colorNote === "gray/mottled" || jar.smellNote === "rotten egg") messages.push("Gray color or rotten-egg smell: waterlogged soil.");
  return { saltCheck, sodicSuspect: sodic, messages };
}

function cropOf(doc: FieldDoc, zoneId: string): { crop: string; rootstock: string; zoneName: string } {
  const varietals = activeVarietals(doc).filter((item) => item.name.trim());
  if (zoneId) {
    const one = varietals.find((item) => item.id === zoneId);
    return { crop: one?.name.trim() ?? "", rootstock: one?.rootstock.trim() ?? "", zoneName: one?.name.trim() || "Zone" };
  }
  return {
    crop: varietals.map((item) => item.name.trim()).join(", "),
    rootstock: varietals.map((item) => item.rootstock.trim()).filter(Boolean).join(", "),
    zoneName: "Whole field",
  };
}

/** The only read door for a soil unit. Map drawing is not an input. */
export function soilFacts(doc: FieldDoc, book: SoilBook, zoneId: string, today: string, bottles: readonly StockBottle[]): SoilFacts {
  const crop = cropOf(doc, zoneId);
  const groups = mapBudgetGroups(doc);
  const acres = zoneId
    ? groups.find((group) => group.id === `varietal:${zoneId}`)?.acres ?? 0
    : planAcres(doc);
  const ids = zoneId ? [zoneId] : activeVarietals(doc).map((item) => item.id);
  const week = weekBounds(today);
  let valveGallons = 0;
  for (const run of doc.runs) {
    if (run.date < week.start || run.date > week.end) continue;
    const valve = doc.valves.find((item) => item.id === run.valveId && !item.deletedAt);
    if (!valve) continue;
    if (zoneId && vinesOnValveAndVarietal(doc, valve.id, zoneId) <= 0) continue;
    valveGallons += runGallons(doc, valve, run);
  }
  const yieldTons = doc.harvests
    .filter((row) => !zoneId || row.varietalId === zoneId || row.varietalId === "")
    .reduce((sum, row) => sum + (Number.isFinite(row.tons) ? row.tons : 0), 0);
  const laborHours = doc.labor
    .filter((row) => !row.deletedAt && (!zoneId || !row.varietalId || row.varietalId === zoneId))
    .reduce((sum, row) => sum + (Number.isFinite(row.hours) ? row.hours : 0), 0);
  const lab = book.labs.find((item) => item.fieldId === doc.id && item.zoneId === zoneId);
  const fizz = pickResult(book, doc.id, zoneId, "fizz", ["Lab", "Meter", "Kit", "Jar"]);
  const meters = pickResult(book, doc.id, zoneId, "ecph", ["Meter"]);
  const slake = latestResult(book, doc.id, zoneId, "slake");
  const infil = latestResult(book, doc.id, zoneId, "infiltration");
  const analyses: SoilFacts["analyses"] = [];
  for (const bottle of bottles) {
    for (const nutrient of SOIL_ELEMENTS) {
      const percent = bottle.analysis?.[nutrient] ?? 0;
      if (percent > 0) analyses.push({ nutrient, percent });
    }
  }
  const pack = grapePack(doc.weatherZip);
  const lowNutrients = SOIL_ELEMENTS.filter((nutrient) => {
    const view = elementView(book, doc.id, zoneId, "soil", nutrient, today, "soil", ids);
    const cls = classifyPublished(pack, nutrient, view.value);
    return cls === "VL" || cls === "L";
  });
  return {
    zoneId,
    zoneName: crop.zoneName,
    acres,
    crop: crop.crop,
    rootstock: crop.rootstock,
    zip: doc.weatherZip ?? "",
    stage: stagesText(doc, ids),
    yieldTons,
    valveGallons,
    laborHours,
    sends: sendsFor(doc.id, ids, doc).filter((row) => row.kind === "soil" || row.kind === "foliar"),
    analyses,
    texture: unitTexture(book, doc.id, zoneId),
    cec: typeof lab?.cec === "number" && Number.isFinite(lab.cec) ? lab.cec : null,
    extraction: lab?.extraction?.trim() ?? "",
    sodic: lab?.sodic === true ? true : lab?.sodic === false ? false : null,
    fizzPositive: fizz ? fizz.positive === true : null,
    ph: meters && typeof meters.ph === "number" ? meters.ph : null,
    ec: meters && typeof meters.ec === "number" ? meters.ec : null,
    slake: slake && typeof slake.score === "number" ? slake.score : null,
    infiltrationMin: infil && typeof infil.minutes === "number" ? infil.minutes : null,
    lowNutrients,
    sar: null,
    esp: null,
    om: null,
    calcareous: null,
  };
}

/** At most two broadcast tips. Fertigation is a nutrient id, never a product. */
export function conditioningPlan(facts: TriggerInput, pack?: CropPack): ConditionPlan {
  return runConditioning(facts, pack ?? grapePack(facts.zip));
}

export type BoardRow = {
  key: string;
  test: SoilTestId;
  name: string;
  runId: string | null;
  zoneId: string;
  status: "idle" | "attention" | "waiting";
  since: string | null;
};

export function boardRows(book: SoilBook, fieldId: string): BoardRow[] {
  const rows: BoardRow[] = [];
  for (const spec of SOIL_PROCEDURES) {
    const open = runsOf(book).filter((run) => run.fieldId === fieldId && run.test === spec.id);
    for (const run of open) {
      const waiting = run.status === "waiting";
      rows.push({
        key: run.id,
        test: spec.id,
        name: spec.name,
        runId: run.id,
        zoneId: run.zoneId,
        status: waiting ? "waiting" : "attention",
        since: waiting ? run.waitingSince || run.startedAt : null,
      });
    }
  }
  return rows;
}

export function waitingText(sinceIso: string | null, nowMs: number): string {
  if (!sinceIso) return "Not started";
  const ms = nowMs - Date.parse(sinceIso);
  if (!Number.isFinite(ms) || ms < 60000) return "under 1 min";
  const min = Math.floor(ms / 60000);
  if (min < 60) return `${min} min`;
  const hours = Math.floor(min / 60);
  if (hours < 48) return `${hours} h`;
  return `${Math.floor(hours / 24)} d`;
}

export function remainText(untilIso: string, nowMs: number): string {
  const ms = Date.parse(untilIso) - nowMs;
  if (!Number.isFinite(ms) || ms <= 0) return "0 min";
  const min = Math.ceil(ms / 60000);
  if (min < 60) return `${min} min`;
  const hours = Math.floor(min / 60);
  const rest = min % 60;
  return rest ? `${hours} h ${rest} min` : `${hours} h`;
}

/** Move a finished timer onto the next step. Returns true when a run changed. */
export function promoteRuns(book: SoilBook, nowIso: string): boolean {
  let changed = false;
  for (const run of runsOf(book)) {
    const steps = procedureSpec(run.test).steps;
    const step = steps[run.step];
    if (!step || step.kind !== "timer" || !run.settleUntil || run.settleUntil > nowIso) continue;
    const next = Math.min(run.step + 1, steps.length - 1);
    run.step = next;
    run.status = "attention";
    run.waitingSince = run.settleUntil;
    run.settleUntil = undefined;
    changed = true;
  }
  return changed;
}

export function promoteSoilRuns(nowIso: string): boolean {
  const book = readBook();
  if (!promoteRuns(book, nowIso)) return false;
  writeBook(book);
  return true;
}

export function beginRun(book: SoilBook, fieldId: string, zoneId: string, test: SoilTestId, nowIso: string): ProcedureRun {
  const existing = runsOf(book).find((run) => run.fieldId === fieldId && run.zoneId === zoneId && run.test === test);
  if (existing) return existing;
  const run: ProcedureRun = {
    id: uid(),
    fieldId,
    zoneId,
    test,
    step: 0,
    status: "attention",
    startedAt: nowIso,
    waitingSince: nowIso,
  };
  book.runs = [...runsOf(book), run];
  return run;
}

export function ensureSoilRun(fieldId: string, zoneId: string, test: SoilTestId, nowIso: string): string {
  const book = readBook();
  const before = runsOf(book).length;
  const run = beginRun(book, fieldId, zoneId, test, nowIso);
  if (runsOf(book).length !== before) writeBook(book);
  return run.id;
}

export function advanceRun(book: SoilBook, runId: string, nowIso: string): void {
  const run = runsOf(book).find((item) => item.id === runId);
  if (!run) return;
  const steps = procedureSpec(run.test).steps;
  const current = steps[run.step];
  if (!current || current.kind !== "mark") return;
  const next = run.step + 1;
  if (next >= steps.length) return;
  run.step = next;
  const step = steps[next];
  if (step?.kind === "timer") {
    run.status = "waiting";
    run.waitingSince = nowIso;
    run.settleUntil = addMinutes(nowIso, step.minutes);
    return;
  }
  run.status = "attention";
  run.waitingSince = nowIso;
  run.settleUntil = undefined;
}

export function advanceSoilRun(runId: string, nowIso: string) {
  const book = readBook();
  advanceRun(book, runId, nowIso);
  writeBook(book);
}

/** Leave a countdown early and open the read step. */
export function skipTimer(book: SoilBook, runId: string, nowIso: string): void {
  const run = runsOf(book).find((item) => item.id === runId);
  if (!run) return;
  const step = procedureSpec(run.test).steps[run.step];
  if (!step || step.kind !== "timer") return;
  run.settleUntil = nowIso;
  promoteRuns(book, nowIso);
}

export function skipSoilTimer(runId: string, nowIso: string) {
  const book = readBook();
  skipTimer(book, runId, nowIso);
  writeBook(book);
}

export function setRunZone(book: SoilBook, runId: string, zoneId: string): void {
  const run = runsOf(book).find((item) => item.id === runId);
  if (run) run.zoneId = zoneId;
}

export function setSoilRunZone(runId: string, zoneId: string) {
  const book = readBook();
  setRunZone(book, runId, zoneId);
  writeBook(book);
}

export type FinishBody = {
  sand?: number;
  silt?: number;
  clay?: number;
  score?: number;
  minutes?: number;
  positive?: boolean;
  ec?: number;
  ph?: number;
  source?: "jar-slurry" | "1:1 cup";
  ratio?: string;
  dispersant?: boolean;
  water?: "distilled" | "rain" | "tap";
  tapEc?: number;
  tdsPpm?: number;
  tdsFactor?: number;
  cloudy?: boolean;
  colorNote?: SoilTestResult["colorNote"];
  smellNote?: SoilTestResult["smellNote"];
  fizz?: boolean;
  fizzNote?: string;
};

function num(value: number | undefined): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function jarExtraTouched(body: FinishBody): boolean {
  return body.source != null
    || body.ec != null
    || body.ph != null
    || body.fizz === true
    || body.fizz === false
    || body.cloudy != null
    || body.colorNote != null
    || body.smellNote != null
    || body.dispersant != null
    || body.water != null
    || body.tapEc != null
    || body.tdsPpm != null
    || body.tdsFactor != null
    || (body.fizzNote != null && body.fizzNote.trim() !== "");
}

/** Optional jar readings. EC and pH stay on the jar row and on companion results. They do not change this function's caller into an engine write. */
function jarCompanions(result: SoilTestResult, body: FinishBody, today: string): { error: string } | { extras: SoilTestResult[] } {
  if (!jarExtraTouched(body)) return { extras: [] };
  if (body.source !== "1:1 cup" && body.source !== "jar-slurry") return { error: "Pick a method for the extra readings." };
  const ph = num(body.ph);
  if (body.ph != null && (ph == null || ph < 0 || ph > 14)) return { error: "pH is 0–14." };
  let ec = num(body.ec);
  if (body.ec != null && (ec == null || ec < 0)) return { error: "EC is 0 or more." };
  if (body.water === "tap" && (num(body.tapEc) == null || (body.tapEc ?? 0) < 0)) return { error: "Enter tap EC." };
  if (body.tdsPpm != null && (num(body.tdsPpm) == null || (body.tdsPpm ?? 0) < 0)) return { error: "TDS is 0 or more." };
  if (body.water === "tap" && ec != null && body.tapEc != null) {
    ec -= body.tapEc;
    if (ec < 0) return { error: "EC is below the tap water." };
  }
  if (ec == null && body.tdsPpm != null && body.tdsFactor != null && body.tdsFactor > 0) ec = body.tdsPpm / (body.tdsFactor * 1000);
  const ratio = body.ratio?.trim() || (body.source === "1:1 cup" ? "1:1 vol" : "about 1:2");
  result.source = body.source;
  result.ratio = ratio;
  result.dispersant = body.dispersant;
  result.water = body.water;
  result.tapEc = num(body.tapEc) ?? undefined;
  result.tdsPpm = num(body.tdsPpm) ?? undefined;
  result.tdsFactor = num(body.tdsFactor) ?? undefined;
  result.cloudy = body.cloudy;
  result.colorNote = body.colorNote;
  result.smellNote = body.smellNote;
  if (ec != null) result.ec = ec;
  if (ph != null) result.ph = ph;
  result.sodicSuspect = (body.cloudy === true && body.dispersant === false)
    || (ph != null && ph > 8.5)
    || body.colorNote === "black + greasy/oily surface";
  const extras: SoilTestResult[] = [];
  if (ec != null || ph != null) {
    extras.push({
      id: uid(),
      fieldId: result.fieldId,
      zoneId: result.zoneId,
      test: "ecph",
      date: today.slice(0, 10),
      method: "Jar",
      ec: ec ?? undefined,
      ph: ph ?? undefined,
      source: body.source,
      ratio,
      dispersant: body.dispersant,
      tdsPpm: result.tdsPpm,
      tdsFactor: result.tdsFactor,
    });
  }
  if (body.fizz === true || body.fizz === false) {
    extras.push({
      id: uid(),
      fieldId: result.fieldId,
      zoneId: result.zoneId,
      test: "fizz",
      date: today.slice(0, 10),
      method: "Jar",
      positive: body.fizz,
    });
  }
  return { extras };
}

function jarLogs(result: SoilTestResult, extras: SoilTestResult[], body: FinishBody, today: string): TestLog[] {
  const tds = body.tdsPpm != null && !(body.tdsFactor != null && body.tdsFactor > 0) ? ` · TDS ${body.tdsPpm} ppm (no factor)` : "";
  const noteFor = (id: string) => `source ${body.source ?? "—"} · ratio ${result.ratio ?? "—"} · ${id}${body.fizzNote?.trim() ? ` · ${body.fizzNote.trim()}` : ""}${tds}`.slice(0, 160);
  return [result, ...extras].map((row) => ({
    id: uid(),
    fieldId: result.fieldId,
    zoneId: result.zoneId,
    test: row.test,
    date: today.slice(0, 10),
    status: "logged" as const,
    note: noteFor(row.id),
  }));
}

/** Saves the read step onto the soil unit. Does not write a nutrient or a budget number. */
export function finishRun(book: SoilBook, runId: string, today: string, body: FinishBody): string | null {
  const run = runsOf(book).find((item) => item.id === runId);
  if (!run) return "That test is not open.";
  const spec = procedureSpec(run.test);
  const step = spec.steps[run.step];
  if (!step || step.kind === "mark" || step.kind === "timer") return "Finish the earlier steps first.";
  const result: SoilTestResult = {
    id: uid(),
    fieldId: run.fieldId,
    zoneId: run.zoneId,
    test: run.test,
    date: today.slice(0, 10),
    method: spec.method,
  };
  let extras: SoilTestResult[] = [];
  if (step.kind === "layers") {
    const sand = num(body.sand);
    const silt = num(body.silt);
    const clay = num(body.clay);
    if (sand == null || silt == null || clay == null) return "Enter sand, silt, and clay.";
    if ([sand, silt, clay].some((value) => value < 0 || value > 100)) return "Each layer is 0–100.";
    const sum = sand + silt + clay;
    if (sum < SOIL_RULES.layerSumMin || sum > SOIL_RULES.layerSumMax) return "Layers need to add up.";
    result.sand = sand;
    result.silt = silt;
    result.clay = clay;
    result.texture = textureFromLayers(sand, silt, clay);
    const extra = jarCompanions(result, body, today);
    if ("error" in extra) return extra.error;
    extras = extra.extras;
  } else if (step.kind === "score") {
    const score = num(body.score);
    if (score == null || score < 0 || score > SOIL_RULES.slakeScoreMax) return `Score is 0–${SOIL_RULES.slakeScoreMax}.`;
    result.score = score;
  } else if (step.kind === "minutes") {
    const minutes = num(body.minutes);
    if (minutes == null || minutes <= 0 || minutes > 10000) return "Enter the minutes to drain.";
    result.minutes = minutes;
  } else if (step.kind === "fizz") {
    if (body.positive !== true && body.positive !== false) return "Mark fizz or no fizz.";
    result.positive = body.positive;
  } else if (step.kind === "meters") {
    const ec = num(body.ec);
    const ph = num(body.ph);
    if (ec == null || ec < 0 || ph == null || ph < 0 || ph > 14) return "Enter EC and a pH from 0–14.";
    result.ec = ec;
    result.ph = ph;
  }
  book.results = [...resultsOf(book), result, ...extras];
  book.runs = runsOf(book).filter((item) => item.id !== runId);
  if (step.kind === "layers") book.tests = [...(book.tests ?? []), ...jarLogs(result, extras, body, today)];
  return null;
}

export function finishSoilRun(runId: string, today: string, body: FinishBody): string | null {
  const book = readBook();
  const error = finishRun(book, runId, today, body);
  if (error) return error;
  writeBook(book);
  return null;
}
